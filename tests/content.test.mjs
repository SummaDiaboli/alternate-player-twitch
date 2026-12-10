// The content script on twitch.tv: its button and the chat theme bridge.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTENT_MAIN_JS } from './contracts.mjs';
import { read } from './harness.mjs';

test('content button is available on every top-frame page', () => {
	const navigation = read('src/content/navigation.js');
	assert.match(navigation, /function isOurButtonPage\(\)/);
	assert.match(navigation, /return !!globalParsedAddress;/);
	assert.match(navigation, /if \(!isOurButtonPage\(\)\) \{\s*return false;\s*\}/);
	assert.match(navigation, /if \(window\.top === window\) \{\s*watchPageMarkup\(\);\s*watchUrl\(\);\s*\}/);
	assert.match(navigation, /event\.button === leftButton && addressObject\.page === 'POSSIBLE_LIVE_STREAM'/);
	assert.doesNotMatch(navigation, /addressValue\.page === 'POSSIBLE_LIVE_STREAM' && window\.top === window/);
});

test('Twitch site dark theme is bridged to the player chat', () => {
	const chatTheme = read('src/content/chatTheme.js');
	const twitch = read('src/player/twitch.js');
	const chat = read('src/player/chat.js');
	assert.match(chatTheme, /tw-root--theme-dark/);
	assert.match(chatTheme, /tw-root--theme-light/);
	assert.match(chatTheme, /tw5~chat-theme/);
	assert.match(chatTheme, /domain=\.twitch\.tv/);
	assert.match(chatTheme, /chrome\.storage\.local\.set/);
	assert.match(chatTheme, /chrome\.storage\.onChanged\.addListener/);
	assert.match(chatTheme, /chatPathPattern\.test\(location\.pathname\)/);
	assert.match(read(CONTENT_MAIN_JS), /chatTheme\.start\(\);/);
	assert.match(twitch, /let _isSiteDarkTheme = false;/);
	assert.match(twitch, /case 'tw5~chat-theme':/);
	assert.match(twitch, /getChatUrl\(_channelCode, settings\.get\('isFullChat'\), _isSiteDarkTheme, settings\.get\('shouldDimChat'\)\)/);
	assert.match(read('src/shared/helpers.js'), /isDarkTheme \? '&darkpopout' : ''/);
	assert.match(chat, /events\.addHandler\('twitch-chat-theme-changed', applyUrl\)/);
});
