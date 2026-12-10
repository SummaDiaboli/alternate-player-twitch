// Runs the real src/entries/content.js to check which content modules start on each kind of page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { read } from './harness.mjs';

function runContentEntry(page) {
	const started = [];
	const module = name => ({ create: () => ({ start: () => started.push(name) }) });
	const context = vm.createContext({
		TW5: {
			content: {
				pageState: { create: () => ({ parseAddress: () => ({ page }) }) },
				chatTheme: module('chatTheme'),
				navigation: module('navigation'),
				raid: module('raid')
			}
		},
		location: { href: 'https://www.twitch.tv/' },
		performance: { now: () => 0 },
		log: { logOk() {} },
		wrapErrors: callback => callback,
		setErrorReporter() {},
		globalIsWorkFinished: false
	});
	vm.runInContext(read('src/entries/content.js'), context, { filename: 'src/entries/content.js' });
	return started;
}

test('a chat page starts the raid watcher and the chat theme sync', () => {
	const started = runContentEntry('CHANNEL_CHAT');
	assert.ok(started.includes('raid'));
	assert.ok(started.includes('chatTheme'), 'the player chat follows and saves the theme');
	assert.ok(!started.includes('navigation'));
});

test('other Twitch pages start the theme sync and navigation', () => {
	const started = runContentEntry('CHANNEL');
	assert.deepEqual([ ...started ].sort(), [ 'chatTheme', 'navigation' ]);
});
