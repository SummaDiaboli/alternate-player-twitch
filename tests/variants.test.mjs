// Drives the real src/player/variants.js against fake Twitch playlists on a manual clock, to check
// what gets queued around ad breaks (issue #20).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { loadModule } from './kit/modules.mjs';

const SEGMENT_MS = 2000;
const FIRST_SEQUENCE = 1000;
// The stream's clock at the first segment, for time tags.
const CLOCK_START_MS = Date.parse('2026-12-08T00:00:00Z');
const BACKUP_TYPES = [ 'autoplay', 'picture-by-picture', 'popout', 'frontpage' ];

// scenario: {
//   isAd(type, sessionOpenedAt, segmentStartMs) -> boolean
//   isFmp4(type) -> boolean
//   latency?(type) -> ms each playlist request takes (default 0)
//   anonymousError?: backup media playlists of anonymous sessions fail with this loader error
//   sourceCodecs?: the site's variant list starts with a 1440p "Source" (chunked) variant in these codecs
//   canPlay?(type) -> whether the browser can play a 'video/mp4;codecs="…"' type (default: all)
//   adBreak?: { type, startMs, clipCount, clipMs }: that type's ad tags carry real times, one tag per
//     clip, and every segment has a time tag
//   backupTypes?: the backup player types in the order the player tries them (default BACKUP_TYPES)
//   savedVariant?: { name, bitrate }: the quality the viewer picked (default the source)
// }
const HEIGHTS = { site: [ 1080, 720, 360, 160 ], autoplay: [ 360, 160 ], 'picture-by-picture': [ 360, 160 ], popout: [ 1080, 720, 360, 160 ], frontpage: [ 1080, 720, 360, 160 ] };
async function createPlayer(scenario) {
	let now = 0;
	let timers = [];
	const tokens = [];
	const queue = [];
	const sessions = new Map();
	const anonymousSessions = new Set();
	const tokenRequests = [];
	const sentEvents = [];
	const initLoads = [];
	const shownMessages = [];
	// Like the real debug and wrapErrors: once a message is shown the player's work is finished, and wrapped
	// callbacks do nothing more.
	let isWorkFinished = false;
	let backupIndex = 0;
	const backupTypes = scenario.backupTypes || BACKUP_TYPES;
	const savedSettings = { variantName: 'chunked', variantBitrate: 1e9, bufferSize: 4 };
	if (scenario.savedVariant) Object.assign(savedSettings, { variantName: scenario.savedVariant.name, variantBitrate: scenario.savedVariant.bitrate });
	let isBackupUsingLogin = false;

	// Same contract as the real one: a single abort handler, and none may be set once cancelled.
	class cancelPromise {
		constructor() { this.isCancelled = false; this._handler = null; }
		cancel() { this.isCancelled = true; if (this._handler) { this._handler(); this._handler = null; } }
		replaceHandler(handler) {
			if (this.isCancelled) throw new Error('replaceHandler on a cancelled promise');
			this._handler = handler;
		}
	}
	const requests = [];
	cancelPromise.reason = new Error('PROMISE_CANCELED');

	function wait(promiseCancellation, ms) {
		if (promiseCancellation && promiseCancellation.isCancelled) {
			return Promise.reject(cancelPromise.reason);
		}
		if (ms === -Infinity) {
			return Promise.resolve().then(() => {
				if (promiseCancellation && promiseCancellation.isCancelled) {
					throw cancelPromise.reason;
				}
			});
		}
		return new Promise((resolve, reject) => {
			const timer = { due: now + Math.max(0, Math.round(ms)), resolve: () => {
				if (promiseCancellation) promiseCancellation.replaceHandler(null);
				resolve();
			} };
			timers.push(timer);
			if (promiseCancellation) {
				promiseCancellation.replaceHandler(() => {
					timers = timers.filter(other => other !== timer);
					reject(cancelPromise.reason);
				});
			}
		});
	}

	function masterPlaylist(type, session) {
		const codecs = 'avc1.4D401F,mp4a.40.2';
		const lines = [
			'#EXTM3U',
			'#EXT-X-TWITCH-INFO:SERVER-TIME="1796694944.00",BROADCAST-ID="42",C="aHR0cHM6Ly9leGFtcGxlLmNvbS8="'
		];
		if (type === 'site' && scenario.sourceCodecs) {
			lines.push('#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="chunked",NAME="1440p60 (source)",AUTOSELECT=YES,DEFAULT=YES',
				`#EXT-X-STREAM-INF:BANDWIDTH=12000000,RESOLUTION=2560x1440,CODECS="${scenario.sourceCodecs}",VIDEO="chunked",FRAME-RATE=60.000`,
				`https://usher.test/media/${type}/${session}/1440.m3u8`);
		}
		for (const height of HEIGHTS[type]) {
			lines.push(`#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="${height}p",NAME="${height}p",AUTOSELECT=YES,DEFAULT=YES`,
				`#EXT-X-STREAM-INF:BANDWIDTH=${height * 7000},RESOLUTION=${Math.round(height * 16 / 9)}x${height},CODECS="${codecs}",VIDEO="${height}p",FRAME-RATE=30.000`,
				`https://usher.test/media/${type}/${session}/${height}.m3u8`);
		}
		lines.push('#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="audio_only",NAME="audio_only",AUTOSELECT=NO,DEFAULT=NO',
			'#EXT-X-STREAM-INF:BANDWIDTH=160000,CODECS="mp4a.40.2",VIDEO="audio_only"',
			`https://usher.test/media/${type}/${session}/0.m3u8`);
		return lines.join('\n');
	}

	function mediaPlaylist(type, session, height) {
		const openedAt = sessions.get(`${type}/${session}`);
		const last = FIRST_SEQUENCE + Math.floor(now / SEGMENT_MS);
		const first = Math.max(FIRST_SEQUENCE, last - 5);
		const isFmp4 = scenario.isFmp4(type);
		const lines = [
			'#EXTM3U',
			`#EXT-X-VERSION:${isFmp4 ? 6 : 3}`,
			'#EXT-X-TARGETDURATION:5',
			`#EXT-X-MEDIA-SEQUENCE:${first}`,
			`#EXT-X-TWITCH-LIVE-SEQUENCE:${first}`
		];
		if (isFmp4) {
			lines.push(`#EXT-X-MAP:URI="https://cdn.test/init/${type}.mp4"`);
		}
		let wasAd = false;
		const adBreak = scenario.adBreak && scenario.adBreak.type === type ? scenario.adBreak : null;
		for (let sequence = first; sequence <= last; sequence++) {
			const segmentMs = (sequence - FIRST_SEQUENCE) * SEGMENT_MS;
			const isAd = scenario.isAd(type, openedAt, segmentMs);
			if (!isAd && wasAd) {
				lines.push('#EXT-X-DISCONTINUITY', `#EXT-X-TWITCH-LIVE-SEQUENCE:${sequence}`);
			}
			if (adBreak) {
				const clipNumber = (segmentMs - adBreak.startMs) / adBreak.clipMs;
				if (isAd && Number.isInteger(clipNumber)) {
					if (!wasAd) lines.push('#EXT-X-DISCONTINUITY');
					lines.push(`#EXT-X-DATERANGE:ID="ad-${clipNumber}",CLASS="twitch-stitched-ad",START-DATE="${new Date(CLOCK_START_MS + segmentMs).toISOString()}",DURATION=${adBreak.clipMs / 1e3},X-TV-TWITCH-AD-POD-FILLED-DURATION="${adBreak.clipCount * adBreak.clipMs / 1e3}",X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL",X-TV-TWITCH-AD-POD-LENGTH="${adBreak.clipCount}",X-TV-TWITCH-AD-POD-POSITION="${clipNumber}"`);
				}
				lines.push(`#EXT-X-PROGRAM-DATE-TIME:${new Date(CLOCK_START_MS + segmentMs).toISOString()}`);
			} else if (isAd && !wasAd) {
				lines.push('#EXT-X-DISCONTINUITY',
					'#EXT-X-DATERANGE:ID="ad",CLASS="twitch-stitched-ad",START-DATE="2026-12-08T00:00:00Z",DURATION=30,X-TV-TWITCH-AD-ROLL-TYPE="MIDROLL",X-TV-TWITCH-AD-POD-LENGTH="1",X-TV-TWITCH-AD-POD-POSITION="0"');
			}
			lines.push(`#EXTINF:2.000,${isAd ? 'Amazon|1' : 'live'}`, `https://cdn.test/${type}/${session}/${height}/${isAd ? 'ad' : 'live'}/${sequence}.${isFmp4 ? 'mp4' : 'ts'}`);
			wasAd = isAd;
		}
		return lines.join('\n');
	}

	const context = {
		URL, Map, Set, Promise, Math, JSON, Error, Number, String, Object, Array, atob,
		console,
		performance: { now: () => now },
		navigator: { userAgent: 'Chrome/120', userAgentData: { mobile: false } },
		getMessageText: () => '',
		chrome: { runtime: { getManifest: () => ({ version: '1' }) } },
		assert(condition) { if (!condition) throw new Error('assertion failed'); },
		thisNumber: value => typeof value === 'number',
		isNonEmptyString: value => typeof value === 'string' && value !== '',
		log: { logInfo() {}, logOk() {}, logError() {}, fixed: String, describe: String },
		wrapErrors: callback => (...args) => isWorkFinished ? void 0 : callback(...args),
		wait, cancelPromise,
		clampStringLength: text => text,
		convertExceptionToString: String,
		ResolveRelativeUrl: (relative, base) => new URL(relative, base).href,
		VARIANT_LIST_LOAD_TIMEOUT: 15e3,
		SEGMENT_LIST_LOAD_TIMEOUT: 6e3,
		processingAwaitingLoad: 1, processingLoaded: 3,
		streamStartState: 2, streamEndState: 3, stoppedState: 7, variantChangeState: 9,
		globalExactTimeMs: 0,
		loadFmp4Init: (address, isFreshCopyNeeded = false) => initLoads.push({ address, isFresh: isFreshCopyNeeded, at: now }),
		segmentItem: class {
			constructor(processingCount, dataValue, duration = 0, isGap = true) {
				Object.assign(this, { processingCount, dataValue, duration, isGap, fmp4: null });
			}
		},
		globalQueue: { add: segment => { segment.queuedAt = now; queue.push(segment); return segment; } },
		settings: { get: name => savedSettings[name], set: (name, value) => { savedSettings[name] = value; } },
		debug: { saveVariantList() {}, saveSegmentList() {}, finishAndShowMessage: (...message) => { shownMessages.push(message); isWorkFinished = true; throw void 0; } },
		MediaSource: { isTypeSupported: type => scenario.canPlay ? scenario.canPlay(type) : true },
		stats: { segmentsQueued() {}, segmentListParsed() {}, segmentsSkipped() {} },
		events: { sendEvent: (name, value) => sentEvents.push({ name, value, at: now }) },
		controls: { stopWatchingStream() {} },
		notification: { showButt() {} },
		i18n: { formatNumber: String },
		loader: {
			loadNextSegment() {},
			// Registers and clears its abort handler like the real loader does.
			loadText(promiseCancellation, url) {
				const master = /^https:\/\/usher\.test\/master\/([^/]+)\/(\d+)$/.exec(url);
				const media = /^https:\/\/usher\.test\/media\/([^/]+)\/(\d+)\/(\d+)\.m3u8$/.exec(url);
				const type = (master || media || [])[1];
				const latency = type && scenario.latency ? scenario.latency(type) : 0;
				if (promiseCancellation && promiseCancellation.isCancelled) {
					return Promise.reject(cancelPromise.reason);
				}
				requests.push(url);
				return new Promise((resolve, reject) => {
					let isDone = false;
					if (promiseCancellation) {
						promiseCancellation.replaceHandler(() => {
							isDone = true;
							reject(cancelPromise.reason);
						});
					}
					const finish = () => {
						if (isDone) return;
						isDone = true;
						if (promiseCancellation) promiseCancellation.replaceHandler(null);
						if (master) resolve(masterPlaylist(master[1], master[2]));
						else if (media && scenario.anonymousError && anonymousSessions.has(media[2])) reject(scenario.anonymousError);
						else if (media) resolve(mediaPlaylist(media[1], media[2], media[3]));
						else reject(`unknown URL ${url}`);
					};
					if (latency) {
						timers.push({ due: now + latency, resolve: finish });
					} else {
						Promise.resolve().then(finish);
					}
				});
			}
		},
		twitch: {
			isAdSegment: name => name !== '' && name !== 'live',
			getChannelUrl: shouldNotRedirect => `https://www.twitch.tv/somechannel${shouldNotRedirect ? '?twitch5=0' : ''}`,
			sendAdTrackingData() {},
			getAbsoluteOptionListUrl(promiseCancellation, isHttpsDisabled, isAdFree, backupType, isBatched) {
				const type = isAdFree ? backupType || backupTypes[backupIndex] : 'site';
				const session = tokens.length;
				const isAnonymous = isAdFree && !isBackupUsingLogin;
				if (isAnonymous) anonymousSessions.add(String(session));
				tokens.push(isAdFree && !isAnonymous ? `${type}+login` : type);
				sessions.set(`${type}/${session}`, now);
				const url = `https://usher.test/master/${type}/${session}`;
				if (isBatched) return url;
				tokenRequests.push(type);
				return Promise.resolve(url);
			},
			getBackupPlayerType: () => backupTypes[backupIndex],
			getBackupPlayerTypes: () => [ backupTypes[backupIndex], ...backupTypes.filter((type, index) => index !== backupIndex) ],
			getBackupOptionListUrls(promiseCancellation, types) {
				const urls = new Map();
				for (const type of types) {
					urls.set(type, context.twitch.getAbsoluteOptionListUrl(null, false, true, type, true));
				}
				tokenRequests.push(types.join(','));
				return Promise.resolve(urls);
			},
			setBackupPlayerType(type) { backupIndex = backupTypes.indexOf(type); },
			useLoginForBackup() { isBackupUsingLogin = true; },
			sortVariantList: optionList => optionList
		}
	};
	context.globalThis = context;
	vm.createContext(context);
	const variants = (await loadModule(context, 'src/player/variants.js')).createVariants();

	async function flush() {
		for (let index = 0; index < 30; index++) {
			await new Promise(resolve => setImmediate(resolve));
		}
	}
	async function advanceTo(targetMs) {
		await flush();
		for (;;) {
			timers.sort((a, b) => a.due - b.due);
			const timer = timers[0];
			if (!timer || timer.due > targetMs) break;
			timers.shift();
			now = timer.due;
			timer.resolve();
			await flush();
		}
		now = targetMs;
	}
	const media = () => queue.filter(segment => typeof segment.dataValue === 'string');
	const typeOf = segment => /cdn\.test\/([^/]+)\//.exec(segment.dataValue)[1];
	const heightOf = segment => Number(/cdn\.test\/[^/]+\/\d+\/(\d+)\//.exec(segment.dataValue)[1]);
	const mastersFetched = () => requests.filter(url => url.includes('/master/')).map(url => /\/master\/([^/]+)\//.exec(url)[1]);
	const adFreeReports = () => sentEvents.filter(event => event.name === 'list-ad-free-unavailable').map(({ value, at }) => [ value, at ]);
	const adRemainingReports = () => sentEvents.filter(event => event.name === 'list-ad-remaining').map(({ value, at }) => [ value, at ]);
	return { adRemainingReports, shownMessages, initLoads, adFreeReports, variants, advanceTo, tokens, tokenRequests, mastersFetched, media, typeOf, heightOf, backupType: () => backupTypes[backupIndex] };
}

test('a preroll on page load plays the next backup type when the preferred one has its own ad, at 360p', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		latency: type => ({ site: 100, autoplay: 100, 'picture-by-picture': 150, popout: 100, frontpage: 100 })[type],
		isAd(type, openedAt, at) {
			if (type === 'site') return at < 30e3;
			if (type === 'autoplay') return at < openedAt + 15e3;
			return false;
		}
	});
	player.variants.start();
	await player.advanceTo(10e3);
	assert.deepEqual(player.tokenRequests, [ 'site', BACKUP_TYPES.join(',') ], 'all backup tokens in one request');
	assert.deepEqual(player.mastersFetched(), [ 'site', 'autoplay', 'picture-by-picture' ], 'types tried one after another, only as needed');
	const queued = player.media();
	assert.ok(queued.length > 0, 'backup video is queued during the ad');
	assert.ok(queued.every(segment => player.typeOf(segment) === 'picture-by-picture'));
	assert.ok(queued.every(segment => player.heightOf(segment) === 360), 'backup capped at 360p');
	assert.ok(queued[0].queuedAt <= 600, `backup queued quickly (at ${queued[0].queuedAt}ms)`);
	assert.equal(queued[0].isGap, true);
	assert.ok(queued.every(segment => !segment.dataValue.includes('/ad/')));
	assert.equal(player.backupType(), 'picture-by-picture', 'the winner is tried first next time');
	player.variants.stop();
});

