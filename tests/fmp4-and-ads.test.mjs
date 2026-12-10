// fMP4 segments and the ad-time backup playlist (#20).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOCALES } from './contracts.mjs';
import { loadCommon, read } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';
import { compactHtml, cssText } from './kit/markup.mjs';

test('ad-time backup playlist races player types instead of stopping on ads (#20)', () => {
	const twitch = read('src/player/twitch.js');
	const variants = read('src/player/variants.js');
	const types = /const BACKUP_PLAYER_TYPES = \[([^\]]*)\]/.exec(read('src/player/twitch/backupTypes.js'));
	assert.ok(types, 'BACKUP_PLAYER_TYPES is defined');
	assert.deepEqual([...types[1].matchAll(/'([^']+)'/g)].map(match => match[1]),
		['autoplay', 'picture-by-picture', 'popout', 'frontpage']);
	assert.match(twitch, /const playerType = isAdFree \? backupType \|\| getBackupPlayerType\(\) : 'site';/);
	assert.doesNotMatch(variants, /throw 'Ad found'/);
	assert.match(variants, /_raceSessions\(promiseCancellation\)/);
});

test('fMP4 init segment and codecs travel with each queued segment (#20)', () => {
	const variants = read('src/player/variants.js');
	const converter = read('src/player/converter.js');
	assert.match(read('src/player/hlsParser.js'), /newSegment\.initAddress = initialization \? initialization\.address : '';/);
	assert.match(variants, /addedObj\.fmp4 = fmp4;/);
	assert.doesNotMatch(variants, /globalFmp4(Codecs|Initialization|HasVideo|HasAudio)\s*=/);
	assert.match(converter, /getFmp4Init\(fmp4\.initAddress\)/);
	assert.match(converter, /dataValue\.codecString = fmp4\.codecString;/);
	assert.match(read('src/player/segmentQueue.js'), /this\.fmp4 = null;/);
});

test('the ad badge says when no ad-free stream was found', () => {
	const html = compactHtml('player.html');
	assert.match(html, /<div class=hide-ads><div class=hide-ads-text data-i18n=F0669><\/div><div class=hide-ads-unavailable data-i18n=F1631><\/div><\/div>/);
	const css = cssText('player.css');
	assert.match(css, /\.ad-free-unavailable \.hide-ads-text\{display:none\}/);
	assert.match(css, /body:not\(\.ad-free-unavailable\) \.hide-ads-unavailable\{display:none\}/);
	const controls = read('src/player/controls.js');
	assert.match(controls, /events\.addHandler\('list-ad-free-unavailable', isUnavailable => \{\s*document\.body\.classList\.toggle\('ad-free-unavailable', isUnavailable\);/);
	for (const locale of LOCALES) {
		assert.ok(JSON.parse(read(`_locales/${locale}/messages.json`)).F1631, locale);
	}
});

// Runs the player's own fMP4 initialization cache with a fake loader.
async function createInitLoader() {
	const requests = [];
	const pending = [];
	const { context } = await loadCommon();
	context.loader = { load: (cancellation, method, address) => new Promise(resolve => { requests.push(address); pending.push(resolve); }) };
	context.converterModule = { convertNextSegment() {} };
	const { loadFmp4Init, getFmp4Init } = await loadModule(context, 'src/player/segmentQueue.js');
	const buffers = { get: address => getFmp4Init(address), has: address => getFmp4Init(address) !== null };
	return { loadFmp4Init, requests, buffers, finish: async bytes => { pending.shift()({ byteLength: bytes }); await new Promise(setImmediate); } };
}

test('a fresh initialization segment replaces the saved copy, an ordinary request reuses it', async () => {
	const init = await createInitLoader();
	init.loadFmp4Init('https://cdn.test/init.mp4');
	await init.finish(100);
	assert.equal(init.buffers.get('https://cdn.test/init.mp4').byteLength, 100);
	init.loadFmp4Init('https://cdn.test/init.mp4');
	assert.equal(init.requests.length, 1, 'the saved copy is reused');
	init.loadFmp4Init('https://cdn.test/init.mp4', true);
	assert.equal(init.requests.length, 2, 'downloaded again');
	assert.equal(init.buffers.has('https://cdn.test/init.mp4'), false, 'the old copy is not used meanwhile');
	init.loadFmp4Init('https://cdn.test/init.mp4', true);
	assert.equal(init.requests.length, 2, 'one download at a time');
	await init.finish(120);
	assert.equal(init.buffers.get('https://cdn.test/init.mp4').byteLength, 120);
});
