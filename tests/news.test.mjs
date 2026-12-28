// Runs the real src/player/news.js: the update check against this repo, and the "What's new" window.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { read } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';

const DAY = 24 * 60 * 60e3;
const REPO_URL = 'https://raw.githubusercontent.com/SummaDiaboli/alternate-player-twitch/main/';
const MANIFEST_URL = `${REPO_URL}manifest.json`;

class FakeElement {
	constructor(id = '') {
		this.id = id;
		this.children = [];
		this.textContent = '';
		this.hidden = false;
		this.classList = { values: new Set(), add: name => this.classList.values.add(name), remove: name => this.classList.values.delete(name), contains: name => this.classList.values.has(name) };
	}
	get firstElementChild() { return this.children[0] || null; }
	appendChild(child) { this.children.push(child); return child; }
}

// options: { version, settings, remote (object | Error | string), isSplitChild }
async function createNews(options = {}) {
	const now = options.now ?? 100 * DAY;
	const settingsValues = { lastExtensionUpdateCheck: 0, latestExtensionVersion: '', previousVersionName: '2025.6.16', ...options.settings };
	const initialValues = { lastExtensionUpdateCheck: 0, latestExtensionVersion: '', previousVersionName: '2000.1.1' };
	const calls = { loads: [], opened: [], logs: [], handlers: [] };
	const elements = new Map();
	// Files on main by path; a missing one fails like a 404.
	const remoteFile = url => {
		const file = (options.files ?? {})[url.slice(REPO_URL.length).split('?')[0]];
		return file === undefined ? new Error('Server returned code 404') : file;
	};
	const element = id => {
		if (!elements.has(id)) elements.set(id, new FakeElement(id));
		return elements.get(id);
	};
	const context = {
		Date: class extends Date { static now() { return now; } },
		Math, Number, String, Array, Object, JSON, Promise, Error, Set, Map,
		split: { isChild: () => Boolean(options.isSplitChild) },
		getMessageText: key => key === 'M0010' ? options.locale ?? 'en' : key,
		extensionVersion: options.version ?? '2026.12.9',
		chrome: { runtime: { getManifest: () => ({ version: options.version ?? '2026.12.9' }) } },
		assert(condition) { if (!condition) throw new Error('assertion failed'); },
		isNonEmptyString: value => typeof value === 'string' && value !== '',
		isMobileDevice: () => false,
		wrapErrors: callback => (...args) => callback(...args),
		wait: () => Promise.resolve(),
		log: { logOk: text => calls.logs.push(text), logInfo: text => calls.logs.push(text), logError: text => calls.logs.push(text) },
		settings: {
			get: name => settingsValues[name],
			set: (name, value) => { settingsValues[name] = value; },
			getSettingParam: name => ({ currentValue: settingsValues[name], initialValue: initialValues[name] }),
			flushChanges() {}
		},
		loader: {
			loadJson(promiseCancellation, url) {
				calls.loads.push(url);
				if (options.loadThrows) throw options.loadThrows;
				const remote = url.startsWith(MANIFEST_URL) ? options.remote ?? { version: '2026.12.9' } : remoteFile(url);
				return remote instanceof Error || typeof remote === 'string' ? Promise.reject(remote instanceof Error ? remote.message : remote) : Promise.resolve(remote);
			},
			loadText(promiseCancellation, url) {
				calls.loads.push(url);
				const remote = remoteFile(url);
				return remote instanceof Error ? Promise.reject(remote.message) : Promise.resolve(remote);
			}
		},
		windows: { open: name => calls.opened.push(name), setupScrollIndicator() {} },
		events: { addHandler: (name, handler) => calls.handlers.push(name) },
		i18n: { formatDate: String, InsertAdjacentHtmlMessage: (target, position, key) => { const node = new FakeElement(); node.title = ''; node.key = key; (typeof target === 'string' ? element(target) : target).appendChild(node); return node; } },
		element,
		showElement: (id, shouldShow) => { element(id).hidden = !shouldShow; return element(id); },
		isElementShown: id => !element(id).hidden,
		document: { createElement: tag => new FakeElement(tag) }
	};
	context.globalThis = context;
	vm.createContext(context);
	const news = (await loadModule(context, 'src/player/news.js')).createNews();
	const flush = async () => { for (let index = 0; index < 10; index++) await new Promise(setImmediate); };
	return { news, calls, settingsValues, element, flush };
}

test('a newer version on GitHub opens the update banner', async () => {
	const { news, calls, flush } = await createNews({ version: '2026.12.9', remote: { version: '2026.12.10' } });
	news.start();
	await flush();
	assert.equal(calls.loads[0].split('?')[0], MANIFEST_URL, 'reads the manifest on main');
	assert.deepEqual(calls.opened.filter(name => name === 'extension-update'), [ 'extension-update' ]);
});

