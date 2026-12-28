// Reads the What's new entries of a newer version on GitHub, for the update banner.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { read, readJson } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';

// The module runs in its own realm: compare plain copies.
const plain = value => JSON.parse(JSON.stringify(value));

async function load() {
	const context = vm.createContext({});
	return loadModule(context, 'src/player/updateNews.js');
}

const SOURCE = "\t\tconst _newsModule = [ [ '2026.12.28.1', 'J1010', 'F9' ], [ '2026.12.28', 'J1010', 'F8' ], [ '2026.12.15', 'J1010', 'F7', 'F6' ], [ '2026.12.9', 'J1010', 'F5' ], [ fullHelp, 'J1500', 'F1501' ], [ showOnce, 'J1054', 'F1501' ] ];\n";

test('only the entries newer than the installed version are read, newest first', async () => {
	const { parseNewsEntries } = await load();
	assert.deepEqual(plain((parseNewsEntries(SOURCE, '2026.12.15'))), [
		{ version: '2026.12.28.1', textKeys: [ 'F9' ] },
		{ version: '2026.12.28', textKeys: [ 'F8' ] }
	]);
	assert.deepEqual(plain(parseNewsEntries(SOURCE, '2026.12.28').map(entry => entry.version)), [ '2026.12.28.1' ], 'a second release that day is newer');
	assert.deepEqual(plain(parseNewsEntries(SOURCE, '2026.12.28.1')), []);
	assert.deepEqual(plain((parseNewsEntries(SOURCE, '2026.12.10').slice(-1))), [ { version: '2026.12.15', textKeys: [ 'F7', 'F6' ] } ], 'every text key, not the title');
});

test('at most 5 versions are read, and help entries never', async () => {
	const { parseNewsEntries } = await load();
	const versions = parseNewsEntries(SOURCE, '2000.1.1').map(entry => entry.version);
	assert.deepEqual(plain(versions), [ '2026.12.28.1', '2026.12.28', '2026.12.15', '2026.12.9' ]);
	const many = `const _newsModule = [ ${Array.from({ length: 8 }, (_, index) => `[ '2026.1.${20 - index}', 'J1010', 'F${index}' ]`).join(', ')} ];`;
	assert.equal(parseNewsEntries(many, '2025.1.1').length, 5);
	assert.deepEqual(plain(parseNewsEntries('no news here', '2025.1.1')), []);
});

test('the real news.js and messages read as the banner expects', async () => {
	const { parseNewsEntries, readNewsItems } = await load();
	const entries = parseNewsEntries(read('src/player/news.js'), '2026.12.13');
	assert.ok(entries.length >= 2, 'the newest entries are found');
	assert.equal(entries[0].version, readJson('manifest.json').version, 'starting with this version');
	assert.ok(entries.some(entry => entry.version === '2026.12.15' && entry.textKeys.join() === 'F1659'));
	const messages = readJson('_locales/en/messages.json');
	for (const entry of entries) {
		for (const key of entry.textKeys) {
			assert.ok(readNewsItems(messages[key].message).length > 0, key);
		}
	}
	assert.deepEqual(plain(readNewsItems(messages.F1660.message)), [ 'Typing / in chat no longer hides the chat box.' ]);
});

test('message HTML becomes plain text items', async () => {
	const { readNewsItems } = await load();
	assert.deepEqual(plain((readNewsItems('<ul><li>One <b>bold</b> thing.<li>Two &amp; three &lt;ok&gt;.</ul>'))), [ 'One bold thing.', 'Two & three <ok>.' ]);
	assert.deepEqual(plain((readNewsItems('Just text.'))), [ 'Just text.' ]);
	const items = readNewsItems('<ul><li><script>alert(1)</script>Hi<li><img src=x onerror=alert(1)></ul>');
	assert.deepEqual(plain((items)), [ 'alert(1)Hi' ], 'tags are dropped, never kept as HTML');
	assert.deepEqual(plain(readNewsItems(42)), []);
});