test('a normal load costs one token request and one playlist pair for the backup', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		latency: () => 100,
		isAd(type, openedAt, at) {
			return type === 'site' && at < 30e3;
		}
	});
	player.variants.start();
	await player.advanceTo(10e3);
	assert.deepEqual(player.tokenRequests, [ 'site', BACKUP_TYPES.join(',') ]);
	assert.deepEqual(player.mastersFetched(), [ 'site', 'autoplay' ]);
	const queued = player.media();
	assert.ok(queued.length > 0);
	assert.ok(queued[0].queuedAt <= 400, `backup queued quickly (at ${queued[0].queuedAt}ms)`);
	player.variants.stop();
});

test('a slow preferred type does not hold up the backup', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		latency: type => type === 'autoplay' ? 3000 : 100,
		isAd(type, openedAt, at) {
			return type === 'site' && at < 30e3;
		}
	});
	player.variants.start();
	await player.advanceTo(10e3);
	const queued = player.media();
	assert.ok(queued.length > 0);
	assert.equal(player.typeOf(queued[0]), 'picture-by-picture', 'the next type was tried while autoplay was slow');
	assert.ok(queued[0].queuedAt <= 1200, `backup queued at ${queued[0].queuedAt}ms`);
	player.variants.stop();
});

test('when every backup type has its own preroll, the preferred one is waited out', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		isAd(type, openedAt, at) {
			if (type === 'site') return at < 60e3;
			return at < openedAt + 15e3;
		}
	});
	player.variants.start();
	await player.advanceTo(40e3);
	assert.deepEqual(player.tokenRequests, [ 'site', BACKUP_TYPES.join(',') ], 'one search, no endless retries');
	const queued = player.media();
	assert.ok(queued.length > 0, 'backup video is queued once its preroll is over');
	assert.ok(queued.every(segment => player.typeOf(segment) === 'autoplay'));
	player.variants.stop();
});

