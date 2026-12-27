// Runs the real background script to check which chat extension is injected into the chat frame.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { read } from './harness.mjs';

const BTTV = { name: 'BetterTTV', id: 'ajopnjidmegmdimjlfnijceegpefgped', enabled: true };
const FFZ = { name: 'FrankerFaceZ', id: 'fadndhdgpmmaapbmfcknlfgcflmmmieb', enabled: true };

async function injectedFiles(extensions, storedSettings) {
	const injections = [];
	let onMessage = null;
	const chrome = {
		runtime: {
			onInstalled: { addListener() {} },
			onMessage: { addListener(listener) { onMessage = listener; } },
			getPlatformInfo() {}
		},
		management: { getAll: () => Promise.resolve(extensions) },
		storage: {
			local: {
				get: key => Promise.resolve(key in storedSettings ? { [key]: storedSettings[key] } : {})
			}
		},
		scripting: {
			executeScript(details) {
				injections.push(details);
				return Promise.resolve();
			}
		}
	};
	const context = { chrome, console: { log() {}, warn() {}, error: console.error }, setInterval: () => 0, clearInterval() {}, Promise };
	vm.createContext(context);
	vm.runInContext(read('src/entries/background.js'), context, { filename: 'src/entries/background.js' });
	onMessage({ type: 'InsertThirdPartyExtensions' }, { tab: { id: 7 }, frameId: 3 }, () => {});
	await new Promise(resolve => setTimeout(resolve, 0));
	for (const details of injections) {
		assert.equal(details.target.tabId, 7);
		assert.deepEqual([ ...details.target.frameIds ], [ 3 ]);
		assert.equal(details.world, 'MAIN');
	}
	return injections.map(details => details.files[0]);
}

test('only BTTV installed: BTTV is injected', async () => {
	assert.deepEqual(await injectedFiles([ BTTV ], {}), [ 'vendor/betterttv.js' ]);
});

test('only FFZ installed: FFZ is injected, whatever the setting says', async () => {
	assert.deepEqual(await injectedFiles([ FFZ ], { preferredChatExtension: 'bttv' }), [ 'vendor/avalon.js' ]);
});

test('both installed: FFZ by default, BTTV when chosen', async () => {
	assert.deepEqual(await injectedFiles([ BTTV, FFZ ], {}), [ 'vendor/avalon.js' ]);
	assert.deepEqual(await injectedFiles([ BTTV, FFZ ], { preferredChatExtension: 'ffz' }), [ 'vendor/avalon.js' ]);
	assert.deepEqual(await injectedFiles([ BTTV, FFZ ], { preferredChatExtension: 'bttv' }), [ 'vendor/betterttv.js' ]);
});

test('disabled or missing extensions are not injected', async () => {
	assert.deepEqual(await injectedFiles([ { ...BTTV, enabled: false }, { ...FFZ, enabled: false } ], {}), []);
	assert.deepEqual(await injectedFiles([], {}), []);
});

// Issue #45: Twitch's chat commands now pass a second argument. FFZ 4.83.2 dropped it, the
// command list threw ("reading 'words'"), and Twitch removed the chat box on typing "/".
test('the bundled FFZ passes Twitch\'s command arguments on, so typing / keeps the chat box', () => {
	const ffz = read('vendor/avalon.js');
	const version = /version_info=Object\.freeze\(\{major:(\d+),minor:(\d+),revision:(\d+)/.exec(ffz);
	assert.ok(version, 'version found');
	const [ major, minor, revision ] = version.slice(1).map(Number);
	assert.ok(major * 1e6 + minor * 1e3 + revision >= 4083004, `FFZ ${major}.${minor}.${revision} is 4.83.4 or later`);
	assert.match(ffz, /determineReplacement=function\(\w+,\.\.\.\w+\)\{const \w+=e\.oldReplacement\.call\(this,/);
});
