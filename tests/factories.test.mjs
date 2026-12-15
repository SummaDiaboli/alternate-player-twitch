// Each module's factory, the API it returns, and how the entry wires them together.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { loadCommon, read } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';
import { compactHtml } from './kit/markup.mjs';
import { player, background, css, playerCode } from './kit/sources.mjs';

test('shared modules export their APIs', async () => {
	const api = await loadCommon();
	for (const name of [ 'getMessageText', 'setI18n', 'log', 'i18n', 'settings', 'assert', 'wrapErrors', 'setErrorReporter', 'setWorkFinished' ]) {
		assert.ok(api[name], `${name} is not exported`);
	}
});

// Each player module's factory, the name the entry gives its instance, and the API it returns.
// `create: true` means the test builds an instance; the others have side effects at creation, so their
// returned names are read from the source.
const playerModules = {
	playback: { name: 'playback', create: true, api: [
		'addNextSegment', 'applyVolume', 'getBufferFill', 'getDroppedFrameCount',
		'getStreamPlaybackPosition', 'reload', 'seekReplayBack', 'seekReplayForward',
		'setReplaySpeed', 'showState', 'start', 'stop', 'togglePause'
	] },
	variants: { name: 'variants', create: true, api: [ 'setStreamVariant', 'start', 'stop' ] },
	controls: { name: 'controls', api: [
		'getReplaySpeed', 'getState', 'setState', 'start',
		'stopWatchingStream', 'updateTrackCount', 'updateVolume'
	] },
	chat: { name: 'chat', create: true, api: [
		'applyPanelPosition', 'applyUrl', 'restore',
		'saveAndApplyClosedPanelState', 'togglePanelState', 'togglePanelPosition'
	] },
	split: { name: 'split', create: true, alsoExports: [ 'splitAudio' ], api: [
		'addChannel', 'handleRaid', 'isChild', 'isParent', 'openDialog', 'requestMute', 'start', 'startChild', 'startParent'
	] },
	stats: { name: 'stats', create: true, globals: 'var events = { addHandler() {} };', api: [
		'clearHistory', 'closeWindow', 'convertedSegmentReceived', 'getFrameDurationSeconds',
		'getReportData', 'getTargetDuration', 'isWindowOpen', 'openWindow',
		'originalSegmentReceived', 'playerBufferExhausted', 'segmentListParsed',
		'segmentLoaded', 'segmentRejected', 'segmentsNotLoaded', 'segmentsQueued',
		'segmentsSkipped', 'someDataDownloaded', 'start', 'updateBufferFullness', 'updateValue',
		'fmp4FormatReceived'
	] },
	theme: { name: 'theme', create: true, api: [ 'start' ] },
	news: { name: 'news', create: true, api: [ 'openHelp', 'openNews', 'start' ] },
	debug: { name: 'debug', api: [
		'exceptionCaught', 'finishAndSendFeedback', 'finishAndSendReport',
		'finishAndShowMessage', 'saveSegmentList', 'saveStreamToken', 'saveVariantList'
	] },
	events: { name: 'events', api: [ 'addHandler', 'removeHandler', 'sendEvent' ] },
	focus: { name: 'focus', api: [ 'getState' ] },
	pulse: { name: 'pulse', api: [ 'getReportData' ] },
	trash: { name: 'trash', create: true, api: [ 'burn', 'discard' ] },
	windows: { name: 'windows', api: [ 'close', 'open', 'setupScrollIndicator', 'toggle' ] },
	menu: { name: 'menu', api: [ 'setItemAvailability' ] },
	fullscreen: { name: 'fullscreen', api: [ 'delegateToParent', 'disable', 'enable', 'getElement', 'isFullscreen', 'setRemoteState', 'toggle' ] },
	pictureInPicture: { name: 'pictureInPicture', api: [ 'disableControl', 'startInternal', 'toggle' ] },
	dragger: { name: 'dragger', api: [ 'cancelDrag' ] },
	autoHide: { name: 'autoHide', api: [ 'hide', 'show', 'start' ] },
	mediaQuery: { name: 'mediaQuery', api: [ 'refreshFast', 'updateSlowly' ] },
	notification: { name: 'notification', api: [ 'show', 'showButt', 'showHappiness' ] },
	scale: { name: 'scale', api: [ 'getEnd', 'getStart', 'setStartAndEnd', 'setWatched' ] },
	audioDevices: { name: 'audioDevices', api: [ 'startInternal' ] },
	volumeBoost: { name: 'volumeBoost', api: [ 'apply', 'resume', 'selectDevice', 'startInternal' ] },
	converter: { name: 'converter', api: [ 'convertNextSegment', 'stop' ] },
	loader: { name: 'loader', api: [ 'load', 'loadJson', 'loadText', 'loadNextSegment' ] },
	twitch: { name: 'twitch', api: [
		'changeViewerSubscriptionToChannel', 'checkUrlAvailability', 'closeChat',
		'createClip', 'finishStreamMetadataCollection', 'getAbsoluteOptionListUrl',
		'getBackupOptionListUrls', 'getBackupPlayerType', 'getBackupPlayerTypes', 'getChannelUrl', 'getDropsProgress', 'getFollowedLive', 'getRecordUrlForCurrentPosition',
		'isAdSegment', 'openChat', 'sendAdTrackingData', 'setBackupPlayerType', 'sortVariantList', 'useLoginForBackup',
		'startCollectingStreamMetadata', 'startInternal'
	] }
};