test('an ad that ends while the backup search is still running does not break anything', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		latency: type => type === 'site' ? 100 : 900,
		isAd(type, openedAt, at) {
			if (type === 'site') return at < 2e3;
			return at < openedAt + 15e3;
		}
	});
	player.variants.start();
	await player.advanceTo(20e3);
	assert.ok(player.media().some(segment => player.typeOf(segment) === 'site'), 'main stream plays after the short ad');
	player.variants.stop();
});

test('the backup session is reused, so a mid-stream ad switches without a new preroll', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 120e3 && at < 150e3;
			return at < openedAt + 15e3;
		}
	});
	player.variants.start();
	await player.advanceTo(110e3);
	const tokenRequestsAtStart = player.tokenRequests.length;
	assert.deepEqual(player.tokenRequests, [ 'site', BACKUP_TYPES.join(',') ], 'backup session opened at stream start');
	assert.ok(player.media().every(segment => player.typeOf(segment) === 'site'), 'backup only polled in the background');
	await player.advanceTo(130e3);
	assert.equal(player.tokenRequests.length, tokenRequestsAtStart, 'no new backup token for the ad break');
	const backup = player.media().filter(segment => player.typeOf(segment) !== 'site');
	assert.ok(backup.length > 0, 'backup video is queued during the mid-stream ad');
	assert.ok(backup[0].queuedAt <= 124e3, `backup starts within a few seconds of the ad (at ${backup[0].queuedAt}ms)`);
	await player.advanceTo(170e3);
	assert.equal(player.typeOf(player.media().at(-1)), 'site', 'main stream resumes after the ad');
	player.variants.stop();
});

