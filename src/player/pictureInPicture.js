import { wrapErrors } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { fullscreenMode } from './app.js';
import { showElement, updateButton } from './dom.js';

export function createPictureInPicture() {
	let _mediaElement = null;
	const handleModeChange = wrapErrors(() => {
		refresh();
	});
	function isTurnedOn() {
		return Boolean(document.pictureInPictureElement);
	}
	function refresh() {
		const isEnabled = isTurnedOn();
		log.logOk(`[PictureInPicture] Mode enabled: ${isEnabled}`);
		updateButton('toggle-picture-in-picture', isEnabled);
	}
	function turnOn() {
		if (isTurnedOn()) {
			return false;
		}
		log.logInfo('[PictureInPicture] Enabling mode');
		fullscreenMode.disable();
		_mediaElement.requestPictureInPicture();
		return true;
	}
	function disableControl() {
		if (!isTurnedOn()) {
			return false;
		}
		log.logInfo('[PictureInPicture] Disabling mode');
		document.exitPictureInPicture();
		return true;
	}
	function toggle() {
		_mediaElement && !document.body.classList.contains('no-video') && (turnOn() || disableControl());
	}
	function startInternal(mediaElement) {
		if (!document.pictureInPictureEnabled || mediaElement.disablePictureInPicture) {
			log.logError(`[PictureInPicture] pictureInPictureEnabled=${document.pictureInPictureEnabled} disablePictureInPicture=${mediaElement.disablePictureInPicture}`);
			return;
		}
		_mediaElement = mediaElement;
		mediaElement.addEventListener('enterpictureinpicture', handleModeChange);
		mediaElement.addEventListener('leavepictureinpicture', handleModeChange);
		refresh();
		showElement('toggle-picture-in-picture', true);
	}
	return {
		startInternal,
		disableControl,
		toggle
	};
}