test('a second update on the same day counts as newer', async () => {
	const { news, calls, flush } = await createNews({ version: '2026.12.9', remote: { version: '2026.12.9.1' } });
	news.start();
	await flush();
	assert.ok(calls.opened.includes('extension-update'));
});

test('the same or an older version on GitHub does not open the banner', async () => {
	for (const remoteVersion of [ '2026.12.9', '2026.12.8' ]) {
		const { news, calls, flush } = await createNews({ version: '2026.12.9', remote: { version: remoteVersion } });
		news.start();
		await flush();
		assert.ok(!calls.opened.includes('extension-update'), remoteVersion);
	}
});

test('the update check runs at most once a day', async () => {
	const now = 100 * DAY;
	const recent = await createNews({ now, settings: { lastExtensionUpdateCheck: now - DAY + 60e3 }, remote: { version: '2027.1.1' } });
	recent.news.start();
	await recent.flush();
	assert.deepEqual(recent.calls.loads, [], 'checked less than a day ago');
	const old = await createNews({ now, settings: { lastExtensionUpdateCheck: now - DAY - 60e3 }, remote: { version: '2027.1.1' } });
	old.news.start();
	await old.flush();
	assert.equal(old.calls.loads.filter(url => url.startsWith(MANIFEST_URL)).length, 1, 'one manifest check');
	assert.ok(old.calls.opened.includes('extension-update'), 'shown again on the next day until updated');
	assert.equal(old.settingsValues.lastExtensionUpdateCheck, now);
});

test('a failed or odd answer from GitHub does not open the banner', async () => {
	for (const remote of [ 'Server returned code 404', { version: 'main' }, { name: 'no version' } ]) {
		const { news, calls, flush } = await createNews({ remote });
		news.start();
		await flush();
		assert.ok(!calls.opened.includes('extension-update'), JSON.stringify(remote));
		assert.ok(calls.logs.some(text => text.includes('Failed to check for extension update')), JSON.stringify(remote));
	}
});

const newsOpened = calls => calls.opened.filter(name => name === 'news').length;
const checkedToday = { lastExtensionUpdateCheck: 100 * 24 * 60 * 60e3 };

test('after updating, what changed is shown once by itself', async () => {
	const { news, calls, settingsValues, element, flush } = await createNews({ version: '2026.12.9', settings: { ...checkedToday, previousVersionName: '2025.6.16' } });
	news.start();
	await flush();
	assert.equal(newsOpened(calls), 1);
	const body = element('news-body');
	assert.ok(body.children.some(child => child.key === 'F1633'), 'the new entry is listed');
	assert.ok(!element('postpone-news').hidden, 'with the button that marks it as read');
	assert.equal(settingsValues.previousVersionName, '2025.6.16', 'not marked as read until the viewer says so');
});

test('what changed is not shown by itself on a fresh install, without news, or in split view', async () => {
	const cases = [
		[ 'fresh install', { version: '2026.12.9', settings: { ...checkedToday, previousVersionName: '2000.1.1' } } ],
		[ 'already read', { version: '2026.12.9', settings: { ...checkedToday, previousVersionName: '2026.12.9' } } ],
		[ 'split view stream', { version: '2026.12.9', isSplitChild: true, settings: { ...checkedToday, previousVersionName: '2025.6.16' } } ]
	];
	for (const [ name, options ] of cases) {
		const { news, calls, flush } = await createNews(options);
		news.start();
		await flush();
		assert.equal(newsOpened(calls), 0, name);
	}
});

test('the player is allowed to load the update check from this repo, and nothing else on GitHub', async () => {
	const { createTwitch } = await import('./twitch-harness.mjs');
	const { twitch } = await createTwitch(() => ({}));
	assert.doesNotThrow(() => twitch.checkUrlAvailability(`${MANIFEST_URL}?1796831119810`));
	assert.throws(() => twitch.checkUrlAvailability('https://raw.githubusercontent.com/someone-else/repo/main/manifest.json'), /Unknown URL/);
	assert.throws(() => twitch.checkUrlAvailability('https://coolcmd.github.io/tw5/version.json'), /Unknown URL/, 'the old update site is no longer used');
	const news = read('src/player/news.js');
	assert.ok(news.includes(`const updateManifestUrl = '${MANIFEST_URL}';`), 'the same address the check uses');
});

test('an unexpected failure of the update check is logged and the player keeps going', async () => {
	const { news, calls, flush } = await createNews({ loadThrows: new Error('Unknown URL: https://example.test/') });
	news.start();
	await flush();
	assert.ok(!calls.opened.includes('extension-update'));
	assert.ok(calls.logs.some(text => text.includes('Failed to check for extension update') && text.includes('Unknown URL')));
});

