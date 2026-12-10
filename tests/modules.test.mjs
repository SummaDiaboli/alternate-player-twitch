// How each page loads first-party code: as ES modules, except the few scripts Chrome runs only as classic scripts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import vm from 'node:vm';
import { read, readJson } from './harness.mjs';
import { compactHtml } from './kit/markup.mjs';
import { loadModule } from './kit/modules.mjs';

const manifest = readJson('manifest.json');

// Every file a module imports, directly or not, from the repository root.
function importGraph(file, seen = new Set()) {
	if (!seen.has(file)) {
		seen.add(file);
		for (const match of read(file).matchAll(/^(?:import|export) [^'\n]*from '([^']+)';$|^import '([^']+)';$/gm)) {
			importGraph(path.posix.join(path.posix.dirname(file), match[1] ?? match[2]), seen);
		}
	}
	return seen;
}

const globToRegExp = glob => new RegExp(`^${glob.replace(/[.]/g, '\\.').replace(/\*/g, '[^/]*')}$`);

test('the player page loads one module, which imports the rest', () => {
	const scripts = [...compactHtml('player.html').matchAll(/<script ([^>]+)>/g)].map(match => match[1]);
	assert.deepEqual(scripts, [ 'type=module src=src/entries/player.js' ]);
});

test('the content script is a classic loader that imports the content modules', () => {
	const entry = manifest.content_scripts.find(script => script.js.includes('src/entries/content.js'));
	assert.deepEqual(entry.js, [ 'src/entries/content.js' ], 'content scripts cannot be modules');
	assert.equal(entry.run_at, 'document_start');
	const loader = read('src/entries/content.js');
	assert.match(loader, /import\(chrome\.runtime\.getURL\('src\/entries\/content-main\.js'\)\)/);
	assert.doesNotMatch(loader, /^import /m);
});

test('a Twitch page may load every module the content script imports, and only from Twitch', () => {
	const graph = [...importGraph('src/entries/content-main.js')];
	assert.ok(graph.length > 5, 'content-main.js imports the content modules');
	const access = manifest.web_accessible_resources.filter(entry => entry.resources.some(resource => resource.endsWith('.js')));
	for (const entry of access) {
		assert.deepEqual(entry.matches, [ 'https://www.twitch.tv/*', 'https://m.twitch.tv/*' ]);
	}
	const patterns = access.flatMap(entry => entry.resources).map(globToRegExp);
	const blocked = graph.filter(file => !patterns.some(pattern => pattern.test(file)));
	assert.deepEqual(blocked, []);
	// Twitch pages need nothing of the player's code.
	const exposed = access.flatMap(entry => entry.resources);
	assert.ok(!exposed.some(resource => resource.startsWith('src/player/')), 'player modules are not exposed');
});

test('the background service worker is a module', () => {
	assert.deepEqual(manifest.background, { service_worker: 'src/entries/background.js', type: 'module' });
});

test('modules share code through imports, not the TW5 namespace', () => {
	const files = [ ...importGraph('src/entries/player.js'), ...importGraph('src/entries/content-main.js') ];
	const users = files.filter(file => /\bTW5\b/.test(read(file)));
	assert.deepEqual(users, []);
});

test('the log runs on the player page and stays off on Twitch pages', async () => {
	for (const [ href, isContentScript ] of [ [ 'chrome-extension://test/player.html?channel=a', false ], [ 'https://www.twitch.tv/a', true ] ]) {
		const context = vm.createContext({ location: new URL(href), performance: { now: () => 0 } });
		const { isContentScript: actual } = await loadModule(context, 'src/shared/helpers.js');
		assert.equal(actual, isContentScript, href);
		const { log } = await loadModule(context, 'src/shared/log.js');
		log.logInfo('hello');
		assert.equal(log.getReportData() !== null, !isContentScript, `log at ${href}`);
	}
});