test('switching between an fMP4 main stream and a TS backup starts a new buffer each way', async () => {
	const player = await createPlayer({
		isFmp4: type => type === 'site',
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 60e3 && at < 90e3;
			return at < openedAt + 15e3;
		}
	});
	player.variants.start();
	await player.advanceTo(110e3);
	const queued = player.media();
	const firstMain = queued.find(segment => player.typeOf(segment) === 'site');
	assert.match(firstMain.fmp4.codecString, /^video\/mp4;codecs="avc1/);
	assert.equal(firstMain.fmp4.initAddress, 'https://cdn.test/init/site.mp4');
	const height = player.heightOf(firstMain);
	assert.equal(firstMain.fmp4.resolution, `${Math.round(height * 16 / 9)}x${height}`, 'the variant resolution goes to the stats');
	assert.equal(firstMain.fmp4.frameRate, 30);
	const backupIndex = queued.findIndex(segment => player.typeOf(segment) !== 'site');
	assert.ok(backupIndex > 0, 'backup segments were queued');
	assert.equal(queued[backupIndex].isGap, true, 'fMP4 to TS starts a new buffer');
	assert.equal(queued[backupIndex].fmp4, null, 'TS segment goes to the worker');
	const resumeIndex = queued.findIndex((segment, index) => index > backupIndex && player.typeOf(segment) === 'site');
	assert.ok(resumeIndex > backupIndex, 'main stream resumed');
	assert.equal(queued[resumeIndex].isGap, true, 'TS to fMP4 starts a new buffer');
	assert.ok(queued[resumeIndex].fmp4, 'resumed fMP4 segment carries its init and codecs');
	player.variants.stop();
});

