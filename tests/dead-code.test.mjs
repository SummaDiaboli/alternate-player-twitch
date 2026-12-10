import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { FIRST_PARTY_JS } from './contracts.mjs';
import { read, readJson } from './harness.mjs';

const minimumChromeVersion = Number(readJson('manifest.json').minimum_chrome_version);
const ourScripts = [ ...FIRST_PARTY_JS, 'worker/worker.js' ];

test('the manifest requires a Chrome version new enough for everything the player uses', () => {
	assert.ok(minimumChromeVersion >= 111, `minimum_chrome_version is ${minimumChromeVersion}`);
});

test('no code checks for a Chrome version older than the minimum the manifest allows', () => {
	for (const file of ourScripts) {
		const source = read(file);
		for (const match of source.matchAll(/(?:getBrowserEngineVersion|получитьВерсиюДвижкаБраузера)\(\)\s*(<=?|>=?)\s*(\d+)/g)) {
			assert.ok(Number(match[2]) >= minimumChromeVersion, `${file}: ${match[0]}`);
		}
	}
});

test('fallbacks for features every supported Chrome has are gone', () => {
	for (const file of [ 'worker/asmjs.js', 'worker/recycler.js', 'vendor/pointerevent.js' ]) {
		assert.equal(existsSync(file), false, `${file} is only loaded by browsers older than Chrome ${minimumChromeVersion}`);
	}
	const allCode = ourScripts.map(read).join('\n');
	assert.doesNotMatch(allCode, /webkitRequestFullscreen|webkitExitFullscreen|webkitfullscreenchange/, 'unprefixed fullscreen');
	assert.doesNotMatch(allCode, /navigator\.clipboard = \{\}|document\.execCommand\('copy'\)/, 'clipboard API');
	assert.doesNotMatch(allCode, /prototype\[Symbol\.iterator\] = Array\.prototype/, 'iterable NodeList and HTMLCollection');
	assert.doesNotMatch(allCode, /window\.PointerEvent/, 'pointer events');
	assert.doesNotMatch(allCode, /prototype\.copyWithin = /, 'TypedArray.copyWithin');
	assert.doesNotMatch(allCode, /Uint8Array\.prototype\.getUint16 = /, 'DataView on typed arrays');
	assert.doesNotMatch(allCode, /importScripts\('asmjs\.js'\)|new Worker\('\/worker\/recycler\.js'\)/);
	assert.doesNotMatch(read('player.css'), /:-webkit-full-screen/);
});

test('the manifest asks only for permissions the code uses', () => {
	const manifest = readJson('manifest.json');
	const allCode = ourScripts.map(read).join('\n');
	const usedBy = {
		scripting: /chrome\.scripting\./,
		storage: /chrome\.storage\./,
		cookies: /chrome\.cookies\./,
		management: /chrome\.management\./,
		'system.memory': /chrome\.system\.memory\./,
		'system.cpu': /chrome\.system\.cpu\./
	};
	for (const permission of manifest.permissions) {
		if (permission === 'declarativeNetRequest') {
			assert.ok(manifest.declarative_net_request.rule_resources.length > 0);
			continue;
		}
		assert.ok(usedBy[permission], `${permission} is not used`);
		assert.match(allCode, usedBy[permission], `${permission} is not used`);
	}
	// The player talks to Twitch and its video servers only: the same domains its network rule covers.
	const ruleDomains = readJson('rules.json').find(rule => rule.condition.requestDomains).condition.requestDomains;
	assert.deepEqual(manifest.host_permissions, ruleDomains.map(domain => `*://*.${domain}/*`));
});

test('the Twitch client ID and the chat theme storage key are each written once', () => {
	const count = (literal, files) => files.filter(file => read(file).includes(literal)).length;
	// gqltoken.js runs in the page's own context, where the shared scripts are not loaded: it keeps a copy.
	const isolatedScripts = [ 'src/entries/gqltoken.js' ];
	const sharedScripts = FIRST_PARTY_JS.filter(file => !isolatedScripts.includes(file));
	assert.equal(count('kimne78kx3ncx6brgo4mv6wki5h1ko', sharedScripts), 1);
	assert.equal(count('\'tw5ChatTheme\'', sharedScripts), 1);
});
