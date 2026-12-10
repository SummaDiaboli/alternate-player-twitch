import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCommon } from './harness.mjs';
import { EXPECTED_SETTINGS_VERSION, SETTING_API, SETTING_DEFAULTS, SETTING_KEYS } from './contracts.mjs';
import { legacyStorage } from './legacy-keys.mjs';

test('settings exposes the expected public API', async () => {
	const { settings } = await loadCommon();
	for (const name of SETTING_API) {
		assert.equal(typeof settings[name], 'function', `${name} is not a function`);
	}
});

test('empty storage produces documented defaults', async () => {
	const { settings } = await loadCommon();
	await settings.restore();
	assert.equal(settings.get(SETTING_KEYS.version), EXPECTED_SETTINGS_VERSION);
	for (const [logicalName, expected] of Object.entries(SETTING_DEFAULTS)) {
		assert.equal(settings.get(SETTING_KEYS[logicalName]), expected, logicalName);
	}
});

test('stored values survive a restore', async () => {
	const key = SETTING_KEYS.followRaids;
	const { settings } = await loadCommon({ storage: {
		[SETTING_KEYS.version]: EXPECTED_SETTINGS_VERSION,
		[key]: true,
		[SETTING_KEYS.volume]: 73
	} });
	await settings.restore();
	assert.equal(settings.get(key), true);
	assert.equal(settings.get(SETTING_KEYS.volume), 73);
});

test('interface language survives a restore', async () => {
	const key = SETTING_KEYS.interfaceLanguage;
	const { settings } = await loadCommon({ storage: {
		[SETTING_KEYS.version]: EXPECTED_SETTINGS_VERSION,
		[key]: 'de'
	} });
	await settings.restore();
	assert.equal(settings.get(key), 'de');
});

test('out-of-range and invalid values are corrected', async () => {
	const { settings } = await loadCommon({ storage: {
		[SETTING_KEYS.version]: EXPECTED_SETTINGS_VERSION,
		[SETTING_KEYS.volume]: 9999,
		[SETTING_KEYS.chatState]: 42,
		[SETTING_KEYS.interfaceLanguage]: 'xx'
	} });
	await settings.restore();
	assert.equal(settings.get(SETTING_KEYS.volume), 200);
	assert.equal(settings.get(SETTING_KEYS.chatState), SETTING_DEFAULTS.chatState);
	assert.equal(settings.get(SETTING_KEYS.interfaceLanguage), SETTING_DEFAULTS.interfaceLanguage);
});

test('version-2 settings migrate to English storage keys', async () => {
	const { settings, storageData } = await loadCommon({ storage: {
		'чВерсияНастроек': 2,
		'лСледоватьЗаРейдами': true,
		'чГромкость2': 73
	} });
	await settings.restore();
	settings.flushChanges();
	assert.equal(settings.get(SETTING_KEYS.followRaids), true);
	assert.equal(settings.get(SETTING_KEYS.volume), 73);
	assert.equal(storageData.followRaids, true);
	assert.equal(storageData.volume2, 73);
	assert.equal(storageData['лСледоватьЗаРейдами'], void 0);
});

test('new storage keys take precedence over legacy aliases', async () => {
	const { settings } = await loadCommon({ storage: {
		...legacyStorage({ settingsVersion: 2, followRaids: false, volume2: 1 }),
		settingsVersion: 2,
		followRaids: true,
		volume2: 73
	} });
	await settings.restore();
	settings.flushChanges();
	assert.equal(settings.get('followRaids'), true);
	assert.equal(settings.get('volume2'), 73);
});

test('unrecognized settings version clears storage', async () => {
	const { settings, calls, storageData } = await loadCommon({ storage: {
		[SETTING_KEYS.version]: 9999,
		[SETTING_KEYS.followRaids]: true
	} });
	await settings.restore();
	settings.flushChanges();
	assert.equal(settings.get(SETTING_KEYS.followRaids), false);
	assert.ok(calls.writes.some(write => write.type === 'clear'));
	assert.equal(storageData[SETTING_KEYS.followRaids], void 0);
});

const changeFromAnotherPage = (calls, changes, areaName = 'local') => {
	const storageChanges = {};
	for (const [ key, newValue ] of Object.entries(changes)) {
		storageChanges[key] = { newValue };
	}
	for (const listener of calls.storageListeners) listener(storageChanges, areaName);
};

test('startSync applies settings saved by another page and reports them', async () => {
	const { settings, calls } = await loadCommon({ storage: { [SETTING_KEYS.version]: EXPECTED_SETTINGS_VERSION } });
	await settings.restore();
	const reports = [];
	settings.startSync(names => reports.push([ ...names ]));
	changeFromAnotherPage(calls, { [SETTING_KEYS.followRaids]: !SETTING_DEFAULTS.followRaids, isUiAnimationEnabled: false });
	assert.equal(settings.get(SETTING_KEYS.followRaids), !SETTING_DEFAULTS.followRaids);
	assert.equal(settings.get('isUiAnimationEnabled'), false);
	assert.deepEqual(reports, [ [ SETTING_KEYS.followRaids, 'isUiAnimationEnabled' ] ]);
});

test('startSync ignores its own saves, unknown keys, other storage areas and per-stream volume', async () => {
	const { settings, calls } = await loadCommon({ storage: { [SETTING_KEYS.version]: EXPECTED_SETTINGS_VERSION, [SETTING_KEYS.volume]: 40 } });
	await settings.restore();
	const reports = [];
	settings.startSync(names => reports.push([ ...names ]));
	changeFromAnotherPage(calls, { [SETTING_KEYS.followRaids]: SETTING_DEFAULTS.followRaids }, 'local');
	changeFromAnotherPage(calls, { tw5ChatTheme: 'dark' });
	changeFromAnotherPage(calls, { [SETTING_KEYS.followRaids]: !SETTING_DEFAULTS.followRaids }, 'sync');
	changeFromAnotherPage(calls, { [SETTING_KEYS.volume]: 90, isMuted: true });
	assert.deepEqual(reports, []);
	assert.equal(settings.get(SETTING_KEYS.volume), 40, 'each stream keeps its own volume');
});

test('startSync corrects invalid values like a restore does', async () => {
	const { settings, calls } = await loadCommon({ storage: { [SETTING_KEYS.version]: EXPECTED_SETTINGS_VERSION } });
	await settings.restore();
	settings.startSync(() => {});
	changeFromAnotherPage(calls, { [SETTING_KEYS.interfaceLanguage]: 'xx' });
	assert.equal(settings.get(SETTING_KEYS.interfaceLanguage), SETTING_DEFAULTS.interfaceLanguage);
});
