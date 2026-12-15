import { assert, element, getPlayerUrl, leftButton, maxVolume, middleButton, minVolume, wrapErrors } from '../shared/helpers.js';
import { i18n } from '../shared/i18n.js';
import { log } from '../shared/log.js';
import { getMessageText } from '../shared/messages.js';
import { settings } from '../shared/settings.js';
import { twitch, autoHide, chat, controls, converter, debug, events, fullscreen, variants, menu, news, notification, pictureInPicture, playback, split, stats, theme } from './app.js';
import { launchState, loadingState, playbackStartState, playbackState, processingTransformed, repeatState, stoppedState, streamEndState, streamStartState, subscriptionDoNotNotify, subscriptionNotSubscribed, subscriptionNotify } from './constants.js';
import { canScrollElementAtPoint, createElementEventHandler, isEventForLink, updateButton } from './dom.js';
import { showChannelMetadata, showStreamMetadata, showViewerMetadata } from './controls/metadataView.js';
import { createAdBreakCountdown } from './controls/adBreak.js';
import { createFollowingWindow } from './controls/following.js';
import { createKeyboardHandler } from './controls/keyboard.js';
import { setupLanguageSelect, updateSettingsWindow } from './controls/settingsWindow.js';
import { globalQueue, segmentItem } from './segmentQueue.js';
import { splitAudio } from './split.js';
import { getMaxVolume, getVolume, limit } from './utils.js';

