import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { AUDIO_DEVICE_PERMISSION, BACKGROUND_ENTRY_JS, CONTENT_ENTRY_JS, CONTENT_RUNTIME_JS, GQLTOKEN_ENTRY_JS, INTERFACE_LANGUAGE_KEYS, INTERFACE_LANGUAGE_SETTING, LEGACY_MESSAGE_PROTOCOL, LEGACY_WORKER_LOG_PROTOCOL, LOCALES, MESSAGE_PROTOCOL, PLAYER_ENTRY_JS, PLAYER_RUNTIME_JS, SHARED_RUNTIME_JS, TEST_EVENT, WORKER_DATA_FIELDS, WORKER_LOG_PROTOCOL, WORKER_SEGMENT_FIELDS } from './contracts.mjs';
import { loadCommon, read } from './harness.mjs';
import { compactHtml, cssText } from './kit/markup.mjs';

const html = compactHtml('player.html') + '\n' + compactHtml('report.html');
const player = read(PLAYER_ENTRY_JS);
const workerAdapter = read('src/player/workerAdapter.js');
const stringLiterals = source => [...source.matchAll(/'([^'\r\n]*)'|"([^"\r\n]*)"|`([^`]*)`/g)].map(match => match[1] ?? match[2] ?? match[3]);
const content = read(CONTENT_ENTRY_JS);
const contentSources = [ content, ...CONTENT_RUNTIME_JS.filter(path => path.startsWith('src/content/')).map(read) ];
const contentCode = contentSources.join('\n');
const background = read(BACKGROUND_ENTRY_JS);
const css = cssText('player.css');
const manifest = JSON.parse(read('manifest.json'));
const sharedSources = SHARED_RUNTIME_JS.map(read);
const playerModuleSources = PLAYER_RUNTIME_JS.filter(path => path.startsWith('src/player/')).map(read);
const playerSources = [ player, ...playerModuleSources ];
const playerCode = playerSources.join('\n');

function htmlIds(source) {
	return new Set([...source.matchAll(/\bid=(?:"([^"]+)"|'([^"]+)'|([^\s>]+))/g)].map(match => match[1] || match[2] || match[3]));
}

test('shared scripts load before their consumers', () => {
	const playerScripts = [...compactHtml('player.html').matchAll(/<script src=([^\s>]+)/g)].map(match => match[1]);
	assert.deepEqual(playerScripts, [...PLAYER_RUNTIME_JS, PLAYER_ENTRY_JS]);

	const contentEntry = manifest.content_scripts.find(entry => entry.js.includes(CONTENT_ENTRY_JS));
	assert.ok(contentEntry, 'content script entry not found');
	assert.deepEqual(contentEntry.js, [...CONTENT_RUNTIME_JS, CONTENT_ENTRY_JS]);
});

function runGqlTokenScript({ cookie = '', search = '', buildId = 'build-id', sessionId = 'session-id', frameName = '' } = {}) {
	const calls = [];
	const timers = [];
	const cookieStore = new Map();
	for (const part of cookie.split(';')) {
		const separator = part.indexOf('=');
		if (separator !== -1) {
			cookieStore.set(part.slice(0, separator).trim(), part.slice(separator + 1));
		}
	}
	const metadata = { buildId, sessionId };
	const windowObject = {
		name: frameName,
		get __twilightBuildID() {
			return metadata.buildId;
		},
		location: { search },
		localStorage: {
			getItem(name) {
				return name === 'local_storage_app_session_id' && metadata.sessionId !== '' ? JSON.stringify(metadata.sessionId) : null;
			}
		},
		fetch(input, init) {
			calls.push({ input, init });
			return Promise.resolve({
				ok: true,
				status: 200,
				clone() {
					return {
						json: () => Promise.resolve({ token: 'site-token', expiration: Date.now() + 4 * 60 * 60 * 1e3 })
					};
				}
			});
		}
	};
	const documentObject = {
		get cookie() {
			return [...cookieStore].map(([name, value]) => `${name}=${value}`).join('; ');
		},
		set cookie(value) {
			const assignment = value.split(';')[0];
			const separator = assignment.indexOf('=');
			cookieStore.set(assignment.slice(0, separator).trim(), assignment.slice(separator + 1));
		}
	};
	const context = vm.createContext({
		window: windowObject,
		document: documentObject,
		URLSearchParams,
		URL,
		Date,
		JSON,
		Math,
		Number,
		Promise,
		console: { warn() {}, error() {}, log() {} },
		setTimeout(callback, delay) {
			timers.push({ callback, delay });
			return timers.length;
		},
		decodeURIComponent,
		encodeURIComponent,
		String
	});
	vm.runInContext(read(GQLTOKEN_ENTRY_JS), context);
	return { calls, cookieStore, windowObject, metadata, timers };
}

async function flushPromises() {
	await new Promise(resolve => setImmediate(resolve));
}

test('shared modules expose their APIs on TW5', () => {
	const { context } = loadCommon();
	const api = vm.runInContext(`({
		messages: TW5.messages,
		helpers: TW5.helpers,
		log: TW5.log,
		i18n: TW5.i18n,
		settings: TW5.settings
	})`, context);
	for (const [name, value] of Object.entries(api)) {
		assert.ok(value, `TW5.${name} is not exposed`);
	}
});

test('GQL token interceptor runs in the Twitch page world', () => {
	const entry = manifest.content_scripts.find(scriptEntry => scriptEntry.js.includes(GQLTOKEN_ENTRY_JS));
	assert.ok(entry, 'GQL token entry not found');
	assert.equal(entry.world, 'MAIN');
	assert.equal(entry.run_at, 'document_start');
	assert.equal(entry.all_frames, true);
	assert.ok(playerCode.includes('https://www.twitch.tv/popout/?tw5gqltoken=1'));
	assert.ok(playerCode.includes("frame.name = `tw5~${JSON.stringify({ authToken: _viewerToken, deviceId: _deviceId })}`"));
	assert.ok(read(GQLTOKEN_ENTRY_JS).includes('https://k.twitchcdn.net/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/p.js'));
	assert.ok(read(GQLTOKEN_ENTRY_JS).includes("document.addEventListener('kpsdk-ready'"));
	for (const expected of ["protocol: 'https'", "method: 'POST'", "domain: 'gql.twitch.tv'", "path: '/integrity'"]) {
		assert.ok(read(GQLTOKEN_ENTRY_JS).includes(expected), `${expected} missing from KPSDK endpoint`);
	}
});

