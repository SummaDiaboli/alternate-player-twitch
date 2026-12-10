// Page storage that can be blocked, and the chat theme kept in extension storage.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_PARTY_JS } from './contracts.mjs';
import { loadCommon, read } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';

function createStorage() {
	const items = new Map();
	return {
		items,
		getItem: key => items.has(key) ? items.get(key) : null,
		setItem: (key, value) => items.set(key, String(value)),
		removeItem: key => items.delete(key)
	};
}

const blockedStorage = {
	getItem() { throw new Error('SecurityError'); },
	setItem() { throw new Error('SecurityError'); },
	removeItem() { throw new Error('SecurityError'); }
};

async function loadStorage() {
	const { context } = await loadCommon();
	return loadModule(context, 'src/shared/storage.js');
}

test('a storage item is read, or null when storage is missing or blocked', async () => {
	const { readStorageItem } = await loadStorage();
	const storage = createStorage();
	storage.setItem('key', 'value');
	assert.equal(readStorageItem(storage, 'key'), 'value');
	assert.equal(readStorageItem(storage, 'other'), null);
	assert.equal(readStorageItem(undefined, 'key'), null);
	assert.equal(readStorageItem(blockedStorage, 'key'), null);
});

test('a storage item is written or, given null, removed; false when that fails', async () => {
	const { writeStorageItem } = await loadStorage();
	const storage = createStorage();
	assert.equal(writeStorageItem(storage, 'key', 'value'), true);
	assert.equal(storage.items.get('key'), 'value');
	assert.equal(writeStorageItem(storage, 'key', null), true);
	assert.equal(storage.items.has('key'), false);
	assert.equal(writeStorageItem(undefined, 'key', 'value'), false);
	assert.equal(writeStorageItem(blockedStorage, 'key', 'value'), false);
});

test('the chat theme is read, saved and watched in extension storage', async () => {
	const { context, calls, storageData } = await loadCommon({ storage: { tw5ChatTheme: 'dark' } });
	const store = await loadModule(context, 'src/shared/chatThemeStore.js');
	assert.equal(await store.readChatTheme(), 'dark');
	await store.saveChatTheme('light');
	assert.equal(storageData.tw5ChatTheme, 'light');
	const seen = [];
	store.watchChatTheme(themeValue => seen.push(themeValue));
	for (const listener of calls.storageListeners) {
		listener({ tw5ChatTheme: { newValue: 'dark' } }, 'local');
		listener({ tw5ChatTheme: { newValue: 'light' } }, 'sync');
		listener({ otherKey: { newValue: 'x' } }, 'local');
	}
	assert.deepEqual(seen, [ 'dark' ], 'only local changes to the theme');
});

test('page storage and the chat theme storage key are handled in one place each', () => {
	const ownStorageCalls = FIRST_PARTY_JS.filter(file => /\b(?:localStorage|sessionStorage|storage)\.(?:getItem|setItem|removeItem)\(/.test(read(file)));
	// reloadAfterMediaError must fail as a whole without storage; gqltoken.js runs in Twitch's page.
	assert.deepEqual(ownStorageCalls.sort(), [ 'src/entries/gqltoken.js', 'src/player/playback.js', 'src/shared/storage.js' ]);
	const themeKeyUsers = FIRST_PARTY_JS.filter(file => read(file).includes('chatThemeStorageKey') || read(file).includes("'tw5ChatTheme'"));
	assert.deepEqual(themeKeyUsers, [ 'src/shared/chatThemeStore.js' ]);
});
