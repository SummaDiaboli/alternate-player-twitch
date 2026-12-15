// The "Following" window: followed live channels and drops progress.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOCALES } from './contracts.mjs';
import { loadCommon, read, readJson } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';
import { compactHtml, cssText } from './kit/markup.mjs';

function fakeElement(tagName, id = '') {
	const attributes = new Map();
	const listeners = new Map();
	const node = {
		tagName, id, nodeType: 1, className: '', textContent: '', title: '', src: '', href: '', rel: '', target: '', type: '', value: 0, max: 0,
		children: [],
		setAttribute: (name, value) => attributes.set(name, String(value)),
		getAttribute: name => attributes.get(name) ?? null,
		removeAttribute: name => attributes.delete(name),
		hasAttribute: name => attributes.has(name),
		append(...children) { node.children.push(...children); },
		replaceChildren(...children) { node.children = children; },
		addEventListener: (name, listener) => listeners.set(name, listener),
		click(event = {}) { const listener = listeners.get('click'); if (listener) listener({ stopPropagation() {}, ...event }); }
	};
	return node;
}
// Every element under `node`, depth first.
const all = node => [ node, ...node.children.flatMap(all) ];
const texts = node => all(node).map(child => child.textContent).filter(Boolean);
const byClass = (node, className) => all(node).filter(child => child.className.split(' ').includes(className));

const MESSAGES = { F1646: 'none live', F1647: 'log in', F1648: 'could not load', F1649: 'see all', F1651: 'ends $1', F1652: 'min', F1653: 'ready', F1656: 'loading', A1658: 'add to split' };

async function createWindow({ followed, drops, now = 0, game = 'Game A' }) {
	const { context } = await loadCommon();
	const elements = new Map();
	context.document.getElementById = id => {
		if (!elements.has(id)) elements.set(id, fakeElement('div', id));
		return elements.get(id);
	};
	context.document.createElement = tagName => fakeElement(tagName);
	const { createFollowingWindow } = await loadModule(context, 'src/player/controls/following.js');
	const calls = { followed: 0, drops: 0, switched: [], split: [] };
	let clock = now;
	const view = createFollowingWindow({
		getFollowedLive: () => { calls.followed++; return typeof followed === 'function' ? followed() : followed; },
		getDropsProgress: () => { calls.drops++; return typeof drops === 'function' ? drops() : drops; },
		now: () => clock,
		getText: (code, substitution) => (MESSAGES[code] || code).replace('$1', substitution ?? ''),
		formatNumber: String,
		formatDate: ms => `date ${ms}`,
		getCurrentGame: () => game,
		switchTo: login => calls.switched.push(login),
		addToSplit: login => calls.split.push(login)
	});
	const settle = () => new Promise(resolve => setImmediate(resolve));
	return { view, calls, element: id => context.document.getElementById(id), settle, setNow: ms => { clock = ms; } };
}

const channels = [
	{ login: 'big', name: 'Big', avatarUrl: 'https://cdn.test/big.png', title: 'Big title', gameName: 'Game', viewerCount: 5000, isCurrent: false },
	{ login: 'here', name: 'Here', avatarUrl: 'https://cdn.test/here.png', title: 'Here title', gameName: '', viewerCount: 10, isCurrent: true }
];
const campaigns = [ {
	name: 'Campaign', gameName: 'Game A', endsAt: 1000,
	drops: [
		{ name: 'sticker', imageUrl: '', minutesWatched: 60, minutesRequired: 60, isClaimed: false, isReady: true },
		{ name: 'costume', imageUrl: '', minutesWatched: 32, minutesRequired: 240, isClaimed: false, isReady: false }
	]
} ];

test('the followed live channels are listed, and clicking one switches the player to it', async () => {
	const { view, calls, element, settle } = await createWindow({ followed: Promise.resolve({ channels, hasMore: false }), drops: Promise.resolve([]) });
	view.refresh();
	assert.deepEqual(texts(element('following-message')), [ 'loading' ]);
	await settle();
	const rows = element('following-list').children;
	assert.equal(rows.length, 2);
	assert.ok(texts(rows[0]).includes('Big'));
	const firstLine = byClass(rows[0], 'following-line')[0];
	assert.deepEqual(firstLine.children.map(child => [ child.className, child.textContent ]),
		[ [ 'following-name ellipsis', 'Big' ], [ 'following-viewers', '5000' ] ], 'name and viewers on one line, at opposite ends');
	assert.equal(byClass(rows[0], 'following-avatar')[0].src, 'https://cdn.test/big.png');
	assert.equal(byClass(rows[0], 'following-title')[0].textContent, 'Big title', 'the title on the next line');
	assert.equal(byClass(rows[0], 'following-title')[0].title, 'Game · Big title', 'the game and whole title on hover');
	assert.equal(byClass(rows[1], 'following-title')[0].title, 'Here title', 'no game');
	assert.equal(element('following-message').hasAttribute('hidden'), true);
	rows[0].click();
	assert.deepEqual(calls.switched, [ 'big' ]);
	assert.ok(rows[1].className.includes('following-current'));
	rows[1].click();
	assert.deepEqual(calls.switched, [ 'big' ], 'the channel playing now is not reloaded');
});

test('the + button adds a channel to the split view without switching', async () => {
	const { view, calls, element, settle } = await createWindow({ followed: Promise.resolve({ channels, hasMore: false }), drops: Promise.resolve([]) });
	view.refresh();
	await settle();
	const button = byClass(element('following-list').children[0], 'following-split')[0];
	assert.equal(button.title, 'add to split');
	button.click();
	assert.deepEqual(calls.split, [ 'big' ]);
	assert.deepEqual(calls.switched, []);
	assert.equal(byClass(element('following-list').children[1], 'following-split').length, 0, 'not for the channel playing now');
});

