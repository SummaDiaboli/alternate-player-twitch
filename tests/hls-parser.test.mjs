// The HLS playlist parser: Twitch's variant (master) lists and segment (media) lists.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCommon } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';

async function loadParser() {
	const { context } = await loadCommon();
	const shownMessages = [];
	context.atob = atob;
	context.URL = URL;
	context.performance = { now: () => 0 };
	context.Date = Date;
	context.twitch = { isAdSegment: name => name.startsWith('Amazon') };
	context.debug = {
		finishAndShowMessage(code) {
			shownMessages.push(code);
			throw void 0;
		}
	};
	return { parser: await loadModule(context, 'src/player/hlsParser.js'), shownMessages };
}

// Values from the vm, compared as plain JSON.
const plain = value => JSON.parse(JSON.stringify(value));

const variantList = [
	'#EXTM3U',
	'#EXT-X-TWITCH-INFO:SERVER-TIME="1796694944.00",BROADCAST-ID="42",C="aHR0cHM6Ly9leGFtcGxlLmNvbS8="',
	'#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="1080p60",NAME="1080p60",AUTOSELECT=YES,DEFAULT=YES',
	'#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x1080,CODECS="avc1.64002A,mp4a.40.2",VIDEO="1080p60",FRAME-RATE=60.000',
	'1080p60/index.m3u8',
	'#EXT-X-STREAM-INF:BANDWIDTH=160000,CODECS="mp4a.40.2"',
	'https://cdn.test/audio.m3u8'
].join('\n');

test('a variant list gives each variant with its address, codecs, size and title', async () => {
	const { parser } = await loadParser();
	const list = parser.parseList(true, 'https://usher.test/channel/master.m3u8', variantList);
	assert.equal(list.streamId, '42');
	assert.equal(list.watchTrackingUrl, 'https://example.com/');
	assert.deepEqual(plain(list.options), [ {
		bitrateKbps: 8000000,
		identifier: '1080p60',
		codecString: 'avc1.64002A,mp4a.40.2',
		height: 1080,
		resolution: '1920x1080',
		frameRate: 60,
		absoluteSegmentListUrl: 'https://usher.test/channel/1080p60/index.m3u8',
		title: '1080p60'
	}, {
		bitrateKbps: 160000,
		identifier: 'CoolCmd160000',
		codecString: 'mp4a.40.2',
		height: 0,
		resolution: '',
		frameRate: 0,
		absoluteSegmentListUrl: 'https://cdn.test/audio.m3u8',
		title: list.options[1].title
	} ]);
	assert.match(list.options[1].title, /^0[.,]2 /, 'a variant without a name is titled by its bitrate');
});

const segmentList = [
	'#EXTM3U',
	'#EXT-X-VERSION:6',
	'#EXT-X-TARGETDURATION:5',
	'#EXT-X-MEDIA-SEQUENCE:100',
	'#EXT-X-TWITCH-LIVE-SEQUENCE:100',
	'#EXT-X-MAP:URI="init.mp4"',
	'#EXTINF:2.000,live',
	'100.mp4',
	'#EXT-X-DISCONTINUITY',
	'#EXT-X-DATERANGE:ID="ad",CLASS="twitch-stitched-ad",START-DATE="2026-12-08T00:00:00Z",DURATION=30,X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL",X-TV-TWITCH-AD-POD-LENGTH="1",X-TV-TWITCH-AD-POD-POSITION="0"',
	'#EXTINF:2.000,Amazon|1',
	'https://ads.test/101.mp4'
].join('\n');

test('a segment list gives its segments, ads, gaps and initialization segment', async () => {
	const { parser } = await loadParser();
	const list = parser.parseList(false, 'https://cdn.test/live/index.m3u8', segmentList);
	assert.equal(list.targetDuration, 5);
	assert.equal(list.sequenceNumber, 100);
	assert.equal(list.isEndOfList, false);
	assert.equal(list.isFMP4, true);
	assert.deepEqual(plain(list.initialization), { address: 'https://cdn.test/live/init.mp4' });
	assert.equal(list.adType, 'MIDROLL');
	assert.equal(list.adSegmentCount, 1);
	assert.deepEqual(plain(list.segments).map(({ address, duration, isAd, isGap, initAddress, time }) => ({ address, duration, isAd, isGap, initAddress, time })), [
		{ address: 'https://cdn.test/live/100.mp4', duration: 2, isAd: false, isGap: false, initAddress: 'https://cdn.test/live/init.mp4', time: 100 },
		{ address: 'https://ads.test/101.mp4', duration: 2, isAd: true, isGap: true, initAddress: 'https://cdn.test/live/init.mp4', time: null }
	]);
	assert.equal(parser.thisListEndsWithAd(list), true);
	assert.equal(parser.thisListEndsWithAd(null), false);
});

