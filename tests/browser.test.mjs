// The extension APIs the player calls for its tab and cookies. Errors arrive as promise rejections.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_PARTY_JS } from './contracts.mjs';
import { loadCommon, read } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';

async function loadBrowser({ tab = { id: 7 }, cookies = [], fail = '' } = {}) {
	const { context, calls } = await loadCommon();
	const shownMessages = [];
	const removed = [];
	const answer = (name, value) => name === fail ? Promise.reject(new Error(`${name} failed`)) : Promise.resolve(value);
	context.chrome.tabs = { TAB_ID_NONE: -1, getCurrent: () => answer('getCurrent', tab) };
	context.chrome.cookies = {
		getAll: details => answer('getAll', cookies.filter(cookie => details.url.startsWith(cookie.url))),
		remove: details => {
			removed.push(details);
			return answer('remove', details);
		}
	};
	context.debug = {
		finishAndShowMessage(code) {
			shownMessages.push(code);
			throw void 0;
		}
	};
	const browser = await loadModule(context, 'src/player/browser.js');
	return { browser, shownMessages, removed, calls };
}

test('the player remembers its own tab', async () => {
	const { browser } = await loadBrowser({ tab: { id: 42 } });
	assert.ok(Number.isNaN(browser.getCurrentTabId()));
	await browser.getCurrentTab();
	assert.equal(browser.getCurrentTabId(), 42);
});

test('without its tab, the player shows an error', async () => {
	for (const options of [ { fail: 'getCurrent' }, { tab: null }, { tab: { id: -1 } } ]) {
		const { browser, shownMessages } = await loadBrowser(options);
		await assert.rejects(browser.getCurrentTab());
		assert.deepEqual(shownMessages, [ 'J0221' ], JSON.stringify(options));
	}
});

test('cookies are read and removed for an address', async () => {
	const cookie = { url: 'https://www.twitch.tv/', name: 'unique_id', value: 'abc' };
	const { browser, removed } = await loadBrowser({ cookies: [ cookie ] });
	assert.deepEqual(await browser.getAllCookies('https://www.twitch.tv/tw5~storage/'), [ cookie ]);
	await browser.removeCookie('tw5~gqltoken', 'https://www.twitch.tv/tw5~storage/');
	assert.deepEqual(removed.map(details => ({ ...details })), [ { name: 'tw5~gqltoken', url: 'https://www.twitch.tv/tw5~storage/' } ]);
});

test('a failed cookie call shows an error', async () => {
	for (const [ fail, call ] of [ [ 'getAll', browser => browser.getAllCookies('https://www.twitch.tv/') ], [ 'remove', browser => browser.removeCookie('a', 'https://www.twitch.tv/') ] ]) {
		const { browser, shownMessages } = await loadBrowser({ fail });
		await assert.rejects(call(browser));
		assert.deepEqual(shownMessages, [ 'J0221' ], fail);
	}
});

test('extension API calls use promises, not callbacks that check chrome.runtime.lastError', () => {
	const readers = FIRST_PARTY_JS.filter(file => read(file).includes('runtime.lastError'));
	assert.deepEqual(readers, []);
});