export function createControls() {
	const unknownStreamTitle = '• • •';
	let _state;
	function startWheelVolumeChange() {
		document.removeEventListener('pointerdown', handleWheelPress);
		document.removeEventListener('wheel', handleWheelRotation);
		if (settings.get('shouldChangeVolumeWithWheel')) {
			document.addEventListener('pointerdown', handleWheelPress);
			if (settings.get('wheelVolumeStep') !== 0) {
				document.addEventListener('wheel', handleWheelRotation, {
					passive: false
				});
			}
		}
	}
	function isCurrentlyMuted() {
		return splitAudio.isChild ? splitAudio.isMuted : settings.get('isMuted');
	}
	const handleWheelPress = createElementEventHandler(event => {
		if (!(event.button !== middleButton || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || isEventForLink(event))) {
			event.preventDefault();
			saveAndApplyVolume(!isCurrentlyMuted());
		}
	});
	const handleWheelRotation = wrapErrors(event => {
		if (!(event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || canScrollElementAtPoint(event.clientX, event.clientY))) {
			event.preventDefault();
			log.logInfo(`[Controls] Wheel movement deltaY=${event.deltaY} deltaMode=${event.deltaMode}`);
			if (event.deltaY !== 0) {
				saveAndApplyVolume(void 0, limit(getVolume() - settings.get('wheelVolumeStep') * Math.sign(event.deltaY), minVolume, getMaxVolume()));
			}
		}
	});
	function applyImageScaling() {
		element('eye').classList.toggle('zoom', settings.get('shouldScaleImage'));
	}
	function applyUiAnimation() {
		document.body.classList.toggle('interface-animation', settings.get('isUiAnimationEnabled'));
	}
	function stopWatchingStream() {
		if (_state === stoppedState || _state === repeatState) {
			return false;
		}
		log.logOk('[Controls] Stopping stream viewing');
		variants.stop();
		converter.stop();
		globalQueue.clear();
		globalQueue.add(new segmentItem(processingTransformed, repeatState));
		playback.addNextSegment();
		return true;
	}
	function toggleStreamViewing() {
		if (!stopWatchingStream()) {
			log.logOk('[Controls] Starting stream viewing');
			globalQueue.clear();
			playback.reload(launchState);
			variants.start();
		}
	}
	function toggleStatsWindow() {
		if (stats.isWindowOpen()) {
			stats.closeWindow();
		} else {
			stats.openWindow();
		}
	}
	function toggleColorCheck(event) {
		if (document.body.classList.toggle('color-check')) {
			document.body.classList.toggle('background-color-check', !event.shiftKey);
			news.openHelp();
		} else {
			document.body.classList.remove('background-color-check');
		}
	}
	function copyTextToClipboard(textString) {
		assert(typeof textString === 'string');
		if (textString === '') {
			notification.showButt();
			return;
		}
		navigator.clipboard.writeText(textString).then(() => {
			log.logInfo('[Controls] Clipboard copy completed');
			notification.showHappiness();
		}, reasonValue => {
			log.logError(`[Controls] Error copying to clipboard: ${reasonValue}`);
			notification.showButt();
		}).catch(debug.exceptionCaught);
	}
	let isCopyingStreamUrl = false;
	function copyStreamUrlToClipboard() {
		if (isCopyingStreamUrl) {
			return;
		}
		isCopyingStreamUrl = true;
		log.logOk('[Controls] Getting stream URL for copying');
		twitch.getAbsoluteOptionListUrl(null, true, false).then(resultText => {
			log.logInfo('[Controls] Copying stream URL to clipboard');
			return navigator.clipboard.writeText(resultText).then(() => {
				isCopyingStreamUrl = false;
				log.logInfo('[Controls] Clipboard copy completed');
				controls.stopWatchingStream();
				notification.showHappiness();
			}, reasonValue => {
				throw `Error copying to clipboard: ${reasonValue}`;
			});
		}).catch(wrapErrors(reasonValue => {
			isCopyingStreamUrl = false;
			if (typeof reasonValue === 'string') {
				log.logError(`[Controls] Error copying stream URL to clipboard: ${reasonValue}`);
				notification.showButt();
			} else {
				throw reasonValue;
			}
		}));
	}
	const handleVolumeChange = wrapErrors(event => {
		saveAndApplyVolume(false, event.target.valueAsNumber);
	});
	function saveAndApplyVolume(isMuted, volume) {
		assert(isMuted !== void 0 || volume !== void 0);
		if (document.body.classList.contains('no-sound')) {
			return;
		}
		const isSplitChild = !!(split && split.isChild());
		if (isMuted !== void 0) {
			// A split stream keeps its own mute state and tells the split view, whose
			// speaker button shows it; the volume level is still shared.
			if (isSplitChild) {
				splitAudio.isMuted = isMuted;
				split.requestMute(isMuted);
			} else {
				settings.set('isMuted', isMuted);
			}
		}
		if (volume !== void 0) {
			settings.set('volume2', limit(Math.round(volume), minVolume, getMaxVolume()));
		}
		playback.applyVolume();
		updateVolume();
		autoHide.show();
	}
	function updateVolume() {
		const currentMaxVolume = getMaxVolume();
		const volume = getVolume();
		const volumeElement = element('volume');
		volumeElement.max = currentMaxVolume;
		volumeElement.value = volume;
		volumeElement.style.setProperty('--width', `${(volume - minVolume) / (currentMaxVolume - minVolume) * 100}%`);
		updateButton('toggle-mute', isCurrentlyMuted());
	}
	function updateTrackCount(hasVideo, hasAudio) {
		document.body.classList.toggle('no-video', !hasVideo);
		document.body.classList.toggle('no-sound', !hasAudio);
	}
	function changeViewerSubscriptionToChannel(subscriptionCount) {
		if (!document.getElementById('viewer-subscription').classList.contains('updating')) {
			twitch.changeViewerSubscriptionToChannel(subscriptionCount);
		}
	}
	const handleLeftClick = createElementEventHandler(event => {
		if (event.button !== leftButton) {
			return;
		}
		const clickedElement = event.target;
		let callSignElement = clickedElement;
		let callSign = callSignElement.id || callSignElement.name;
		if (!callSign && clickedElement.parentNode) {
			callSignElement = clickedElement.parentNode;
			callSign = callSignElement.id || callSignElement.name;
		}
		event.callSignElement = callSignElement;
		event.callSign = callSign;
		events.sendEvent('control-left-click', event);
		switch (callSign) {
		  case 'toggle-stream':
			toggleStreamViewing();
			break;

		  case 'toggle-pause':
			if (_state === repeatState) {
				playback.togglePause();
			}
			break;

		  case 'toggle-mute':
			saveAndApplyVolume(!isCurrentlyMuted());
			break;

		  case 'toggle-chat':
			chat.togglePanelState();
			break;

		  case 'create-clip':
			twitch.createClip();
			break;

		  case 'toggle-picture-in-picture':
			pictureInPicture.toggle();
			break;

		  case 'toggle-fullscreen':
			fullscreen.toggle();
			break;

		  case 'concurrent-loads':
			assert(clickedElement.checked);
			settings.set('concurrentLoadCount', Number.parseInt(clickedElement.value, 10));
			stats.clearHistory();
			break;

		  case 'follow-raids':
			settings.set('followRaids', clickedElement.checked);
			break;

		  case 'allow-volume-boost':
			settings.set('volumeBoostEnabled', clickedElement.checked);
			if (!clickedElement.checked && settings.get('volume2') > maxVolume) {
				settings.set('volume2', maxVolume);
			}
			playback.applyVolume();
			updateVolume();
			break;

		  case 'interface-animation':
			settings.set('isUiAnimationEnabled', clickedElement.checked);
			applyUiAnimation();
			break;

		  case 'scale-image':
			settings.set('shouldScaleImage', clickedElement.checked);
			applyImageScaling();
			break;

		  case 'auto-chat-position':
			settings.set('isChatAutoPosition', clickedElement.checked);
			updateSettingsWindow();
			chat.applyPanelPosition();
			break;

		  case 'chat-horizontal-position-setting':
			assert(clickedElement.checked);
			settings.set('chatHorizontalPosition', Number.parseInt(clickedElement.value, 10));
			chat.applyPanelPosition();
			break;

		  case 'chat-vertical-position-setting':
			assert(clickedElement.checked);
			settings.set('chatVerticalPosition', Number.parseInt(clickedElement.value, 10));
			chat.applyPanelPosition();
			break;

		  case 'chat-position':
			assert(clickedElement.checked);
			settings.set('chatPanelPosition', Number.parseInt(clickedElement.value, 10));
			chat.applyPanelPosition();
			break;

		  case 'closed-chat-state-setting':
			assert(clickedElement.checked);
			chat.saveAndApplyClosedPanelState(Number.parseInt(clickedElement.value, 10));
			break;

		  case 'toggle-stats':
		  case 'position':
			toggleStatsWindow();
			break;

		  case 'open-news':
		  case 'open-news-2':
			news.openNews();
			break;

		  case 'open-help':
			news.openHelp();
			break;

		  case 'send-feedback':
			debug.finishAndSendFeedback();
			break;

		  case 'export-settings':
			settings.exportSettings();
			break;

		  case 'import-settings':
			const elementRef = /** @type {HTMLInputElement} */ (document.getElementById('settings-import-file-picker'));
			elementRef.value = '';
			elementRef.click();
			break;

		  case 'reset-settings':
			settings.reset();
			break;

		  case 'color-check':
			toggleColorCheck(event);
			break;

		  case 'viewer-subscribe':
			changeViewerSubscriptionToChannel(subscriptionNotify);
			break;

		  case 'viewer-unsubscribe':
			changeViewerSubscriptionToChannel(subscriptionNotSubscribed);
			break;

		  case 'viewer-notify':
			changeViewerSubscriptionToChannel(clickedElement.checked ? subscriptionNotify : subscriptionDoNotNotify);
			break;

		  case 'close-stats':
			stats.closeWindow();
			break;

		  case 'copy-channel-url':
			log.logInfo('[Controls] Copying channel URL to clipboard');
			copyTextToClipboard(twitch.getChannelUrl(false));
			break;

		  case 'copy-stream-url':
			copyStreamUrlToClipboard();
		}
	});
	const handleKeyPressAndRelease = createKeyboardHandler({
		getState: () => _state,
		saveAndApplyVolume,
		configureReplaySpeed,
		updateSettingsWindow,
		toggleStreamViewing,
		toggleStatsWindow,
		isCurrentlyMuted,
		applyImageScaling
	});
	function handleMainMenuOpen() {
		const itemElement = element('recording-url');
		const address = twitch.getRecordUrlForCurrentPosition();
		if (address) {
			itemElement.href = address;
			menu.setItemAvailability(itemElement, true);
		} else {
			itemElement.removeAttribute('href');
			menu.setItemAvailability(itemElement, false);
		}
	}
	function handlePause(isPaused) {
		updateButton('toggle-pause', isPaused);
	}
	function handleBufferingPresetChange() {
		updateSettingsWindow();
		stats.clearHistory();
	}
	// Settings changed in another stream of the split view; most are read when used.
	function handleSettingsSynced(names) {
		if (names.includes('interfaceLanguage')) {
			window.location.reload();
			return;
		}
		updateSettingsWindow();
		if (names.includes('volumeBoostEnabled')) {
			playback.applyVolume();
			updateVolume();
		}
		if (names.includes('isUiAnimationEnabled')) {
			applyUiAnimation();
		}
		if (names.includes('shouldScaleImage')) {
			applyImageScaling();
		}
		if (names.includes('shouldChangeVolumeWithWheel') || names.includes('wheelVolumeStep')) {
			startWheelVolumeChange();
		}
	}
	function getReplaySpeed() {
		const speedElement = element('speed');
		if (speedElement.options[0].text === '') {
			for (const elementRef of speedElement.options) {
				elementRef.text = elementRef.defaultSelected ? '1x' : i18n.formatNumber(elementRef.value, 2);
			}
		}
		const speedValue = Number.parseFloat(speedElement.value);
		assert(speedValue > 0);
		return speedValue;
	}
	function configureReplaySpeed(code) {
		const speedElement = element('speed');
		if (!Number.isSafeInteger(code)) {
			assert(speedElement.selectedIndex >= 0 && (code === -Infinity || code === Infinity));
			code = speedElement.selectedIndex + Math.sign(code);
		}
		if (code >= 0 && code < speedElement.options.length) {
			speedElement.selectedIndex = code;
			playback.setReplaySpeed(getReplaySpeed());
		}
	}
	const handlePlaybackSpeedChange = wrapErrors(event => {
		if (_state === repeatState) {
			playback.setReplaySpeed(getReplaySpeed());
		}
	});
	const handleStreamVariantChange = wrapErrors(({target: {selectedIndex}}) => {
		if (selectedIndex !== -1) {
			log.logOk(`[Controls] Variant selected ${selectedIndex}`);
			variants.setStreamVariant(selectedIndex);
		}
	});
	const handleWheelVolumeChange = wrapErrors(event => {
		if (event.target.value) {
			settings.set('shouldChangeVolumeWithWheel', true);
			settings.set('wheelVolumeStep', Number(event.target.value));
		} else {
			settings.set('shouldChangeVolumeWithWheel', false);
		}
		startWheelVolumeChange();
	});
	const handleChatAddressChange = wrapErrors(event => {
		log.logOk(`[Controls] Chat address selected ${event.target.selectedIndex}`);
		switch (event.target.selectedIndex) {
		  case 0:
			settings.set('isFullChat', true);
			break;

		  case 1:
			settings.set('isFullChat', false);
			settings.set('shouldDimChat', false);
			break;

		  case 2:
			settings.set('isFullChat', false);
			settings.set('shouldDimChat', true);
			break;

		  default:
			assert(false);
		}
		chat.applyUrl();
	});
	const handleChatExtensionChange = wrapErrors(event => {
		log.logOk(`[Controls] Chat extension selected ${event.target.value}`);
		settings.set('preferredChatExtension', event.target.value);
		// The background reads the setting from storage when the reloaded chat asks for it.
		settings.flushChanges();
		chat.applyUrl();
	});
	const handleSettingsImportFileSelect = wrapErrors(event => {
		if (event.target.files.length === 1) {
			settings.importSettings(event.target.files[0]);
		}
	});
	function updateStreamVariantList([options, selectedOption]) {
		const listElement = element('stream-variant');
		listElement.length = 0;
		if (options) {
			for (const option of options) {
				let title = option.title;
				if (title === 'audio_only') {
					title = getMessageText('J0144');
				} else if (title.endsWith('(source)')) {
					title = title.slice(0, -8) + getMessageText('J0139');
				}
				listElement.add(new Option(title, void 0, option === selectedOption, option === selectedOption));
			}
		}
		listElement.disabled = listElement.length < 2;
	}
	const _adBreakCountdown = createAdBreakCountdown(() => performance.now(), getMessageText);
	let _adBreakTimer = 0;
	// The stream's game, for the drops in the Following window.
	let _streamGameTitle = '';
	function showAdBreakTime() {
		element('ad-break-text').textContent = _adBreakCountdown.getText();
	}
	function handleAdStart() {
		document.body.classList.add('ad');
		showAdBreakTime();
		_adBreakTimer = setInterval(showAdBreakTime, 1e3);
	}
	function handleAdEnd() {
		document.body.classList.remove('ad');
		clearInterval(_adBreakTimer);
		_adBreakCountdown.clear();
	}
	/** @param {number} seconds */
	function handleAdRemaining(seconds) {
		_adBreakCountdown.setRemaining(seconds);
		showAdBreakTime();
	}
	function handleBufferOverflow() {
		notification.show('svg-cut', true);
	}
	function start() {
		assert(_state === void 0);
		element('stream-title').href = twitch.getChannelUrl(true);
		const volumeElement = element('volume');
		volumeElement.min = minVolume;
		volumeElement.addEventListener('input', handleVolumeChange);
		updateVolume();
		updateSettingsWindow();
		setupLanguageSelect();
		settings.setupPresetLists();
		autoHide.start();
		autoHide.show();
		news.start();
		chat.restore();
		events.addHandler('window-open-main-menu', handleMainMenuOpen);
		events.addHandler('stream-variant-selected', updateStreamVariantList);
		events.addHandler('list-ad-start', handleAdStart);
		events.addHandler('list-ad-end', handleAdEnd);
		events.addHandler('list-ad-remaining', handleAdRemaining);
		const followingWindow = createFollowingWindow({
			getFollowedLive: () => twitch.getFollowedLive(null),
			getDropsProgress: () => twitch.getDropsProgress(null),
			now: () => Date.now(),
			getText: getMessageText,
			formatNumber: value => i18n.formatNumber(value),
			formatDate: ms => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
			getCurrentGame: () => _streamGameTitle,
			switchTo: login => location.replace(getPlayerUrl(login)),
			addToSplit: login => split.addChannel(login)
		});
		events.addHandler('window-opened-following', () => followingWindow.refresh());
		events.addHandler('twitch-stream-metadata-received', metadata => {
			if (metadata.gameTitle !== void 0) {
				_streamGameTitle = metadata.gameTitle || '';
			}
		});
		// Every backup stream had an ad too, so this ad is waited out, not hidden.
		events.addHandler('list-ad-free-unavailable', isUnavailable => {
			document.body.classList.toggle('ad-free-unavailable', isUnavailable);
		});
		events.addHandler('player-buffer-overflow', handleBufferOverflow);
		events.addHandler('player-pause', handlePause);
		events.addHandler('settings-buffering-preset-changed', handleBufferingPresetChange);
		events.addHandler('settings-synced', handleSettingsSynced);
		events.addHandler('twitch-channel-metadata-received', showChannelMetadata);
		events.addHandler('twitch-viewer-metadata-received', showViewerMetadata);
		events.addHandler('twitch-stream-metadata-received', showStreamMetadata);
		document.documentElement.addEventListener('click', handleLeftClick);
		document.addEventListener('keydown', handleKeyPressAndRelease);
		document.addEventListener('keyup', handleKeyPressAndRelease);
		element('speed').addEventListener('change', handlePlaybackSpeedChange);
		element('stream-variant').addEventListener('change', handleStreamVariantChange);
		element('change-volume-with-wheel').addEventListener('change', handleWheelVolumeChange);
		element('chat-url').addEventListener('change', handleChatAddressChange);
		element('chat-extension').addEventListener('change', handleChatExtensionChange);
		element('settings-import-file-picker').addEventListener('change', handleSettingsImportFileSelect);
		startWheelVolumeChange();
		setState(launchState);
		applyImageScaling();
		applyUiAnimation();
		theme.start();
	}
	function setState(newStateNumber) {
		assert(Number.isInteger(newStateNumber));
		if (_state === newStateNumber) {
			return;
		}
		log.logInfo(`[Controls] Stream state changed from ${_state} to ${newStateNumber}`);
		_state = newStateNumber;
		document.body.setAttribute('data-state', newStateNumber);
		updateButton('toggle-stream', newStateNumber === stoppedState || newStateNumber === repeatState);
		events.sendEvent('control-state-changed', newStateNumber);
		switch (newStateNumber) {
		  case launchState:
			showStreamMetadata({
				streamType: null,
				streamTitle: unknownStreamTitle,
				gameTitle: null,
				gameAddress: null,
				viewerCount: null,
				streamDuration: null
			});
			twitch.finishStreamMetadataCollection(true);
			break;

		  case streamStartState:
			showStreamMetadata({
				streamType: null,
				streamTitle: unknownStreamTitle,
				gameTitle: null,
				gameAddress: null,
				viewerCount: null,
				streamDuration: null
			});
			twitch.startCollectingStreamMetadata();
			break;

		  case streamEndState:
			showStreamMetadata({
				streamType: 'completed',
				viewerCount: null,
				streamDuration: null
			});
			twitch.finishStreamMetadataCollection(true);
			element('stats-stream-delay').textContent = '';
			break;

		  case loadingState:
		  case playbackStartState:
		  case playbackState:
			break;

		  case stoppedState:
		  case repeatState:
			showStreamMetadata({
				viewerCount: null
			});
			twitch.finishStreamMetadataCollection(false);
			element('stats-stream-delay').textContent = '';
			break;

		  default:
			assert(false);
		}
	}
	function getState() {
		assert(_state !== void 0);
		return _state;
	}
	return {
		start,
		getState,
		setState,
		getReplaySpeed,
		updateTrackCount,
		updateVolume,
		stopWatchingStream
	};
}