test('a backup that refuses anonymous viewers (subscriber-only) falls back to the viewer login', async () => {
	const player = await createPlayer({
		anonymousError: 'Server returned code 403',
		isFmp4: () => false,
		isAd(type, openedAt, at) {
			return type === 'site' && at < 60e3;
		}
	});
	player.variants.start();
	await player.advanceTo(20e3);
	assert.ok(player.tokens.some(token => token.endsWith('+login')), 'a backup token uses the login');
	assert.ok(player.media().some(segment => player.typeOf(segment) !== 'site'), 'backup video is queued');
	player.variants.stop();
});

test('network errors on the anonymous backup do not switch it to the viewer login', async () => {
	const player = await createPlayer({
		anonymousError: 'Server returned code 0',
		isFmp4: () => false,
		isAd(type, openedAt, at) {
			return type === 'site' && at < 60e3;
		}
	});
	player.variants.start();
	await player.advanceTo(30e3);
	assert.ok(player.tokens.length > 1 + BACKUP_TYPES.length, 'the backup kept retrying');
	assert.ok(player.tokens.every(token => !token.endsWith('+login')), 'still anonymous');
	player.variants.stop();
});

test('when the backup gets its own ad during a break, another backup type takes over right away', async () => {
	const player = await createPlayer({
		isFmp4: type => type === 'site',
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 120e3 && at < 180e3;
			if (type === 'autoplay') return at >= 140e3 && at < 156e3;
			if (type === 'picture-by-picture') return at < openedAt + 15e3;
			return false;
		}
	});
	player.variants.start();
	await player.advanceTo(139e3);
	assert.equal(player.typeOf(player.media().at(-1)), 'autoplay', 'autoplay is the backup when its own ad starts');
	await player.advanceTo(200e3);
	const during = player.media().filter(segment => segment.queuedAt >= 140e3 && segment.queuedAt < 156e3);
	assert.ok(during.length > 0, 'backup video keeps coming during the backup\'s own ad');
	assert.ok(during[0].queuedAt <= 144e3, `the next backup starts within a few seconds (at ${during[0].queuedAt}ms)`);
	assert.ok(during.every(segment => player.typeOf(segment) === 'popout'), 'a type without an ad');
	assert.ok(player.media().every(segment => !segment.dataValue.includes('/ad/')), 'no ads shown');
	assert.equal(player.typeOf(player.media().at(-1)), 'site', 'main stream resumes after the ad');
	player.variants.stop();
});

