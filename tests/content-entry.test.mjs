// Runs the real src/entries/content-main.js to check which content modules start on each kind of page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { loadModule } from './kit/modules.mjs';

async function runContentEntry(page) {
	const started = [];
	const module = name => () => ({ start: () => started.push(name) });
	const context = vm.createContext({
		createPageState: () => ({ parseAddress: () => ({ page }) }),
		createChatTheme: module('chatTheme'),
		createNavigation: module('navigation'),
		createRaid: module('raid'),
		location: { href: 'https://www.twitch.tv/' },
		performance: { now: () => 0 },
		log: { logOk() {} },
		wrapErrors: callback => callback,
		setErrorReporter() {},
		setWorkFinished() {},
		globalIsWorkFinished: false
	});
	await loadModule(context, 'src/entries/content-main.js');
	return started;
}

test('a chat page starts the raid watcher and the chat theme sync', async () => {
	const started = await runContentEntry('CHANNEL_CHAT');
	assert.ok(started.includes('raid'));
	assert.ok(started.includes('chatTheme'), 'the player chat follows and saves the theme');
	assert.ok(!started.includes('navigation'));
});

test('other Twitch pages start the theme sync and navigation', async () => {
	const started = await runContentEntry('CHANNEL');
	assert.deepEqual([ ...started ].sort(), [ 'chatTheme', 'navigation' ]);
});