test('the window says why the list is empty', async () => {
	for (const [ followed, message ] of [
		[ () => Promise.resolve(null), 'log in' ],
		[ () => Promise.resolve({ channels: [], hasMore: false }), 'none live' ],
		[ () => Promise.reject('GQL errors: PersistedQueryNotFound'), 'could not load' ]
	]) {
		const { view, element, settle } = await createWindow({ followed, drops: Promise.resolve(null) });
		view.refresh();
		await settle();
		assert.deepEqual(texts(element('following-message')), [ message ]);
		assert.equal(element('following-message').hasAttribute('hidden'), false);
		assert.equal(element('following-list').children.length, 0);
	}
});

test('a long list links to Twitch\'s following page', async () => {
	const { view, element, settle } = await createWindow({ followed: Promise.resolve({ channels, hasMore: true }), drops: Promise.resolve([]) });
	view.refresh();
	await settle();
	assert.equal(element('following-more').hasAttribute('hidden'), false);
});

test('the list is asked for again only after a minute, or after a failure', async () => {
	let answer = () => Promise.reject('fail');
	const { view, calls, settle, setNow } = await createWindow({ followed: () => answer(), drops: Promise.resolve([]) });
	view.refresh();
	await settle();
	answer = () => Promise.resolve({ channels, hasMore: false });
	view.refresh();
	await settle();
	assert.equal(calls.followed, 2, 'a failure is retried on the next opening');
	setNow(30e3);
	view.refresh();
	await settle();
	assert.equal(calls.followed, 2, 'fresh for a minute');
	setNow(70e3);
	view.refresh();
	await settle();
	assert.equal(calls.followed, 3);
});

test('drops show each campaign with progress and ready drops, and a link to claim on Twitch', async () => {
	const { view, element, settle } = await createWindow({ followed: Promise.resolve({ channels, hasMore: false }), drops: Promise.resolve(campaigns) });
	view.refresh();
	await settle();
	assert.equal(element('following-drops').hasAttribute('hidden'), false);
	const list = element('drops-list');
	assert.ok(texts(list).includes('Game A: Campaign'));
	assert.ok(texts(list).includes('ends date 1000'));
	const items = byClass(list, 'drops-item');
	assert.equal(items.length, 2);
	assert.ok(texts(items[0]).includes('ready'));
	assert.ok(texts(items[1]).includes('32 / 240 min'));
	const bar = all(items[1]).find(child => child.tagName === 'progress');
	assert.equal(bar.value, 32);
	assert.equal(bar.max, 240);
});

test('only campaigns for the game the stream is playing are shown', async () => {
	const other = { ...campaigns[0], name: 'Other', gameName: 'Game B' };
	const both = () => Promise.resolve([ other, campaigns[0] ]);
	const shown = await createWindow({ followed: Promise.resolve({ channels, hasMore: false }), drops: both, game: 'game a' });
	shown.view.refresh();
	await shown.settle();
	assert.deepEqual(byClass(shown.element('drops-list'), 'drops-campaign-name').map(node => node.textContent), [ 'Game A: Campaign' ], 'matched without regard to case');
	for (const game of [ 'Game C', '' ]) {
		const hidden = await createWindow({ followed: Promise.resolve({ channels, hasMore: false }), drops: both, game });
		hidden.view.refresh();
		await hidden.settle();
		assert.equal(hidden.element('following-drops').hasAttribute('hidden'), true, `game "${game}"`);
	}
});

test('drops are hidden when there are none, when logged out, or when they fail to load', async () => {
	for (const drops of [ () => Promise.resolve([]), () => Promise.resolve(null), () => Promise.reject('fail') ]) {
		const { view, element, settle } = await createWindow({ followed: Promise.resolve({ channels, hasMore: false }), drops });
		view.refresh();
		await settle();
		assert.equal(element('following-drops').hasAttribute('hidden'), true);
	}
});

test('the window has its panel button, is hidden in split tiles, and shows Twitch\'s text as text only', () => {
	const html = compactHtml('player.html');
	assert.match(html, /data-window-toggle=following data-i18n=\^A1657/);
	assert.match(html, /<div id=following class="following window">/);
	for (const id of [ 'following-message', 'following-list', 'following-more', 'following-drops', 'drops-list' ]) {
		assert.match(html, new RegExp(`id=${id}[ >]`), id);
	}
	assert.match(html, /href=https:\/\/www\.twitch\.tv\/drops\/inventory/);
	assert.match(cssText('player.css'), /\.split-child \[data-window-toggle="?following"?\]/);
	const code = read('src/player/controls/following.js');
	assert.doesNotMatch(code, /innerHTML|insertAdjacentHTML/);
	const controls = read('src/player/controls.js');
	assert.match(controls, /events\.addHandler\('window-opened-following', /);
	assert.match(controls, /getCurrentGame: \(\) => _streamGameTitle/);
});

test('every language has the window\'s texts', () => {
	for (const locale of LOCALES) {
		const messages = readJson(`_locales/${locale}/messages.json`);
		for (const key of [ 'F1645', 'F1646', 'F1647', 'F1648', 'F1649', 'F1650', 'F1651', 'F1652', 'F1653', 'F1655', 'F1656', 'A1657', 'A1658' ]) {
			assert.ok(messages[key] && messages[key].message, `${locale} ${key}`);
		}
		assert.match(messages.F1651.message, /\$1/, `${locale} F1651 has the date`);
	}
});

test('the viewer count has a person icon in the text colour', () => {
	const css = cssText('player.css');
	assert.match(css, /\.following-viewers::before\{content:'';[^}]*mask:url\(player\.svg#svg-viewers\)[^}]*background:currentColor/);
	assert.match(read('player.svg'), /<g id="svg-viewers"><path /);
});