test('when every backup type has an ad during a break, the session that was playing is kept', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 120e3 && at < 180e3;
			return at < openedAt + 15e3 || at >= 140e3 && at < 150e3;
		}
	});
	player.variants.start();
	await player.advanceTo(139e3);
	const tokenCount = player.tokens.length;
	await player.advanceTo(175e3);
	assert.equal(player.tokens.length, tokenCount + BACKUP_TYPES.length, 'searched once, not again and again');
	const after = player.media().filter(segment => segment.queuedAt >= 150e3 && segment.queuedAt < 175e3);
	assert.ok(after.length > 0, 'backup video resumes when its ad ends');
	assert.ok(after[0].queuedAt <= 154e3, `without waiting for a new session's preroll (at ${after[0].queuedAt}ms)`);
	assert.ok(after.every(segment => player.typeOf(segment) === 'autoplay'));
	assert.ok(player.media().every(segment => !segment.dataValue.includes('/ad/')), 'no ads shown');
	player.variants.stop();
});

test('the viewer is told when no backup type is free of ads, and when it is over', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 120e3 && at < 180e3;
			return at < openedAt + 15e3 || at >= 140e3 && at < 150e3;
		}
	});
	player.variants.start();
	await player.advanceTo(139e3);
	assert.deepEqual(player.adFreeReports(), [], 'not while the backup plays');
	await player.advanceTo(175e3);
	const reports = player.adFreeReports();
	assert.equal(reports.length, 2, JSON.stringify(reports));
	assert.equal(reports[0][0], true, 'no ad-free stream');
	assert.ok(reports[0][1] >= 140e3 && reports[0][1] <= 145e3, `soon after the search (at ${reports[0][1]}ms)`);
	assert.equal(reports[1][0], false, 'the backup shows video again');
	assert.ok(reports[1][1] >= 150e3 && reports[1][1] <= 154e3, `when its ad ends (at ${reports[1][1]}ms)`);
	player.variants.stop();
});

