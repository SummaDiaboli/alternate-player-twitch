// Checks which theme the single-stream chat opens with, in the real src/player/twitch.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTwitch } from './twitch-harness.mjs';

const themeCookie = value => ({ name: 'tw5~chat-theme', value, domain: '.twitch.tv', path: '/tw5~storage/' });

test('the chat opens in the saved theme, including one chosen in the player chat', async () => {
	// The cookie is only written on twitch.tv; a switch made in the player chat is only in storage.
	const { twitch } = await createTwitch(void 0, { cookies: [ themeCookie('dark') ], storedValues: { tw5ChatTheme: 'light' } });
	await twitch.startInternal('somechannel');
	assert.doesNotMatch(twitch.openChat(), /darkpopout/);
});

test('the chat opens dark when dark is saved', async () => {
	const { twitch } = await createTwitch(void 0, { storedValues: { tw5ChatTheme: 'dark' } });
	await twitch.startInternal('somechannel');
	assert.match(twitch.openChat(), /darkpopout/);
});

test('without a saved theme, the twitch.tv cookie decides', async () => {
	const { twitch } = await createTwitch(void 0, { cookies: [ themeCookie('dark') ] });
	await twitch.startInternal('somechannel');
	assert.match(twitch.openChat(), /darkpopout/);
});

test('a switch made in the player chat is used next time without reloading the chat', async () => {
	const { twitch, sentEvents, changeStoredValue } = await createTwitch(void 0, { storedValues: { tw5ChatTheme: 'dark' } });
	await twitch.startInternal('somechannel');
	assert.match(twitch.openChat(), /darkpopout/, 'starts dark');
	changeStoredValue('tw5ChatTheme', 'light');
	assert.doesNotMatch(twitch.openChat(), /darkpopout/);
	assert.ok(!sentEvents.includes('twitch-chat-theme-changed'), 'the open chat restyles itself');
});

test('a theme change on twitch.tv still reloads the chat in the new theme', async () => {
	const { twitch, sentEvents, changeCookie } = await createTwitch(void 0, { storedValues: { tw5ChatTheme: 'light' } });
	await twitch.startInternal('somechannel');
	changeCookie(themeCookie('dark'));
	assert.match(twitch.openChat(), /darkpopout/);
	assert.ok(sentEvents.includes('twitch-chat-theme-changed'));
});
