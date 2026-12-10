// Volume, mute, media errors, audio devices and settings shared between split pages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUDIO_DEVICE_PERMISSION } from './contracts.mjs';
import { read } from './harness.mjs';
import { manifest, playerCode } from './kit/sources.mjs';

test('audio device permission is declared as optional and requested at runtime', () => {
	assert.ok(manifest.optional_permissions?.includes(AUDIO_DEVICE_PERMISSION), `${AUDIO_DEVICE_PERMISSION} must be declared as optional`);
	assert.ok(!manifest.permissions?.includes(AUDIO_DEVICE_PERMISSION), `${AUDIO_DEVICE_PERMISSION} should not be a required permission`);
	assert.match(playerCode, new RegExp(`permissions: \\[ '${AUDIO_DEVICE_PERMISSION}' \\]`));
	assert.match(playerCode, /chrome\.contentSettings\.microphone\.set\(/);
});

test('split pages share setting changes and each part re-applies them', () => {
	const playerEntry = read('src/entries/player.js');
	assert.match(playerEntry, /if \(isSplitParent \|\| isSplitChild\) \{\s*settings\.startSync\(names => events\.sendEvent\('settings-synced', names\)\);/);
	assert.match(read('src/player/controls.js'), /events\.addHandler\('settings-synced', handleSettingsSynced\)/);
	assert.match(read('src/player/theme.js'), /events\.addHandler\('settings-synced', handleSettingsSynced\)/);
});

// Runs the player's own saveAndApplyVolume, taken from controls.js, against stubs.
function runSaveAndApplyVolume({ isChild, isMuted, args }) {
	const source = read('src/player/controls.js');
	const start = source.indexOf('function saveAndApplyVolume(');
	const end = source.indexOf('function updateVolume()', start);
	assert.ok(start > 0 && end > start);
	const calls = { set: {}, requests: [], applied: 0, updated: 0 };
	const splitModule = { isChild: () => isChild, requestMute: value => calls.requests.push(value) };
	const splitAudio = { isChild, isMuted };
	const run = new Function('splitModule', 'splitAudio', 'document', 'settings', 'player', 'updateVolume', 'autoHide', 'assert', 'limit', 'getMaxVolume', 'minVolume', 'args',
		`${source.slice(start, end)}; saveAndApplyVolume(...args);`);
	run(splitModule, splitAudio, { body: { classList: { contains: () => false } } }, { set: (name, value) => { calls.set[name] = value; } },
		{ applyVolume: () => ++calls.applied }, () => ++calls.updated, { show() {} }, assert,
		(value, low, high) => Math.min(Math.max(value, low), high), () => 100, 0, args);
	return { calls, splitAudio };
}

test('a split stream unmutes itself and tells the split view when its volume is changed', () => {
	const { calls, splitAudio } = runSaveAndApplyVolume({ isChild: true, isMuted: true, args: [ false, 40 ] });
	assert.equal(splitAudio.isMuted, false, 'moving the slider unmutes, as in the single player');
	assert.deepEqual(calls.requests, [ false ], 'the speaker button follows');
	assert.equal(calls.set.volume2, 40);
	assert.equal('isMuted' in calls.set, false, 'other streams keep their own mute state');
	assert.equal(calls.updated, 1);
});

test('a split stream changing only its volume keeps its mute state', () => {
	const { calls, splitAudio } = runSaveAndApplyVolume({ isChild: true, isMuted: true, args: [ void 0, 40 ] });
	assert.equal(splitAudio.isMuted, true);
	assert.deepEqual(calls.requests, []);
	assert.equal(calls.set.volume2, 40);
});

test('the single player still saves its mute state', () => {
	const { calls } = runSaveAndApplyVolume({ isChild: false, isMuted: false, args: [ true ] });
	assert.equal(calls.set.isMuted, true);
	assert.deepEqual(calls.requests, []);
});

// Runs the player's own reloadAfterMediaError, taken from playback.js, against a fake storage.
function loadReloadAfterMediaError(logLines) {
	const source = read('src/player/playback.js');
	const start = source.indexOf('function reloadAfterMediaError(');
	assert.ok(start > 0, 'playback.js has reloadAfterMediaError');
	const end = source.indexOf('\n\t}', start) + 3;
	const constants = source.match(/const mediaError\w+ = [^;]+;/g).join('\n');
	return new Function('log', `${constants}\n${source.slice(start, end)}\nreturn reloadAfterMediaError;`)({ getReportData: () => logLines });
}

function createStorage() {
	const items = new Map();
	return { items, getItem: key => items.has(key) ? items.get(key) : null, setItem: (key, value) => items.set(key, String(value)) };
}

test('a media error reloads the page at most twice in five minutes, keeping the log', () => {
	const reloadAfterMediaError = loadReloadAfterMediaError([ 'first line', 'Media error 3' ]);
	const storage = createStorage();
	assert.equal(reloadAfterMediaError(storage, 1e6), true);
	assert.equal(storage.getItem('tw5MediaErrorLog'), 'first line\nMedia error 3', 'the log survives the reload');
	assert.equal(reloadAfterMediaError(storage, 1e6 + 60e3), true);
	assert.equal(reloadAfterMediaError(storage, 1e6 + 120e3), false, 'a stream that keeps failing shows the message');
	assert.equal(reloadAfterMediaError(storage, 1e6 + 5 * 60e3 + 1), true, 'older reloads no longer count');
});

test('a media error is shown when the reload cannot be remembered', () => {
	const reloadAfterMediaError = loadReloadAfterMediaError([]);
	assert.equal(reloadAfterMediaError({ getItem() { throw new Error('blocked'); }, setItem() {} }, 0), false);
	assert.equal(reloadAfterMediaError({ getItem: () => 'not json', setItem() {} }, 0), true, 'bad saved data is ignored');
});

test('a media error is logged with the browser\'s reason and reloads before the message', () => {
	const source = read('src/player/playback.js');
	const watchErrors = source.slice(source.indexOf('function watchErrors()'), source.indexOf('const watchMediaSourceEvents'));
	assert.match(watchErrors, /log\.logError\(`\[Player\] Media error \$\{mediaError\.code\} \$\{mediaError\.message/);
	assert.match(watchErrors, /reloadAfterMediaError\(sessionStorage, Date\.now\(\)\)[\s\S]*?finishWork\(false\);[\s\S]*?location\.reload\(\);[\s\S]*?finishAndShowMessage\('J0206'\)/);
});