test('the viewer is not told anything when another backup type is free of ads', async () => {
	const player = await createPlayer({
		isFmp4: type => type === 'site',
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 120e3 && at < 180e3;
			if (type === 'autoplay') return at >= 140e3 && at < 156e3;
			if (type === 'picture-by-picture') return at < openedAt + 15e3;
			return false;
		}
	});
	player.variants.start();
	await player.advanceTo(200e3);
	assert.ok(player.adFreeReports().every(([ value ]) => value === false), JSON.stringify(player.adFreeReports()));
	player.variants.stop();
});

test('the viewer is told when the ad break ends without an ad-free stream', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 120e3 && at < 150e3;
			return at < openedAt + 15e3 || at >= 140e3 && at < 200e3;
		}
	});
	player.variants.start();
	await player.advanceTo(170e3);
	const reports = player.adFreeReports();
	assert.deepEqual(reports.map(([ value ]) => value), [ true, false ]);
	assert.ok(reports[1][1] >= 150e3 && reports[1][1] <= 154e3, `cleared when the main stream is back (at ${reports[1][1]}ms)`);
	player.variants.stop();
});

test('switching back to an fMP4 stream downloads a fresh initialization segment', async () => {
	const player = await createPlayer({
		isFmp4: type => type === 'site',
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 60e3 && at < 90e3;
			return at < openedAt + 15e3;
		}
	});
	player.variants.start();
	await player.advanceTo(110e3);
	const queued = player.media();
	const resumed = queued.find((segment, index) => index > 0 && segment.isGap && player.typeOf(segment) === 'site');
	assert.ok(resumed, 'the main stream resumed after the ad');
	const fresh = player.initLoads.filter(load => load.isFresh);
	assert.ok(fresh.some(load => load.address === resumed.fmp4.initAddress && load.at === resumed.queuedAt), 'a fresh copy when the main stream resumes');
	const gapCount = queued.filter(segment => segment.isGap && segment.fmp4).length;
	assert.equal(fresh.length, gapCount, 'only where a new buffer starts, not for every segment');
	player.variants.stop();
});

test('a Source quality the browser cannot play is skipped, and the best playable quality starts', async () => {
	const player = await createPlayer({
		isFmp4: () => true,
		isAd: () => false,
		sourceCodecs: 'hev1.1.6.L150.90,mp4a.40.2',
		canPlay: type => !type.includes('hev1')
	});
	player.variants.start();
	await player.advanceTo(10e3);
	assert.deepEqual(player.shownMessages, []);
	assert.ok(player.media().length > 0, 'segments are queued');
	assert.deepEqual([ ...new Set(player.media().map(player.heightOf)) ], [ 1080 ]);
});

test('when the browser can play no quality, the error page offers the stream on Twitch', async () => {
	const player = await createPlayer({ isFmp4: () => true, isAd: () => false, canPlay: () => false });
	player.variants.start();
	await player.advanceTo(10e3);
	assert.deepEqual(player.shownMessages, [ [ 'J0201', 'J0731', 'https://www.twitch.tv/somechannel?twitch5=0' ] ]);
	assert.deepEqual(player.media(), []);
});

test('during an ad break the player is told how many seconds of the main stream\'s ad are left', async () => {
	// 3 clips of 20 s from 120 s, so the break ends at 180 s. Every backup type has an ad too.
	const player = await createPlayer({
		isFmp4: () => false,
		adBreak: { type: 'site', startMs: 120e3, clipCount: 3, clipMs: 20e3 },
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 120e3 && at < 180e3;
			return at < openedAt + 15e3 || at >= 110e3 && at < 200e3;
		}
	});
	player.variants.start();
	await player.advanceTo(119e3);
	assert.deepEqual(player.adRemainingReports(), [], 'nothing before the break');
	await player.advanceTo(200e3);
	const reports = player.adRemainingReports();
	assert.ok(reports.length >= 20, `sent on each poll of the main stream (${reports.length})`);
	for (const [ seconds, at ] of reports) {
		// The newest segment is up to one segment ahead of the clock.
		assert.ok(seconds <= (180e3 - at) / 1e3 && seconds >= (180e3 - at - SEGMENT_MS) / 1e3, `${seconds}s left at ${at}ms`);
	}
	assert.ok(reports.some(([ , at ]) => at >= 150e3), 'still known once the first clip\'s tag has left the list');
	assert.ok(reports.every(([ , at ]) => at < 182e3), 'not sent after the break');
	player.variants.stop();
});