test('each module instance is named after its file', () => {
	for (const [ file, { name } ] of Object.entries(playerModules)) {
		assert.equal(name, file);
	}
});

for (const [ file, { name, create, globals, alsoExports = [], api } ] of Object.entries(playerModules)) {
	test(`the ${file} module exports a factory that the entry provides as ${name}`, async () => {
		const factory = `create${file[0].toUpperCase()}${file.slice(1)}`;
		const { context } = await loadCommon();
		if (globals) {
			vm.runInContext(globals, context);
		}
		const exports = await loadModule(context, `src/player/${file}.js`);
		assert.deepEqual(Object.keys(exports).sort(), [ factory, ...alsoExports ].sort());
		let actual;
		if (create) {
			const instance = exports[factory]();
			// An instance of a class shows its methods on the prototype.
			const prototype = Object.getPrototypeOf(instance);
			actual = Object.getPrototypeOf(prototype) === null
				? Object.keys(instance)
				: Object.getOwnPropertyNames(prototype).filter(key => key !== 'constructor');
		} else {
			const source = read(`src/player/${file}.js`);
			const apiBlock = source.slice(source.lastIndexOf('\n\treturn {'));
			actual = [...apiBlock.matchAll(/^\t\t([A-Za-z][A-Za-z0-9]*)(?::[^,\n]*)?,?$/gm)].map(match => match[1]);
		}
		assert.deepEqual(actual.sort(), [...api].sort());
		assert.match(player, new RegExp(`^import \\{ ${factory} \\} from '\\.\\./player/${file}\\.js';$`, 'm'));
		assert.match(player, new RegExp(`^provide\\(\\{ ${name}: ${factory}\\(\\) \\}\\);$`, 'm'));
	});
}

test('the entry creates every module once, debug first so errors during startup are reported', () => {
	const order = [...player.matchAll(/^provide\(\{ (\w+): create\w+\(\) \}\);$/gm)].map(match => match[1]);
	assert.equal(order[0], 'debug');
	assert.deepEqual([...order].sort(), Object.values(playerModules).map(entry => entry.name).sort());
});

test('split view state is shared through the split module', () => {
	assert.doesNotMatch(playerCode, /TW5\.player/, 'modules share state through imports, not TW5.player');
	assert.match(read('src/player/split/audio.js'), /^export const splitAudio = \{/m);
	assert.match(read('src/player/split.js'), /^export \{ splitAudio \} from '\.\/split\/audio\.js';$/m);
	assert.match(read('src/player/controls.js'), /function isCurrentlyMuted\(\)[\s\S]*?splitAudio\.isChild \? splitAudio\.isMuted : settings\.get\('isMuted'\)/);
	assert.match(read('src/player/controls.js'), /splitAudio\.isMuted = isMuted;[\s\S]*?split\.requestMute\(isMuted\)/);
	assert.doesNotMatch(css, /\.split-child[^{}]*#toggle-mute/);
	assert.match(player, /split\.startChild\(\(\) => \{[\s\S]*?controls\.updateVolume\(\);/);
	assert.match(player, /i18n\.prepare\(settings\.get\('interfaceLanguage'\)\)[\s\S]*?split\.startChild/);
	assert.match(read('src/player/controls/keyboard.js'), /function isTextEntryTarget\(target\)[\s\S]*?event\.keyCode !== 27 && isTextEntryTarget\(event\.target\)/);
	assert.match(compactHtml('player.html'), /<symbol id=svg-split[\s\S]*?<\/symbol>/);
	assert.match(compactHtml('player.html'), /<use xlink:href=#svg-split \/>/);
	assert.match(read('src/player/mediaQuery.js'), /playerHeightPx <= 0[\s\S]*?split-mode[\s\S]*?return;/);
	assert.match(background, /\$\{name\} injection skipped:/);
	assert.doesNotMatch(read('src/player/news.js'), /^\s*const alwaysShow/m);
	assert.doesNotMatch(read('src/player/news.js'), /versionName === alwaysShow/);
	assert.match(read('src/player/trash.js'), /discard: placeholder/);
	assert.match(read('src/player/trash.js'), /new dumpsterInMessageChannel\(\)/);
});

test('content modules expose their APIs through factories', async () => {
	const { context } = await loadCommon();
	const modules = {};
	for (const name of [ 'chatTheme', 'pageState', 'navigation', 'raid' ]) {
		const exports = await loadModule(context, `src/content/${name}.js`);
		const factory = `create${name[0].toUpperCase()}${name.slice(1)}`;
		assert.deepEqual(Object.keys(exports), [ factory ]);
		modules[name] = exports[factory];
	}
	const state = modules.pageState();
	assert.deepEqual(Object.keys(state).sort(), [
		'canRedirectThisUrl', 'disableAutoRedirectForThisPage', 'getNonRedirectableUrl',
		'parseAddress', 'setPageUrl'
	]);
	assert.deepEqual(Object.keys(modules.navigation(modules.pageState())), [ 'start' ]);
	assert.deepEqual(Object.keys(modules.raid(modules.pageState())), [ 'start' ]);
});