test('GQL token frame requests and stores an integrity token', async () => {
	const authCookie = encodeURIComponent(JSON.stringify({ authToken: 'oauth-token' }));
	const { calls, cookieStore } = runGqlTokenScript({
		cookie: `twilight-user=${authCookie}; unique_id=device-id`,
		search: '?tw5gqltoken=1'
	});
	await flushPromises();
	assert.equal(calls.length, 1);
	assert.equal(calls[0].input, 'https://gql.twitch.tv/integrity');
	assert.equal(calls[0].init.method, 'POST');
	assert.equal(calls[0].init.headers.Authorization, 'OAuth oauth-token');
	assert.equal(calls[0].init.headers['X-Device-Id'], 'device-id');
	assert.equal(calls[0].init.headers['Client-Session-Id'], 'session-id');
	assert.equal(calls[0].init.headers['Client-Version'], 'build-id');
	const stored = JSON.parse(decodeURIComponent(cookieStore.get('tw5~gqltoken')));
	assert.equal(stored.token, 'site-token');
	assert.ok(stored.expiresAfterMs > Date.now());
});

test('GQL token frame uses credentials supplied by the player', async () => {
	const { calls } = runGqlTokenScript({
		search: '?tw5gqltoken=1',
		frameName: `tw5~${JSON.stringify({ authToken: 'frame-token', deviceId: 'frame-device' })}`
	});
	await flushPromises();
	assert.equal(calls.length, 1);
	assert.equal(calls[0].init.headers.Authorization, 'OAuth frame-token');
	assert.equal(calls[0].init.headers['X-Device-Id'], 'frame-device');
});

test('GQL token script captures Twitch-initiated integrity responses', async () => {
	const authCookie = encodeURIComponent(JSON.stringify({ authToken: 'oauth-token' }));
	const { windowObject, cookieStore } = runGqlTokenScript({ cookie: `twilight-user=${authCookie}` });
	await windowObject.fetch('https://gql.twitch.tv/integrity', {
		method: 'POST',
		headers: { Authorization: 'OAuth oauth-token' }
	});
	await flushPromises();
	assert.ok(cookieStore.has('tw5~gqltoken'));
});

test('GQL token frame waits for Twitch build and session metadata', async () => {
	const authCookie = encodeURIComponent(JSON.stringify({ authToken: 'oauth-token' }));
	const { calls, metadata, timers } = runGqlTokenScript({
		cookie: `twilight-user=${authCookie}; unique_id=device-id`,
		search: '?tw5gqltoken=1',
		buildId: '',
		sessionId: ''
	});
	assert.equal(calls.length, 0);
	assert.equal(timers.length, 1);
	metadata.buildId = 'late-build-id';
	metadata.sessionId = 'late-session-id';
	timers.shift().callback();
	await flushPromises();
	assert.equal(calls.length, 1);
	assert.equal(calls[0].init.headers['Client-Version'], 'late-build-id');
	assert.equal(calls[0].init.headers['Client-Session-Id'], 'late-session-id');
});

