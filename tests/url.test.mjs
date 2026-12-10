import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCommon } from './harness.mjs';
import { PLAYER_URL_PREFIX } from './contracts.mjs';

const { getPlayerUrl, parseChannelList, getSplitPlayerUrl, getSplitChildUrl, isSplitChildSearch, getChatUrl, maxSplitChannels } = await loadCommon();

test('player URL uses the extension player page and channel query', () => {
	assert.equal(getPlayerUrl('targetchannel'), PLAYER_URL_PREFIX + 'targetchannel');
});

test('player URL encodes channel codes', () => {
	assert.equal(getPlayerUrl('some channel/name'), PLAYER_URL_PREFIX + 'some%20channel%2Fname');
});

test('channel list parsing normalizes and deduplicates names', () => {
	assert.deepEqual([...parseChannelList(' Alpha, beta ,ALPHA,,@gamma ')], [ 'alpha', 'beta', 'gamma' ]);
	assert.deepEqual([...parseChannelList('')], []);
	assert.deepEqual([...parseChannelList(null)], []);
});

test('channel list parsing keeps at most four channels', () => {
	assert.deepEqual([...parseChannelList('a,b,c,d,e,f')], [ 'a', 'b', 'c', 'd' ]);
	assert.equal(maxSplitChannels, 4);
});

test('split player URL keeps channels comma separated in the query', () => {
	assert.equal(getSplitPlayerUrl([ 'alpha', 'beta', 'gamma' ]), PLAYER_URL_PREFIX + 'alpha,beta,gamma');
	assert.equal(getSplitPlayerUrl('alpha, beta,alpha'), PLAYER_URL_PREFIX + 'alpha,beta');
});

test('split player URL encodes each channel without encoding the separators', () => {
	assert.equal(getSplitPlayerUrl([ 'some channel', 'name/with/slash' ]), PLAYER_URL_PREFIX + 'some%20channel,name%2Fwith%2Fslash');
});

test('split child URL reuses the player URL and adds a flag', () => {
	assert.equal(getSplitChildUrl('alpha'), PLAYER_URL_PREFIX + 'alpha&splitChild=1');
	assert.equal(isSplitChildSearch('?channel=alpha&splitChild=1'), true);
	assert.equal(isSplitChildSearch('?channel=alpha'), false);
});

test('chat URL follows the configured chat version and theme', () => {
	assert.equal(
		getChatUrl('alpha', false, false, true),
		'https://www.twitch.tv/embed/alpha/chat?darkpopout&parent=localhost'
	);
	assert.equal(
		getChatUrl('some channel', true, true, false),
		'https://www.twitch.tv/popout/some%20channel/chat?no-mobile-redirect=true&popout=&darkpopout'
	);
});
