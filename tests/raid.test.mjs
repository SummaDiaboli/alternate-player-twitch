// Raids and the runtime messages between the content script, the player and the background.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTwitch } from './twitch-harness.mjs';
import { MESSAGE_PROTOCOL, TEST_EVENT } from './contracts.mjs';
import { loadCommon, read } from './harness.mjs';
import { player, contentCode, background, playerCode } from './kit/sources.mjs';

test('raid pause handoff is stored per tab and consumed once', async () => {
	const state = await loadCommon();
	assert.equal(state.takeRaidPausePending(), false);
	state.setRaidPausePending(false);
	assert.equal(state.takeRaidPausePending(), false);
	state.setRaidPausePending(true);
	assert.equal(state.takeRaidPausePending(), true);
	assert.equal(state.takeRaidPausePending(), false);
});

test('raid test seam is present and stable', () => {
	assert.match(playerCode, new RegExp(`addEventListener\\('${TEST_EVENT}'`));
	assert.match(playerCode, /detail, 'channel'\)/);
});

test('runtime messages name their type in one field, with English values only', () => {
	const allCode = [ contentCode, background, playerCode ].join('\n');
	// A message may carry a JSDoc cast: sendMessage(/** @type {RuntimeMessage} */ ({ type: … })).
	const sentTypes = [...allCode.matchAll(/sendMessage\((?:\/\*\*[^*]*\*\/\s*\()?\{\s*(\w+): '([^']+)'/g)];
	assert.ok(sentTypes.length >= 4, 'messages are found');
	for (const [ , field, value ] of sentTypes) {
		assert.equal(field, 'type', `message ${value} names its type in "type"`);
		assert.ok(Object.values(MESSAGE_PROTOCOL).includes(value), `${value} is a known message type`);
	}
	for (const value of Object.values(MESSAGE_PROTOCOL)) {
		assert.ok(allCode.includes(`message.type === '${value}'`), `${value} is listened for`);
	}
	assert.doesNotMatch(allCode, /message\.request(?:Text)?\b/);
	assert.doesNotMatch(allCode, /'(?:Рейд|ВставитьСторонниеРасширения|ЭтотКаналУжеОткрыт)'/);
	// Another tab answers true when it has this channel open; no answer at all rejects, which is not an error.
	assert.match(playerCode, /\.then\(response => \{\s*if \(response === true\) \{[\s\S]*?\}\)\.catch\(/);
});

test('raid message listener stays registered while chat is closed', () => {
	const twitchSource = read('src/player/twitch.js');
	assert.match(twitchSource, /chrome\.runtime\.onMessage\.addListener\(handleChatMessage\);/);
	assert.doesNotMatch(twitchSource, /function openChat\(\) \{\s*chrome\.runtime\.onMessage\.addListener/);
	assert.doesNotMatch(twitchSource, /onMessage\.removeListener\(handleChatMessage\)/);
});

test('paused playback carries through raid navigation', () => {
	const twitchSource = read('src/player/twitch.js');
	assert.match(twitchSource, /state === stoppedState \|\| state === repeatState && !!mediaElement && mediaElement\.paused/);
	assert.match(twitchSource, /setRaidPausePending\(isPlaybackPaused\(\)\);/);
	assert.match(player, /const shouldStartPaused = !isSplitChild && takeRaidPausePending\(\);/);
	assert.match(player, /if \(shouldStartPaused\) \{[\s\S]*?controls\.stopWatchingStream\(\);/);
});

test('split raids are handled once by the parent and scoped to the selected tile', () => {
	const split = read('src/player/split.js');
	const twitchSource = read('src/player/twitch.js');
	assert.match(split, /function handleRaid\(channel\)/);
	assert.match(split, /const tile = _tiles\[_selectedIndex\]/);
	assert.match(twitchSource, /split\.isChild\(\)[\s\S]*?return;[\s\S]*?split\.handleRaid\(channelCode\)/);
	assert.match(twitchSource, /if \(isRaidRequest \|\| isChatChannelRequest\) \{\s*goToRaidChannel\(message\.channelCode\);/);
});

test('a split view stream that is still starting ignores the chat saying which channel it shows', async () => {
	// Before the settings load, reading one fails, as in a split view stream that has just opened.
	let isRestored = false;
	const settings = { get(name) { if (!isRestored) throw new Error(`setting ${name} read before restore`); return name === 'followRaids'; } };
	const { twitch, sendRuntimeMessage } = await createTwitch(() => ({}), { settings });
	assert.doesNotThrow(() => sendRuntimeMessage({ type: 'ChatChannel', channelCode: 'other' }));
	assert.doesNotThrow(() => sendRuntimeMessage({ type: 'Raid', channelCode: 'other' }));
	isRestored = true;
	await twitch.startInternal('somechannel');
});