test('follow failures retry once with a fresh GQL token and refresh metadata', () => {
	const twitchCode = read('src/player/twitch.js');
	assert.ok(!twitchCode.includes('isFreshToken'));
	assert.ok(twitchCode.includes('if (!shouldSendGqlToken) {'));
	assert.equal((twitchCode.match(/getGqlToken\(\)\.then\(token =>/g) || []).length, 2);
	assert.equal((twitchCode.match(/updateViewerAndChannelMetadata\(\);/g) || []).length, 2);
	assert.ok(twitchCode.includes('console.error(`[Twitch] Failed to follow channel. ${reasonValue}`)'));
});

test('raid pause handoff is stored per tab and consumed once', () => {
	const { context } = loadCommon();
	const state = vm.runInContext('TW5.state', context);
	assert.deepEqual(Object.keys(state).sort(), [ 'setRaidPausePending', 'takeRaidPausePending' ]);
	assert.equal(state.takeRaidPausePending(), false);
	state.setRaidPausePending(false);
	assert.equal(state.takeRaidPausePending(), false);
	state.setRaidPausePending(true);
	assert.equal(state.takeRaidPausePending(), true);
	assert.equal(state.takeRaidPausePending(), false);
});

test('every literal element lookup targets an element declared in markup', () => {
	const ids = htmlIds(html);
	for (const match of contentCode.matchAll(/\bid=(?:"([^"]+)"|'([^"]+)'|([^\s>]+))/g)) {
		ids.add(match[1] || match[2] || match[3]);
	}
	const referenced = new Set();
	for (const source of [ ...playerSources, ...contentSources, ...sharedSources ]) {
		for (const match of source.matchAll(/\belement\(\s*(['"])([^'"]+)\1\s*\)/g)) {
			referenced.add(match[2]);
		}
		for (const match of source.matchAll(/getElementById\(\s*(['"])([^'"]+)\1\s*\)/g)) {
			referenced.add(match[2]);
		}
		for (const match of source.matchAll(/querySelector\(\s*(['"])#([^'"]+)\1\s*\)/g)) {
			referenced.add(match[2]);
		}
	}
	assert.ok(referenced.size > 0);
	for (const id of referenced) {
		assert.ok(ids.has(id), `no markup declares id ${id}`);
	}
});

test('raid test seam is present and stable', () => {
	assert.match(playerCode, new RegExp(`addEventListener\\('${TEST_EVENT}'`));
	assert.match(playerCode, /detail, 'channel'\)/);
});

test('log severity names resolve to exported log methods', () => {
	const logSource = read('src/shared/log.js');
	const exported = new Set([...logSource.matchAll(/^\t\t(log[A-Za-z]+),$/gm)].map(match => match[1]));
	assert.deepEqual([...exported].sort(), Object.values(WORKER_LOG_PROTOCOL).sort());
	assert.doesNotMatch(playerCode, /showState\(\s*'(?:Вот|Окак|Ой)'/);
	for (const match of playerCode.matchAll(/showState\(\s*'(log[A-Za-z]+)'/g)) {
		assert.ok(exported.has(match[1]), `unknown log severity ${match[1]}`);
	}
});

test('vendored scripts and workers resolve from their grouped folders', () => {
	const workerSource = read('worker/worker.js');
	assert.match(read(BACKGROUND_ENTRY_JS), /files: \[chatExtension === 'bttv' \? 'vendor\/betterttv\.js' : 'vendor\/avalon\.js'\]/);
	assert.match(read('src/shared/helpers.js'), /scriptElement\.src = 'vendor\/pointerevent\.js'/);
	assert.match(playerCode, /new Worker\('\/worker\/worker\.js'\)/);
	assert.match(playerCode, /new Worker\('\/worker\/recycler\.js'\)/);
	assert.match(workerSource, /fetch\('wasm\.wasm'\)/);
	assert.match(workerSource, /importScripts\('asmjs\.js'\)/);
});

test('worker log severities map legacy wire values to English log methods', () => {
	const worker = read('worker/worker.js');
	const pairs = [
		[ LEGACY_WORKER_LOG_PROTOCOL.info, WORKER_LOG_PROTOCOL.info ],
		[ LEGACY_WORKER_LOG_PROTOCOL.ok, WORKER_LOG_PROTOCOL.ok ],
		[ LEGACY_WORKER_LOG_PROTOCOL.error, WORKER_LOG_PROTOCOL.error ]
	];
	for (const [legacy, english] of pairs) {
		assert.match(worker, new RegExp(`Добавить\\('${legacy}',`));
		assert.match(workerAdapter, new RegExp(`\\[\\s*'${legacy}',\\s*'${english}'\\s*\\]`));
	}
	assert.match(playerCode, /getWorkerLogSeverityName\(importance\[yMarker\]\)/);
});

test('worker segment fields are translated at the player boundary', () => {
	const worker = read('worker/worker.js');
	for (const [playerName, workerName] of Object.entries(WORKER_SEGMENT_FIELDS)) {
		assert.ok(worker.includes(workerName), `worker/worker.js does not use ${workerName}`);
		assert.match(workerAdapter, new RegExp(`\\[\\s*'${playerName}',\\s*'${workerName}'\\s*\\]`));
	}
	for (const [workerName, playerName] of Object.entries(WORKER_DATA_FIELDS)) {
		assert.ok(worker.includes(workerName), `worker/worker.js does not emit ${workerName}`);
		assert.match(workerAdapter, new RegExp(`\\[\\s*'${workerName}',\\s*'${playerName}'\\s*\\]`));
	}
	assert.match(playerCode, /_worker\.postMessage\(toWorkerSegment\(segment\)/);
	assert.doesNotMatch(playerCode, /_worker\.postMessage\(segment\b/);
	assert.match(playerCode, /fromWorkerSegment\(dataModule\[1\]\)/);
	assert.match(playerCode, /fromWorkerData\(workerSegment\.dataValue\)/);
	assert.doesNotMatch(playerCode, /hasOwnProperty\('мбМедиасегмент'\)/);
	assert.match(playerCode, /TW5\.player\.workerAdapter/);
	assert.doesNotMatch(player, /const workerSegmentFields/);
});

test('worker adapter translates segment and result fields at runtime', () => {
	const { context } = loadCommon();
	vm.runInContext(workerAdapter, context, { filename: 'src/player/workerAdapter.js' });
	const api = vm.runInContext('TW5.player.workerAdapter', context);
	assert.ok(api, 'worker adapter is not exposed on TW5.player');
	const buffer = new ArrayBuffer(8);
	const outbound = api.toWorkerSegment({ dataValue: buffer, isGap: true, number: 7, duration: 2 });
	assert.equal(outbound.пДанные, buffer);
	assert.equal(outbound.лРазрыв, true);
	assert.equal(outbound.чНомер, 7);
	assert.equal(outbound.чДлительность, 2);
	const mediaSegmentData = new Uint8Array(4);
	const initSegment = new Uint8Array(2);
	const inbound = {
		пДанные: {
			чПреобразованЗа: 12,
			лЗабраковано: false,
			лПотериВидео: true,
			мбМедиасегмент: mediaSegmentData,
			мбСегментИнициализации: initSegment,
			сКодеки: 'video/mp4;codecs="avc1.4D401F"',
			чЧастотаКадров: 30,
			nProfileIndication: 100
		},
		лРазрыв: false,
		чНомер: 7,
		чДлительность: 2
	};
	const workerSegment = api.fromWorkerSegment(inbound);
	assert.equal(workerSegment.dataValue, inbound.пДанные);
	assert.equal(workerSegment.isGap, false);
	assert.equal(workerSegment.number, 7);
	assert.equal(workerSegment.duration, 2);
	const data = api.fromWorkerData(workerSegment.dataValue);
	assert.equal(data.conversionTime, 12);
	assert.equal(data.isRejected, false);
	assert.equal(data.hasVideoLoss, true);
	assert.equal(data.mediaSegmentData, mediaSegmentData);
	assert.equal(data.isInitSegment, initSegment);
	assert.equal(data.codecString, inbound.пДанные.сКодеки);
	assert.equal(data.frameRate, 30);
	assert.equal(data.nProfileIndication, 100);
	assert.equal(api.fromWorkerData(9), 9);
});

test('playback module exposes the player API through a factory', () => {
	const playback = read('src/player/playback.js');
	const { context } = loadCommon();
	vm.runInContext(playback, context, { filename: 'src/player/playback.js' });
	const api = vm.runInContext('TW5.player.playback.create()', context);
	assert.deepEqual(Object.keys(api).sort(), [
		'addNextSegment', 'applyVolume', 'getBufferFill', 'getDroppedFrameCount',
		'getStreamPlaybackPosition', 'reload', 'seekReplayBack', 'seekReplayForward',
		'setReplaySpeed', 'showState', 'start', 'stop', 'togglePause'
	].sort());
	assert.match(player, /const player = TW5\.player\.playback\.create\(\)/);
});

test('variants module exposes the stream list API through a factory', () => {
	const variants = read('src/player/variants.js');
	const { context } = loadCommon();
	vm.runInContext('var stoppedState = 7;', context);
	vm.runInContext(variants, context, { filename: 'src/player/variants.js' });
	const api = vm.runInContext('TW5.player.variants.create()', context);
	assert.deepEqual(Object.keys(api).sort(), [ 'setStreamVariant', 'start', 'stop' ]);
	assert.match(player, /const listModule = TW5\.player\.variants\.create\(\)/);
});

test('controls module exposes the player UI API through a factory', () => {
	const controls = read('src/player/controls.js');
	const { context } = loadCommon();
	vm.runInContext(controls, context, { filename: 'src/player/controls.js' });
	assert.equal(typeof vm.runInContext('TW5.player.controls.create', context), 'function');
	const apiBlock = controls.slice(controls.lastIndexOf('\t\treturn {'));
	const exported = [...apiBlock.matchAll(/^\t\t\t([A-Za-z][A-Za-z0-9]*),?$/gm)].map(match => match[1]);
	assert.deepEqual(exported.sort(), [
		'getReplaySpeed', 'getState', 'setState', 'start',
		'stopWatchingStream', 'updateTrackCount', 'updateVolume'
	].sort());
	assert.match(player, /const control = TW5\.player\.controls\.create\(\)/);
});

test('chat module exposes the chat panel API through a factory', () => {
	const chat = read('src/player/chat.js');
	const { context } = loadCommon();
	vm.runInContext(chat, context, { filename: 'src/player/chat.js' });
	const api = vm.runInContext('TW5.player.chat.create()', context);
	assert.deepEqual(Object.keys(api).sort(), [
		'applyPanelPosition', 'applyUrl', 'restore',
		'saveAndApplyClosedPanelState', 'togglePanelState', 'togglePanelPosition'
	].sort());
	assert.match(player, /const chat = TW5\.player\.chat\.create\(\)/);
});

test('split module exposes the split-view API through a factory', () => {
	const split = read('src/player/split.js');
	const { context } = loadCommon();
	vm.runInContext(split, context, { filename: 'src/player/split.js' });
	const api = vm.runInContext('TW5.player.split.create()', context);
	assert.deepEqual(Object.keys(api).sort(), [
		'handleRaid', 'isChild', 'isParent', 'openDialog', 'requestMute', 'start', 'startChild', 'startParent'
	].sort());
	assert.match(player, /const splitModule = TW5\.player\.split\.create\(\)/);
	assert.match(player, /TW5\.player\.splitState = splitModule/);
	assert.match(read('src/player/controls.js'), /function isCurrentlyMuted\(\)[\s\S]*?splitAudio\.isChild \? splitAudio\.isMuted : settings\.get\('isMuted'\)/);
	assert.match(read('src/player/controls.js'), /TW5\.player\.splitAudio\.isMuted = isMuted;[\s\S]*?splitState\.requestMute\(isMuted\)/);
	assert.doesNotMatch(css, /\.split-child[^{}]*#toggle-mute/);
	assert.match(player, /splitModule\.startChild\(\(\) => \{[\s\S]*?control\.updateVolume\(\);/);
	assert.match(player, /i18n\.prepare\(settings\.get\('interfaceLanguage'\)\)[\s\S]*?splitModule\.startChild/);
	assert.match(read('src/player/controls.js'), /function isTextEntryTarget\(target\)[\s\S]*?event\.keyCode !== 27 && isTextEntryTarget\(event\.target\)/);
	assert.match(compactHtml('player.html'), /<symbol id=svg-split[\s\S]*?<\/symbol>/);
	assert.match(compactHtml('player.html'), /<use xlink:href=#svg-split \/>/);
	assert.match(read('src/player/mediaQuery.js'), /playerHeightPx <= 0[\s\S]*?split-mode[\s\S]*?return;/);
	assert.match(background, /\$\{name\} injection skipped:/);
});

test('stats module exposes the statistics API through a factory', () => {
	const stats = read('src/player/stats.js');
	const { context } = loadCommon();
	vm.runInContext('var events = { addHandler() {} };', context);
	vm.runInContext(stats, context, { filename: 'src/player/stats.js' });
	const api = vm.runInContext('TW5.player.stats.create()', context);
	assert.deepEqual(Object.keys(api).sort(), [
		'clearHistory', 'closeWindow', 'convertedSegmentReceived', 'getFrameDurationSeconds',
		'getReportData', 'getTargetDuration', 'isWindowOpen', 'openWindow',
		'originalSegmentReceived', 'playerBufferExhausted', 'segmentListParsed',
		'segmentLoaded', 'segmentRejected', 'segmentsNotLoaded', 'segmentsQueued',
		'segmentsSkipped', 'someDataDownloaded', 'start', 'updateBufferFullness', 'updateValue'
	].sort());
	assert.match(player, /const stats = TW5\.player\.stats\.create\(\)/);
});

test('theme module exposes the appearance API through a factory', () => {
	const theme = read('src/player/theme.js');
	const { context } = loadCommon();
	vm.runInContext(theme, context, { filename: 'src/player/theme.js' });
	const api = vm.runInContext('TW5.player.theme.create()', context);
	assert.deepEqual(Object.keys(api), [ 'start' ]);
	assert.match(player, /const themeModule = TW5\.player\.theme\.create\(\)/);
});

test('news module exposes the help API through a factory', () => {
	const news = read('src/player/news.js');
	const { context } = loadCommon();
	vm.runInContext(news, context, { filename: 'src/player/news.js' });
	const api = vm.runInContext('TW5.player.news.create()', context);
	assert.deepEqual(Object.keys(api).sort(), [ 'openHelp', 'openNews', 'start' ]);
	assert.match(player, /const newsModule = TW5\.player\.news\.create\(\)/);
	assert.doesNotMatch(news, /^\s*const alwaysShow/m);
	assert.doesNotMatch(news, /versionName === alwaysShow/);
});

test('support modules expose their APIs through factories', () => {
	const modules = {
		debug: { variable: 'debug', exported: [
			'exceptionCaught', 'finishAndSendFeedback', 'finishAndSendReport',
			'finishAndShowMessage', 'saveConvertedSegment', 'saveSegmentList',
			'saveStreamToken', 'saveTransportStream', 'saveVariantList'
		] },
		events: { variable: 'events', exported: [ 'addHandler', 'removeHandler', 'sendEvent' ] },
		focus: { variable: 'magicianModule', exported: [ 'getState' ] },
		pulse: { variable: 'pulseModule', exported: [ 'getReportData' ] }
	};
	for (const [name, { variable, exported }] of Object.entries(modules)) {
		const source = read(`src/player/${name}.js`);
		const { context } = loadCommon();
		vm.runInContext(source, context, { filename: `src/player/${name}.js` });
		assert.equal(typeof vm.runInContext(`TW5.player.${name}.create`, context), 'function');
		const apiBlock = source.slice(source.lastIndexOf('\t\treturn {'));
		const actual = [...apiBlock.matchAll(/^\t\t\t([A-Za-z][A-Za-z0-9]*),?$/gm)].map(match => match[1]);
		assert.deepEqual(actual.sort(), exported.sort(), `${name} API mismatch`);
		assert.match(player, new RegExp(`const ${variable} = TW5\\.player\\.${name}\\.create\\(\\)`));
	}
	const trash = read('src/player/trash.js');
	const { context } = loadCommon();
	vm.runInContext(trash, context, { filename: 'src/player/trash.js' });
	assert.equal(typeof vm.runInContext('TW5.player.trash.create', context), 'function');
	assert.match(trash, /discard: placeholder/);
	assert.match(trash, /new dumpsterInMessageChannel\(\)/);
	assert.match(player, /const trashModule = TW5\.player\.trash\.create\(\)/);
});

test('UI modules expose their APIs through factories', () => {
	const modules = {
		windows: { variable: 'windowModule', exported: [ 'close', 'open', 'setupScrollIndicator', 'toggle' ] },
		menu: { variable: 'menu', exported: [ 'setItemAvailability' ] },
		fullscreen: { variable: 'fullscreenMode', exported: [ 'delegateToParent', 'disable', 'enable', 'getElement', 'isEnabled2', 'setRemoteState', 'toggle2' ] },
		pictureInPicture: { variable: 'pictureInPictureModule', exported: [ 'disableControl', 'startInternal', 'toggle' ] },
		dragger: { variable: 'draggerModule', exported: [ 'cancelDrag' ] },
		autoHide: { variable: 'autoHide', exported: [ 'hide', 'show', 'start' ] },
		mediaQuery: { variable: 'mediaQuery', exported: [ 'refreshFast', 'updateSlowly' ] },
		notification: { variable: 'notification', exported: [ 'show', 'showButt', 'showHappiness' ] },
		scale: { variable: 'scale', exported: [ 'getEnd', 'getStart', 'setStartAndEnd', 'setWatched' ] }
	};
	for (const [name, { variable, exported }] of Object.entries(modules)) {
		const source = read(`src/player/${name}.js`);
		const { context } = loadCommon();
		vm.runInContext(source, context, { filename: `src/player/${name}.js` });
		assert.equal(typeof vm.runInContext(`TW5.player.${name}.create`, context), 'function');
		const apiBlock = source.slice(source.lastIndexOf('\t\treturn {'));
		const actual = [...apiBlock.matchAll(/^\t\t\t([A-Za-z][A-Za-z0-9]*),?$/gm)].map(match => match[1]);
		assert.deepEqual(actual.sort(), exported.sort(), `${name} API mismatch`);
		assert.match(player, new RegExp(`const ${variable} = TW5\\.player\\.${name}\\.create\\(\\)`));
	}
});

test('media modules expose their APIs through factories', () => {
	const modules = {
		audioDevices: { variable: 'audioDeviceModule', exported: [ 'startInternal' ] },
		volumeBoost: { variable: 'volumeBoostModule', exported: [ 'apply', 'resume', 'selectDevice', 'startInternal' ] },
		converter: { variable: 'converterModule', exported: [ 'convertNextSegment', 'stop' ] },
		loader: { variable: 'loader', exported: [ 'load', 'loadJson', 'loadText', 'loadNextSegment' ] }
	};
	for (const [name, { variable, exported }] of Object.entries(modules)) {
		const source = read(`src/player/${name}.js`);
		const { context } = loadCommon();
		vm.runInContext(source, context, { filename: `src/player/${name}.js` });
		assert.equal(typeof vm.runInContext(`TW5.player.${name}.create`, context), 'function');
		const apiBlock = source.slice(source.lastIndexOf('\t\treturn {'));
		const actual = [...apiBlock.matchAll(/^\t\t\t([A-Za-z][A-Za-z0-9]*),?$/gm)].map(match => match[1]);
		assert.deepEqual(actual.sort(), exported.sort(), `${name} API mismatch`);
		assert.match(player, new RegExp(`const ${variable} = TW5\\.player\\.${name}\\.create\\(\\)`));
	}
});

test('Twitch module exposes the integration API through a factory', () => {
	const twitch = read('src/player/twitch.js');
	const { context } = loadCommon();
	vm.runInContext(twitch, context, { filename: 'src/player/twitch.js' });
	assert.equal(typeof vm.runInContext('TW5.player.twitch.create', context), 'function');
	const apiBlock = twitch.slice(twitch.lastIndexOf('\t\treturn {'));
	const exported = [...apiBlock.matchAll(/^\t\t\t([A-Za-z][A-Za-z0-9]*),?$/gm)].map(match => match[1]);
	assert.deepEqual(exported.sort(), [
		'changeViewerSubscriptionToChannel', 'checkUrlAvailability', 'closeChat',
		'createClip', 'finishStreamMetadataCollection', 'getAbsoluteOptionListUrl',
		'getAbsoluteSegmentListUrl', 'getBackupOptionListUrls', 'getBackupPlayerType', 'getBackupPlayerTypes', 'getChannelUrl', 'getRecordUrlForCurrentPosition',
		'isAdSegment', 'openChat', 'sendAdTrackingData', 'setBackupPlayerType', 'sortVariantList', 'useLoginForBackup',
		'startCollectingStreamMetadata', 'startInternal'
	].sort());
	assert.match(player, /const Twitch = TW5\.player\.twitch\.create\(\)/);
});

test('ad-time backup playlist races player types instead of stopping on ads (#20)', () => {
	const twitch = read('src/player/twitch.js');
	const variants = read('src/player/variants.js');
	const types = /const BACKUP_PLAYER_TYPES = \[([^\]]*)\]/.exec(twitch);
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
	assert.match(variants, /newSegment\.initAddress = initialization \? initialization\.address : '';/);
	assert.match(variants, /addedObj\.fmp4 = fmp4;/);
	assert.doesNotMatch(variants, /globalFmp4(Codecs|Initialization|HasVideo|HasAudio)\s*=/);
	assert.match(converter, /getFmp4Init\(fmp4\.initAddress\)/);
	assert.match(converter, /dataValue\.codecString = fmp4\.codecString;/);
	assert.match(player, /this\.fmp4 = null;/);
});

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
	assert.match(read(CONTENT_ENTRY_JS), /chatTheme\.start\(\);/);
	assert.match(twitch, /let _isSiteDarkTheme = false;/);
	assert.match(twitch, /case 'tw5~chat-theme':/);
	assert.match(twitch, /getChatUrl\(_channelCode, settings\.get\('isFullChat'\), _isSiteDarkTheme, settings\.get\('shouldDimChat'\)\)/);
	assert.match(read('src/shared/helpers.js'), /isDarkTheme \? '&darkpopout' : ''/);
	assert.match(chat, /events\.addHandler\('twitch-chat-theme-changed', applyUrl\)/);
});

test('content modules expose their APIs through factories', () => {
	const { context } = loadCommon();
	for (const path of CONTENT_RUNTIME_JS.filter(path => path.startsWith('src/content/'))) {
		vm.runInContext(read(path), context, { filename: path });
	}
	const namespaces = JSON.parse(vm.runInContext(`JSON.stringify({
		chatTheme: Object.keys(TW5.content.chatTheme).sort(),
		pageState: Object.keys(TW5.content.pageState).sort(),
		navigation: Object.keys(TW5.content.navigation).sort(),
		raid: Object.keys(TW5.content.raid).sort()
	})`, context));
	assert.deepEqual(namespaces, { chatTheme: [ 'create' ], navigation: [ 'create' ], pageState: [ 'create' ], raid: [ 'create' ] });
	const state = vm.runInContext('TW5.content.pageState.create()', context);
	assert.deepEqual(Object.keys(state).sort(), [
		'canRedirectThisUrl', 'disableAutoRedirectForThisPage', 'getNonRedirectableUrl',
		'parseAddress', 'setPageUrl'
	]);
	assert.deepEqual([ ...vm.runInContext('Object.keys(TW5.content.navigation.create(TW5.content.pageState.create()))', context) ], [ 'start' ]);
	assert.deepEqual([ ...vm.runInContext('Object.keys(TW5.content.raid.create(TW5.content.pageState.create()))', context) ], [ 'start' ]);
});

test('interface language selector is wired to the saved setting', () => {
	assert.match(html, new RegExp(`data-i18n=${INTERFACE_LANGUAGE_KEYS.label}`));
	assert.match(html, new RegExp(`data-i18n=\\^${INTERFACE_LANGUAGE_KEYS.tooltip}`));
	assert.match(html, new RegExp(`<option value=auto data-i18n=${INTERFACE_LANGUAGE_KEYS.browserDefault}>`));
	for (const languageCode of LOCALES) {
		assert.match(html, new RegExp(`<option value=${languageCode}>`), `missing option ${languageCode}`);
	}
	assert.match(playerCode, new RegExp(`i18n\\.prepare\\(settings\\.get\\('${INTERFACE_LANGUAGE_SETTING}'\\)\\)`));
	assert.match(playerCode, new RegExp(`settings\\.set\\('${INTERFACE_LANGUAGE_SETTING}', languageCode\\)`));
	assert.match(playerCode, /window\.location\.reload\(\)/);
});

test('audio device permission is declared as optional and requested at runtime', () => {
	assert.ok(manifest.optional_permissions?.includes(AUDIO_DEVICE_PERMISSION), `${AUDIO_DEVICE_PERMISSION} must be declared as optional`);
	assert.ok(!manifest.permissions?.includes(AUDIO_DEVICE_PERMISSION), `${AUDIO_DEVICE_PERMISSION} should not be a required permission`);
	assert.match(playerCode, new RegExp(`permissions: \\[ '${AUDIO_DEVICE_PERMISSION}' \\]`));
	assert.match(playerCode, /chrome\.contentSettings\.microphone\.set\(/);
});

test('runtime message values agree between senders and listeners', () => {
	assert.match(contentCode, new RegExp(`request: '${MESSAGE_PROTOCOL.insertThirdParty}'`));
	assert.match(background, new RegExp(`message\\.request === '${MESSAGE_PROTOCOL.insertThirdParty}' \\|\\| message\\.request === '${LEGACY_MESSAGE_PROTOCOL.insertThirdParty}'`));
	assert.match(contentCode, new RegExp(`requestText: '${MESSAGE_PROTOCOL.raid}'`));
	assert.match(contentCode, new RegExp(`requestText: '${MESSAGE_PROTOCOL.chatChannel}'`));
	assert.match(playerCode, new RegExp(`isRaidRequest = message\\.requestText === '${LEGACY_MESSAGE_PROTOCOL.raid}' \\|\\| message\\.requestText === '${MESSAGE_PROTOCOL.raid}'`));
	assert.match(playerCode, new RegExp(`isChatChannelRequest = message\\.requestText === '${MESSAGE_PROTOCOL.chatChannel}'`));
	assert.match(playerCode, new RegExp(`message\\.requestText === '${LEGACY_MESSAGE_PROTOCOL.alreadyOpen}' \\|\\| message\\.requestText === '${MESSAGE_PROTOCOL.alreadyOpen}'`));
	assert.ok(playerCode.split(MESSAGE_PROTOCOL.alreadyOpen).length >= 2, 'already-open request is sent and handled');
	assert.match(playerCode, /chrome\.runtime\.lastError[\s\S]*?response === true/);
	assert.doesNotMatch(contentCode, new RegExp(`requestText: '${LEGACY_MESSAGE_PROTOCOL.raid}'`));
	assert.doesNotMatch(playerCode, new RegExp(`requestText: '${LEGACY_MESSAGE_PROTOCOL.alreadyOpen}'`));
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
	assert.match(twitchSource, /TW5\.state\.setRaidPausePending\(isPlaybackPaused\(\)\);/);
	assert.match(player, /const shouldStartPaused = !isSplitChild && TW5\.state\.takeRaidPausePending\(\);/);
	assert.match(player, /if \(shouldStartPaused\) \{[\s\S]*?control\.stopWatchingStream\(\);/);
});

test('split raids are handled once by the parent and scoped to the selected tile', () => {
	const split = read('src/player/split.js');
	const twitchSource = read('src/player/twitch.js');
	assert.match(split, /function handleRaid\(channel\)/);
	assert.match(split, /const tile = _tiles\[_selectedIndex\]/);
	assert.match(twitchSource, /splitState\.isChild\(\)[\s\S]*?return;[\s\S]*?splitState\.handleRaid\(channelCode\)/);
	assert.match(twitchSource, /if \(isRaidRequest \|\| isChatChannelRequest\) \{\s*goToRaidChannel\(message\.channelCode\);/);
});

test('dynamic scroll indicator id matches player.html', () => {
	assert.match(playerCode, /scroll-indicator-\$\{scrollElement\.id\}/);
	assert.match(html, /\bid=scroll-indicator-news-body\b/);
});

test('theme color inputs map to settings and CSS custom properties', () => {
	const pairs = [
		[ 'background-color', 'backgroundColor' ],
		[ 'gradient-color', 'gradientColor' ],
		[ 'button-color', 'buttonColor' ],
		[ 'header-color', 'titleColor' ],
		[ 'selection-color', 'selectionColor' ]
	];
	const colorIds = [...html.matchAll(/<input[^>]*\bid=([^\s>]+)[^>]*\btype=color\b/g)].map(match => match[1]);
	assert.deepEqual(colorIds.sort(), pairs.map(([id]) => id).sort());
	const settingsSource = read('src/shared/settings.js');
	for (const [id, settingName] of pairs) {
		assert.match(html, new RegExp(`\\bid=${id}\\b`));
		assert.match(css, new RegExp(`--${id}\\b`));
		assert.match(settingsSource, new RegExp(`\\b${settingName}: setting\\.`));
		assert.match(playerCode, new RegExp(`\\[\\s*'${id}',\\s*'${settingName}'\\s*\\]`));
	}
	assert.doesNotMatch(html, /-color-setting\b/);
});

test('CSS class selectors refer to classes declared in markup or script', () => {
	const declared = new Set();
	for (const match of html.matchAll(/\bclass=(?:"([^"]+)"|'([^"]+)'|([^\s>]+))/g)) {
		for (const name of (match[1] || match[2] || match[3]).split(/\s+/)) declared.add(name);
	}
	for (const source of [html, ...playerSources, ...contentSources, ...sharedSources]) {
		for (const literal of stringLiterals(source)) {
			for (const name of literal.split(/\s+/)) declared.add(name);
		}
	}
	const selectors = new Set([...css.matchAll(/(?:^|[\s,>+~{([])\.([-\u0400-\u04FFa-zA-Z_][-\u0400-\u04FFa-zA-Z0-9_]*)/gm)].map(match => match[1]));
	assert.ok(selectors.size > 0);
	for (const selector of selectors) {
		assert.ok(declared.has(selector), `CSS selector .${selector} has no matching class`);
	}
});

test('split pages share setting changes and each part re-applies them', () => {
	const playerEntry = read('src/entries/player.js');
	assert.match(playerEntry, /if \(isSplitParent \|\| isSplitChild\) \{\s*settings\.startSync\(names => events\.sendEvent\('settings-synced', names\)\);/);
	assert.match(read('src/player/controls.js'), /events\.addHandler\('settings-synced', handleSettingsSynced\)/);
	assert.match(read('src/player/theme.js'), /events\.addHandler\('settings-synced', handleSettingsSynced\)/);
});

// Runs the player's own saveAndApplyVolume, taken from controls.js, against stubs.
function runSaveAndApplyVolume({ isChild, isMuted, args }) {
	const source = read('src/player/controls.js');
	const start = source.indexOf('function saveAndApplyVolume(');
	const end = source.indexOf('function updateVolume()', start);
	assert.ok(start > 0 && end > start);
	const calls = { set: {}, requests: [], applied: 0, updated: 0 };
	const TW5 = {
		player: {
			splitState: { isChild: () => isChild, requestMute: value => calls.requests.push(value) },
			splitAudio: { isChild, isMuted }
		}
	};
	const run = new Function('TW5', 'document', 'settings', 'player', 'updateVolume', 'autoHide', 'assert', 'limit', 'getMaxVolume', 'minVolume', 'args',
		`${source.slice(start, end)}; saveAndApplyVolume(...args);`);
	run(TW5, { body: { classList: { contains: () => false } } }, { set: (name, value) => { calls.set[name] = value; } },
		{ applyVolume: () => ++calls.applied }, () => ++calls.updated, { show() {} }, assert,
		(value, low, high) => Math.min(Math.max(value, low), high), () => 100, 0, args);
	return { calls, splitAudio: TW5.player.splitAudio };
}

test('a split stream unmutes itself and tells the split view when its volume is changed', () => {
	const { calls, splitAudio } = runSaveAndApplyVolume({ isChild: true, isMuted: true, args: [ false, 40 ] });
	assert.equal(splitAudio.isMuted, false, 'moving the slider unmutes, as in the single player');
	assert.deepEqual(calls.requests, [ false ], 'the speaker button follows');
	assert.equal(calls.set.volume2, 40);
	assert.equal('isMuted' in calls.set, false, 'other streams keep their own mute state');
	assert.equal(calls.updated, 1);
});

test('a split stream changing only its volume keeps its mute state', () => {
	const { calls, splitAudio } = runSaveAndApplyVolume({ isChild: true, isMuted: true, args: [ void 0, 40 ] });
	assert.equal(splitAudio.isMuted, true);
	assert.deepEqual(calls.requests, []);
	assert.equal(calls.set.volume2, 40);
});

test('the single player still saves its mute state', () => {
	const { calls } = runSaveAndApplyVolume({ isChild: false, isMuted: false, args: [ true ] });
	assert.equal(calls.set.isMuted, true);
	assert.deepEqual(calls.requests, []);
});

// Runs the player's own reloadAfterMediaError, taken from playback.js, against a fake storage.
function loadReloadAfterMediaError(logLines) {
	const source = read('src/player/playback.js');
	const start = source.indexOf('function reloadAfterMediaError(');
	assert.ok(start > 0, 'playback.js has reloadAfterMediaError');
	const end = source.indexOf('\n\t\t}', start) + 4;
	const constants = source.match(/const mediaError\w+ = [^;]+;/g).join('\n');
	return new Function('log', `${constants}\n${source.slice(start, end)}\nreturn reloadAfterMediaError;`)({ getReportData: () => logLines });
}

function createStorage() {
	const items = new Map();
	return { items, getItem: key => items.has(key) ? items.get(key) : null, setItem: (key, value) => items.set(key, String(value)) };
}

test('a media error reloads the page at most twice in five minutes, keeping the log', () => {
	const reloadAfterMediaError = loadReloadAfterMediaError([ 'first line', 'Media error 3' ]);
	const storage = createStorage();
	assert.equal(reloadAfterMediaError(storage, 1e6), true);
	assert.equal(storage.getItem('tw5MediaErrorLog'), 'first line\nMedia error 3', 'the log survives the reload');
	assert.equal(reloadAfterMediaError(storage, 1e6 + 60e3), true);
	assert.equal(reloadAfterMediaError(storage, 1e6 + 120e3), false, 'a stream that keeps failing shows the message');
	assert.equal(reloadAfterMediaError(storage, 1e6 + 5 * 60e3 + 1), true, 'older reloads no longer count');
});

test('a media error is shown when the reload cannot be remembered', () => {
	const reloadAfterMediaError = loadReloadAfterMediaError([]);
	assert.equal(reloadAfterMediaError({ getItem() { throw new Error('blocked'); }, setItem() {} }, 0), false);
	assert.equal(reloadAfterMediaError({ getItem: () => 'not json', setItem() {} }, 0), true, 'bad saved data is ignored');
});

test('a media error is logged with the browser\'s reason and reloads before the message', () => {
	const source = read('src/player/playback.js');
	const watchErrors = source.slice(source.indexOf('function watchErrors()'), source.indexOf('const watchMediaSourceEvents'));
	assert.match(watchErrors, /log\.logError\(`\[Player\] Media error \$\{mediaError\.code\} \$\{mediaError\.message/);
	assert.match(watchErrors, /reloadAfterMediaError\(sessionStorage, Date\.now\(\)\)[\s\S]*?finishWork\(false\);[\s\S]*?location\.reload\(\);[\s\S]*?finishAndShowMessage\('J0206'\)/);
});

test('the ad badge says when no ad-free stream was found', () => {
	const html = compactHtml('player.html');
	assert.match(html, /<div class=hide-ads><div class=hide-ads-text data-i18n=F0669><\/div><div class=hide-ads-unavailable data-i18n=F1631><\/div><\/div>/);
	const css = cssText('player.css');
	assert.match(css, /\.ad-free-unavailable \.hide-ads-text\{display:none\}/);
	assert.match(css, /body:not\(\.ad-free-unavailable\) \.hide-ads-unavailable\{display:none\}/);
	const controls = read('src/player/controls.js');
	assert.match(controls, /events\.addHandler\('list-ad-free-unavailable', isUnavailable => \{\s*document\.body\.classList\.toggle\('ad-free-unavailable', isUnavailable\);/);
	for (const locale of [ 'en', 'ru', 'de', 'fr', 'es' ]) {
		assert.ok(JSON.parse(read(`_locales/${locale}/messages.json`)).F1631, locale);
	}
});

// Runs the player's own loadFmp4Init, taken from src/entries/player.js, with a fake loader.
function createInitLoader() {
	const source = read('src/entries/player.js');
	const start = source.indexOf('function loadFmp4Init(');
	const end = source.indexOf('\nfunction clearFmp4Inits', start);
	assert.ok(start > 0 && end > start);
	const requests = [];
	const pending = [];
	class cancelPromise { cancel() { this.isCancelled = true; } }
	cancelPromise.reason = new Error('cancelled');
	const loader = { load: (cancellation, method, address) => new Promise(resolve => { requests.push(address); pending.push(resolve); }) };
	const buffers = new Map();
	const run = new Function('globalFmp4InitBuffers', 'globalFmp4InitLoads', 'FMP4_INIT_CACHE_SIZE', 'cancelPromise', 'loader', 'wrapErrors', 'log', 'converterModule', 'clampStringLength',
		`${source.slice(start, end)}\nreturn loadFmp4Init;`);
	const loadFmp4Init = run(buffers, new Map(), 4, cancelPromise, loader, callback => callback, { logOk() {}, logInfo() {} }, { convertNextSegment() {} }, text => text);
	return { loadFmp4Init, requests, buffers, finish: async bytes => { pending.shift()({ byteLength: bytes }); await new Promise(setImmediate); } };
}

test('a fresh initialization segment replaces the saved copy, an ordinary request reuses it', async () => {
	const init = createInitLoader();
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

test('the update banner says how to update from GitHub', () => {
	assert.match(compactHtml('player.html'), /<div id=extension-update class="extension-update window"><button type=button class=close-extension-update data-window-toggle=extension-update>X<\/button><p data-i18n=F1632><\/p><\/div>/);
	const english = JSON.parse(read('_locales/en/messages.json')).F1632.message;
	assert.match(english, /GitHub/);
	assert.match(english, /chrome:\/\/extensions/);
	assert.match(english, /<a href="https:\/\/github\.com\/SummaDiaboli\/alternate-player-twitch\/commits\/main" target=_blank rel=noopener>/);
	for (const locale of [ 'en', 'ru', 'de', 'fr', 'es' ]) {
		assert.match(JSON.parse(read(`_locales/${locale}/messages.json`)).F1632.message, /commits\/main/, locale);
	}
});

test('this version has a what\'s new entry in every language', () => {
	assert.equal(JSON.parse(read('manifest.json')).version, '2026.12.9');
	assert.match(read('src/player/news.js'), /const _newsModule = \[ \[ '2026\.12\.9', 'J1010', 'F1633' \], /);
	for (const locale of [ 'en', 'ru', 'de', 'fr', 'es' ]) {
		assert.match(JSON.parse(read(`_locales/${locale}/messages.json`)).F1633.message, /^<ul><li>/, locale);
	}
});
