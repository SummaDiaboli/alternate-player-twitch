import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readJson } from './harness.mjs';

const rules = readJson('rules.json');
const twitchHeaders = [
	{ header: 'origin', operation: 'set', value: 'https://www.twitch.tv' },
	{ header: 'referer', operation: 'set', value: 'https://www.twitch.tv/' }
];
const videoDomains = [ 'twitch.tv', 'twitchcdn.net', 'ttvnw.net', 'jtvnw.net', 'live-video.net', 'akamaized.net', 'cloudfront.net' ];

// declarativeNetRequest urlFilter: `*` matches anything, the rest literally.
function matchesUrlFilter(urlFilter, url) {
	const pattern = urlFilter.split('*').map(part => part.replace(/[.?+^$()[\]{}|\\/]/g, '\\$&')).join('.*');
	return new RegExp(`^${pattern}`).test(url);
}

test('rule ids are unique', () => {
	const ids = rules.map(rule => rule.id);
	assert.equal(new Set(ids).size, ids.length);
});

test('the player\'s requests to Twitch and its video servers look like they come from twitch.tv, in one rule', () => {
	const headerRules = rules.filter(rule => rule.action.requestHeaders);
	assert.equal(headerRules.length, 1);
	const [ rule ] = headerRules;
	assert.deepEqual(rule.action.requestHeaders, twitchHeaders);
	assert.deepEqual([...rule.condition.requestDomains].sort(), [...videoDomains].sort());
	assert.deepEqual(rule.condition.resourceTypes, [ 'xmlhttprequest' ]);
	assert.deepEqual(rule.condition.initiatorDomains, [ 'chrome-extension' ]);
});

test('Twitch chat and popout pages can still load in the player\'s frames', () => {
	const frameRules = rules.filter(rule => rule.action.responseHeaders);
	for (const rule of frameRules) {
		assert.deepEqual(rule.action.responseHeaders, [
			{ header: 'x-frame-options', operation: 'remove' },
			{ header: 'content-security-policy', operation: 'remove' }
		]);
		assert.deepEqual(rule.condition.resourceTypes, [ 'sub_frame' ]);
	}
	for (const url of [
		'https://www.twitch.tv/popout/alpha/chat?popout=',
		'https://www.twitch.tv/embed/alpha/chat?parent=x',
		'https://www.twitch.tv/alpha/chat',
		'https://www.twitch.tv/popout/?tw5gqltoken=1'
	]) {
		assert.ok(frameRules.some(rule => matchesUrlFilter(rule.condition.urlFilter, url)), url);
	}
	assert.equal(frameRules.length, 2, 'no rule repeats what another already covers');
});