test('an ended list is marked', async () => {
	const { parser } = await loadParser();
	const list = parser.parseList(false, 'https://cdn.test/index.m3u8', '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2.0,\na.ts\n#EXT-X-ENDLIST');
	assert.equal(list.isEndOfList, true);
	assert.equal(list.isFMP4, false);
	assert.equal(parser.thisListEndsWithAd(list), false);
});

test('something that is not a playlist is refused', async () => {
	const { parser } = await loadParser();
	assert.throws(() => parser.parseList(false, 'https://cdn.test/index.m3u8', '<html>'), /not a list/);
});

test('a list from a known ad-blocking proxy stops the player with a message', async () => {
	const { parser, shownMessages } = await loadParser();
	assert.throws(() => parser.parseList(true, 'https://usher.test/', '#EXTM3U\n# shelblock.proxy'));
	assert.deepEqual(shownMessages, [ 'J0220' ]);
});

test('attribute lists and segment durations are parsed', async () => {
	const { parser } = await loadParser();
	assert.deepEqual(plain([ ...parser.parseAttributeList('BANDWIDTH=1000,CODECS="avc1.4D401F,mp4a.40.2",VIDEO="720p"') ]),
		[ [ 'BANDWIDTH', '1000' ], [ 'CODECS', 'avc1.4D401F,mp4a.40.2' ], [ 'VIDEO', '720p' ] ]);
	assert.deepEqual(plain(parser.parseEXTINF('2.002,live')), { duration: 2.002, segmentName: 'live' });
	assert.deepEqual(plain(parser.parseEXTINF('4')), { duration: 4, segmentName: '' });
});

test('a segment address without its #EXTINF line is a parsing error', async () => {
	const { parser } = await loadParser();
	assert.throws(() => parser.parseList(false, 'https://cdn.test/index.m3u8', '#EXTM3U\n#EXT-X-TARGETDURATION:2\na.ts'), /^List line parsing error:[\s\S]*a\.ts$/);
});

// A midroll of 4 clips, 30 s each (120 s in all), seen while its second clip plays.
const adBreakList = [
	'#EXTM3U',
	'#EXT-X-VERSION:3',
	'#EXT-X-TARGETDURATION:2',
	'#EXT-X-MEDIA-SEQUENCE:500',
	'#EXT-X-DATERANGE:ID="stitched-ad-1",CLASS="twitch-stitched-ad",START-DATE="2026-12-08T00:00:30.000Z",DURATION=30.000,X-TV-TWITCH-AD-POD-FILLED-DURATION="120",X-TV-TWITCH-AD-POD-LENGTH="4",X-TV-TWITCH-AD-POD-POSITION="1",X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL",X-TV-TWITCH-AD-RADS-TOKEN="t"',
	'#EXT-X-PROGRAM-DATE-TIME:2026-12-08T00:00:30.000Z',
	'#EXTINF:2.000,Amazon|1',
	'https://ads.test/500.ts',
	'#EXT-X-PROGRAM-DATE-TIME:2026-12-08T00:00:32.000Z',
	'#EXTINF:2.000,Amazon|1',
	'https://ads.test/501.ts',
	'#EXTINF:2.000,Amazon|1',
	'https://ads.test/502.ts'
].join('\n');

test('an ad break gives the time it ends and the time the list reaches, so the wait can be shown', async () => {
	const { parser } = await loadParser();
	const list = parser.parseList(false, 'https://cdn.test/index.m3u8', adBreakList);
	const startMs = Date.parse('2026-12-08T00:00:00.000Z');
	assert.equal(list.listEndTimeMs, startMs + 36e3, 'the end of the newest segment, counted on from the last time tag');
	assert.equal(list.adEndTimeMs, startMs + 30e3 + 30e3 + 2 * 30e3, 'this clip, then the 2 clips left at the break\'s average length');
});

test('without ad or time tags, both times are unknown', async () => {
	const { parser } = await loadParser();
	const list = parser.parseList(false, 'https://cdn.test/index.m3u8', '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2.0,live\na.ts');
	assert.ok(Number.isNaN(list.listEndTimeMs));
	assert.ok(Number.isNaN(list.adEndTimeMs));
});

test('an ad without the break\'s total length counts the clips left at this clip\'s length', async () => {
	const { parser } = await loadParser();
	const list = parser.parseList(false, 'https://cdn.test/index.m3u8', adBreakList.replace('X-TV-TWITCH-AD-POD-FILLED-DURATION="120",', '').replace('DURATION=30.000', 'DURATION=20.000'));
	assert.equal(list.adEndTimeMs, Date.parse('2026-12-08T00:00:30.000Z') + 20e3 + 2 * 20e3);
});