test('an ad break without times sends no countdown', async () => {
	const player = await createPlayer({
		isFmp4: () => false,
		isAd(type, openedAt, at) {
			if (type === 'site') return at >= 120e3 && at < 150e3;
			return at < openedAt + 15e3 || at >= 110e3 && at < 200e3;
		}
	});
	player.variants.start();
	await player.advanceTo(170e3);
	assert.ok(player.adRemainingReports().every(([ seconds ]) => Number.isNaN(seconds)), JSON.stringify(player.adRemainingReports()));
	player.variants.stop();
});

// The order the player really uses: the full-quality types first (see backupTypes.js).
const REAL_ORDER = [ 'popout', 'frontpage', 'autoplay', 'picture-by-picture' ];
const midroll = at => at >= 10e3 && at < 40e3;

test('during an ad the backup plays at the viewer\'s quality, not 360p', async () => {
	const player = await createPlayer({ backupTypes: REAL_ORDER, isFmp4: () => false, isAd: (type, openedAt, at) => type === 'site' && midroll(at) });
	player.variants.start();
	await player.advanceTo(30e3);
	const backup = player.media().filter(segment => player.typeOf(segment) !== 'site');
	assert.ok(backup.length > 0, 'backup video is queued during the ad');
	assert.ok(backup.every(segment => player.typeOf(segment) === 'popout'));
	assert.ok(backup.every(segment => player.heightOf(segment) === 1080), 'the source quality, like the main stream');
	player.variants.stop();
});

test('when the full-quality types have an ad too, the backup falls back to 360p', async () => {
	const player = await createPlayer({ backupTypes: REAL_ORDER, isFmp4: () => false, isAd: (type, openedAt, at) => [ 'site', 'popout', 'frontpage' ].includes(type) && midroll(at) });
	player.variants.start();
	await player.advanceTo(30e3);
	const backup = player.media().filter(segment => player.typeOf(segment) !== 'site');
	assert.ok(backup.length > 0, 'backup video is queued during the ad');
	assert.ok(backup.every(segment => player.typeOf(segment) === 'autoplay' && player.heightOf(segment) === 360), backup.map(segment => segment.dataValue).join());
	player.variants.stop();
});

test('the backup uses the quality the viewer picked', async () => {
	const player = await createPlayer({ backupTypes: REAL_ORDER, savedVariant: { name: '720p', bitrate: 5040000 }, isFmp4: () => false, isAd: (type, openedAt, at) => type === 'site' && midroll(at) });
	player.variants.start();
	await player.advanceTo(30e3);
	const queued = player.media();
	assert.ok(queued.some(segment => player.typeOf(segment) === 'site' && player.heightOf(segment) === 720), 'the main stream at 720p');
	const backup = queued.filter(segment => player.typeOf(segment) !== 'site');
	assert.ok(backup.length > 0 && backup.every(segment => player.heightOf(segment) === 720), 'and the backup too');
	player.variants.stop();
});

test('changing quality during an ad switches the backup to it, with a gap', async () => {
	const player = await createPlayer({ backupTypes: REAL_ORDER, isFmp4: () => false, isAd: (type, openedAt, at) => type === 'site' && at >= 10e3 && at < 60e3 });
	player.variants.start();
	await player.advanceTo(25e3);
	assert.ok(player.media().some(segment => player.typeOf(segment) === 'popout' && player.heightOf(segment) === 1080), 'the backup plays at 1080p first');
	const before = player.media().length;
	// The main stream's qualities: 1080p, 720p, 360p, 160p, audio only.
	player.variants.setStreamVariant(1);
	await player.advanceTo(45e3);
	const after = player.media().slice(before).filter(segment => player.typeOf(segment) === 'popout');
	assert.ok(after.length > 0, 'the backup keeps playing');
	assert.ok(after.every(segment => player.heightOf(segment) === 720), after.map(segment => segment.dataValue).join());
	assert.equal(after[0].isGap, true, 'the new quality starts a new buffer');
	player.variants.stop();
});
