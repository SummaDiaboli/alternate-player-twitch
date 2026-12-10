// Checks backup stream tokens in the real src/player/twitch.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTwitch } from './twitch-harness.mjs';

test('backup tokens for all player types come from one anonymous request', async () => {
	const { twitch, sentRequests } = await createTwitch(() => ({}));
	await twitch.startInternal('somechannel');
	const types = twitch.getBackupPlayerTypes();
	const urls = await twitch.getBackupOptionListUrls(null, types);
	assert.equal(sentRequests.length, 1);
	assert.equal(sentRequests[0].headers.Authorization, undefined, 'no login sent');
	assert.deepEqual([ ...urls.keys() ], [ ...types ]);
	for (const url of urls.values()) {
		assert.match(url, /^https:\/\/usher\.ttvnw\.net\/api\/channel\/hls\/somechannel\.m3u8\?/);
	}
});

test('an encrypted backup token fails only that player type, not the player', async () => {
	const { twitch, shownMessages } = await createTwitch(playerType => playerType === 'autoplay' ? { ci_gb: true } : {});
	await twitch.startInternal('somechannel');
	const urls = await twitch.getBackupOptionListUrls(null, twitch.getBackupPlayerTypes());
	assert.deepEqual(shownMessages, [], 'no error page');
	assert.doesNotMatch(urls.get('autoplay'), /^https?:/, 'autoplay marked as failed');
	assert.match(urls.get('popout'), /^https:/, 'other types still usable');
});