const REMOTE_NEWS = "\t\tconst _newsModule = [ [ '2026.12.12', 'J1010', 'F3' ], [ '2026.12.11', 'J1010', 'F2' ], [ '2026.12.9', 'J1010', 'F1' ] ];\n";
const listed = element => element('extension-update-news').children.map(child => child.id === 'h4' ? `# ${child.textContent}` : child.children.map(item => item.textContent).join(' / '));

test('the update banner lists what is new in the newer versions, in the viewer\'s language', async () => {
	const files = {
		'src/player/news.js': REMOTE_NEWS,
		'_locales/de/messages.json': { F1: { message: '<ul><li>Alt</ul>' }, F2: { message: '<ul><li>Zwei<li>Drei &amp; vier</ul>' }, F3: { message: '<ul><li><b>Neu</b></ul>' } }
	};
	const { news, calls, element, flush } = await createNews({ version: '2026.12.9', locale: 'de', remote: { version: '2026.12.12' }, files });
	news.start();
	await flush();
	assert.ok(calls.opened.includes('extension-update'));
	assert.deepEqual(calls.loads.map(url => url.split('?')[0]), [ MANIFEST_URL, `${REPO_URL}src/player/news.js`, `${REPO_URL}_locales/de/messages.json` ]);
	assert.deepEqual(listed(element), [ `# ${Date.UTC(2026, 11, 12)}`, 'Neu', `# ${Date.UTC(2026, 11, 11)}`, 'Zwei / Drei & vier' ], 'only the newer versions, as plain text');
});

test('the banner falls back to English when the viewer\'s language is not on GitHub', async () => {
	const files = { 'src/player/news.js': REMOTE_NEWS, '_locales/en/messages.json': { F2: { message: '<ul><li>Two</ul>' }, F3: { message: '<ul><li>Three</ul>' } } };
	const { news, element, flush } = await createNews({ version: '2026.12.11', locale: 'xx', remote: { version: '2026.12.12' }, files });
	news.start();
	await flush();
	assert.deepEqual(listed(element), [ `# ${Date.UTC(2026, 11, 12)}`, 'Three' ]);
});

test('if what is new cannot be loaded, the banner still shows how to update', async () => {
	for (const files of [ {}, { 'src/player/news.js': REMOTE_NEWS } ]) {
		const { news, calls, element, flush } = await createNews({ version: '2026.12.9', remote: { version: '2026.12.12' }, files });
		news.start();
		await flush();
		assert.ok(calls.opened.includes('extension-update'), 'the banner opens');
		assert.deepEqual(listed(element), [], 'with no list');
		assert.ok(calls.logs.some(text => text.includes('Failed to load what\'s new for the update')), JSON.stringify(Object.keys(files)));
	}
});

test('until the viewer updates, the banner shows on every load, without checking GitHub again', async () => {
	const now = 100 * DAY;
	const first = await createNews({ now, version: '2026.12.9', remote: { version: '2026.12.12' }, files: { 'src/player/news.js': REMOTE_NEWS, '_locales/en/messages.json': { F3: { message: '<ul><li>Three</ul>' } } } });
	first.news.start();
	await first.flush();
	assert.equal(first.settingsValues.latestExtensionVersion, '2026.12.12', 'the newest version is remembered');
	const later = await createNews({ now: now + 60e3, version: '2026.12.9', settings: { ...first.settingsValues }, files: { 'src/player/news.js': REMOTE_NEWS, '_locales/en/messages.json': { F3: { message: '<ul><li>Three</ul>' } } } });
	later.news.start();
	await later.flush();
	assert.ok(later.calls.opened.includes('extension-update'), 'shown again on a later load the same day');
	assert.ok(!later.calls.loads.some(url => url.startsWith(MANIFEST_URL)), 'GitHub is checked at most once a day');
	assert.deepEqual(listed(later.element), [ `# ${Date.UTC(2026, 11, 12)}`, 'Three' ], 'with what is new');
	const updated = await createNews({ now: now + 120e3, version: '2026.12.12', settings: { ...first.settingsValues, previousVersionName: '2026.12.12' } });
	updated.news.start();
	await updated.flush();
	assert.ok(!updated.calls.opened.includes('extension-update'), 'gone once the viewer has that version');
	assert.deepEqual(updated.calls.loads, []);
});

test('a check that finds no newer version opens no banner and remembers that version', async () => {
	const { news, calls, settingsValues, flush } = await createNews({ version: '2026.12.12', settings: { latestExtensionVersion: '2026.12.12' }, remote: { version: '2026.12.12' } });
	news.start();
	await flush();
	assert.ok(!calls.opened.includes('extension-update'));
	assert.equal(settingsValues.latestExtensionVersion, '2026.12.12');
});
