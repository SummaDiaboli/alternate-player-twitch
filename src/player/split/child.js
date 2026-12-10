// A stream inside the split view: it reports its state to the split view and follows its sound and
// fullscreen state.
import { wrapErrors } from '../../shared/helpers.js';
import { fullscreenMode } from '../app.js';
import { splitAudio } from './audio.js';
import { getLocationChannelList, getSplitKey, isSplitPageMessage, postToParent, splitMessage } from './protocol.js';

// The player's data-state while the stream is offline or has ended.
const endedStateText = '3';

export function createSplitChild() {
	let _isChild = false;

	function isChild() {
		return _isChild;
	}

	// A click on the stream's controls, such as its volume, is marked so the focus layout
	// can leave the main stream as it is.
	function reportSelect(event) {
		if (_isChild) {
			const target = event && event.target;
			postToParent({
				type: splitMessage.select,
				fromControls: Boolean(target && typeof target.closest == 'function' && target.closest('.panel'))
			});
		}
	}

	function requestMute(isMuted) {
		if (_isChild) {
			postToParent({
				type: splitMessage.mute,
				muted: typeof isMuted == 'boolean' ? isMuted : null
			});
		}
	}

	function start(applyVolume) {
		_isChild = true;
		document.body.classList.add('split-child');
		splitAudio.isChild = true;
		splitAudio.isMuted = true;
		function applyMutedState() {
			if (typeof applyVolume == 'function') {
				applyVolume();
			} else {
				const mediaElement = /** @type {HTMLMediaElement} */ (document.getElementById('eye'));
				if (mediaElement) {
					mediaElement.muted = splitAudio.isMuted;
				}
			}
		}
		window.addEventListener('message', wrapErrors(event => {
			if (!isSplitPageMessage(event)) {
				return;
			}
			if (event.data.type === splitMessage.audio) {
				splitAudio.isMuted = Boolean(event.data.muted);
				applyMutedState();
			} else if (event.data.type === splitMessage.fullscreenState) {
				fullscreenMode.setRemoteState(Boolean(event.data.enabled));
			} else if (event.data.type === splitMessage.openSettings) {
				// The button is hidden in split view; clicking it keeps the usual window handling.
				const settingsButton = /** @type {HTMLElement} */ (document.querySelector('[data-window-toggle="settings"]'));
				if (settingsButton) {
					settingsButton.click();
				}
			}
		}));
		document.addEventListener('keydown', wrapErrors(event => {
			const code = getSplitKey(event);
			if (code) {
				postToParent({ type: splitMessage.key, code });
			}
		}));
		// The player hides its controls by adding auto-hide to the page, and marks an open window
		// (settings, menu) with data-window-opened.
		let isControlsVisible = null;
		let isWindowOpen = null;
		let isEnded = null;
		const reportControls = () => {
			const isVisible = !document.body.classList.contains('auto-hide');
			if (isVisible !== isControlsVisible) {
				isControlsVisible = isVisible;
				postToParent({ type: splitMessage.controls, visible: isVisible });
			}
			const isOpen = Boolean(document.body.getAttribute('data-window-opened'));
			if (isOpen !== isWindowOpen) {
				isWindowOpen = isOpen;
				postToParent({ type: splitMessage.window, open: isOpen });
			}
			const isStreamEnded = document.body.getAttribute('data-state') === endedStateText;
			if (isStreamEnded !== isEnded) {
				isEnded = isStreamEnded;
				postToParent({ type: splitMessage.state, ended: isStreamEnded });
			}
		};
		if (typeof MutationObserver == 'function') {
			new MutationObserver(wrapErrors(reportControls)).observe(document.body, { attributes: true, attributeFilter: [ 'class', 'data-window-opened', 'data-state' ] });
		}
		reportControls();
		fullscreenMode.delegateToParent(isEnabled => {
			postToParent({
				type: splitMessage.fullscreen,
				enabled: isEnabled
			});
		});
		// A click also focuses the stream; that focus was already reported by the click.
		let isPointerPressed = false;
		document.addEventListener('pointerdown', event => {
			isPointerPressed = true;
			setTimeout(() => {
				isPointerPressed = false;
			}, 0);
			reportSelect(event);
		}, {
			capture: true,
			passive: true
		});
		window.addEventListener('focus', () => {
			if (!isPointerPressed) {
				reportSelect();
			}
		});
		applyMutedState();
		postToParent({
			type: splitMessage.ready,
			channel: getLocationChannelList()[0] || ''
		});
	}

	return { isChild, requestMute, start };
}
