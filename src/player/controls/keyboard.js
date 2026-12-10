// The player's keyboard shortcuts.
import { element, minVolume, volumeDownKeyStep, volumeUpKeyStep, wrapErrors } from '../../shared/helpers.js';
import { log } from '../../shared/log.js';
import { settings } from '../../shared/settings.js';
import { Twitch, autoHide, chat, fullscreenMode, newsModule, notification, pictureInPictureModule, player, windowModule } from '../app.js';
import { repeatState } from '../constants.js';
import { getMaxVolume, getVolume } from '../utils.js';

const arrowSeekTo = 5;
const FRAME_SEEK_STEP = 3;

function isTextEntryTarget(target) {
	if (!target || !target.tagName) {
		return false;
	}
	const tagName = target.tagName.toLowerCase();
	return tagName === 'input' || tagName === 'textarea' || tagName === 'select' || target.isContentEditable;
}

/**
 * @param {object} controls
 * @param {() => number} controls.getState
 * @param {(isMuted: boolean, volume?: number) => void} controls.saveAndApplyVolume
 * @param {(code: number) => void} controls.configureReplaySpeed
 * @param {() => void} controls.updateSettingsWindow
 * @param {() => void} controls.toggleStreamViewing
 * @param {() => void} controls.toggleStatsWindow
 * @param {() => boolean} controls.isCurrentlyMuted
 * @param {() => void} controls.applyImageScaling
 * @returns {(event: KeyboardEvent) => void} Handles keydown and keyup.
 */
export function createKeyboardHandler({ getState, saveAndApplyVolume, configureReplaySpeed, updateSettingsWindow, toggleStreamViewing, toggleStatsWindow, isCurrentlyMuted, applyImageScaling }) {
	return wrapErrors(event => {
		if (event.keyCode !== 27 && isTextEntryTarget(event.target)) {
			return;
		}
		const SHIFT_KEY = 1 << 16;
		const CTRL_KEY = 1 << 17;
		const ALT_KEY = 1 << 18;
		const META_KEY = 1 << 19;
		const isPressed = event.type === 'keydown';
		const isPressed1 = isPressed && !event.repeat;
		switch (event.keyCode + event.shiftKey * SHIFT_KEY + event.ctrlKey * CTRL_KEY + event.altKey * ALT_KEY + event.metaKey * META_KEY) {
		  case 27:
			event.preventDefault();
			if (isPressed1) {
				getSelection().removeAllRanges();
				windowModule.close(false);
				autoHide.hide(false);
			}
			break;

		  case 70:
		  case 13:
		  case 13 + ALT_KEY:
			if (isPressed1) {
				fullscreenMode.toggle2();
			}
			break;

		  case 13 + SHIFT_KEY:
			if (isPressed1) {
				pictureInPictureModule.toggle();
			}
			break;

		  case 93:
			if (!isPressed) {
				element('eye').focus();
			}
			return;

		  case 88:
			if (isPressed1) {
				windowModule.toggle('main-menu');
			}
			break;

		  case 67:
			if (isPressed1) {
				chat.togglePanelState();
			}
			break;

		  case 86:
			if (isPressed1) {
				windowModule.toggle('settings');
			}
			break;

		  case 73:
			if (isPressed1) {
				windowModule.toggle('channel');
			}
			break;

		  case 83:
			if (isPressed1) {
				toggleStatsWindow();
			}
			break;

		  case 112:
			if (isPressed1) {
				newsModule.openHelp();
			}
			break;

		  case 65 + CTRL_KEY:
			break;

		  case 85 + CTRL_KEY:
			if (isPressed1) {
				chat.togglePanelPosition();
				updateSettingsWindow();
			}
			break;

		  case 32:
			if (isPressed1) {
				toggleStreamViewing();
				autoHide.show();
			}
			break;

		  case 49:
		  case 50:
		  case 51:
		  case 52:
		  case 53:
		  case 54:
		  case 55:
		  case 56:
		  case 57:
		  case 48:
			if (isPressed1 && getState() === repeatState) {
				configureReplaySpeed(58 - (event.keyCode === 48 ? 58 : event.keyCode));
				autoHide.show();
			}
			break;

		  case 187:
		  case 107:
		  case 190:
			if (isPressed1 && getState() === repeatState) {
				configureReplaySpeed(-Infinity);
				autoHide.show();
			}
			break;

		  case 189:
		  case 109:
		  case 188:
			if (isPressed1 && getState() === repeatState) {
				configureReplaySpeed(Infinity);
				autoHide.show();
			}
			break;

		  case 75:
		  case 12:
			if (isPressed1 && getState() === repeatState) {
				player.togglePause();
				autoHide.show();
			}
			break;

		  case 74:
		  case 37:
			if (isPressed && getState() === repeatState) {
				log.logOk(`[Controls] Seeking -${arrowSeekTo}s`);
				player.seekReplayForward(false, -arrowSeekTo);
				autoHide.show();
			}
			break;

		  case 76:
		  case 39:
			if (isPressed && getState() === repeatState) {
				log.logOk(`[Controls] Seeking +${arrowSeekTo}s`);
				player.seekReplayForward(false, arrowSeekTo);
				autoHide.show();
			}
			break;

		  case 74 + SHIFT_KEY:
		  case 37 + SHIFT_KEY:
			if (isPressed && getState() === repeatState) {
				log.logOk(`[Controls] Seeking -${FRAME_SEEK_STEP} frames`);
				player.seekReplayForward(true, -FRAME_SEEK_STEP);
			}
			break;

		  case 76 + SHIFT_KEY:
		  case 39 + SHIFT_KEY:
			if (isPressed && getState() === repeatState) {
				log.logOk(`[Controls] Seeking +1 frame`);
				player.seekReplayForward(true, 1);
			}
			break;

		  case 38:
			if (isPressed) {
				saveAndApplyVolume(false, Math.min(getVolume() + volumeUpKeyStep, getMaxVolume()));
			}
			break;

		  case 40:
			if (isPressed) {
				saveAndApplyVolume(false, Math.max(getVolume() - volumeDownKeyStep, minVolume));
			}
			break;

		  case 33:
			if (isPressed1) {
				saveAndApplyVolume(false);
			}
			break;

		  case 34:
			if (isPressed1) {
				saveAndApplyVolume(true);
			}
			break;

		  case 77:
			if (isPressed1) {
				saveAndApplyVolume(!isCurrentlyMuted());
			}
			break;

		  case 73 + CTRL_KEY:
			if (isPressed1) {
				const shouldScaleImage = settings.get('shouldScaleImage');
				settings.set('shouldScaleImage', !shouldScaleImage);
				updateSettingsWindow();
				applyImageScaling();
				notification.show(`svg-fullscreen-${shouldScaleImage}`, false);
			}
			break;

		  case 88 + ALT_KEY:
			if (isPressed1) {
				Twitch.createClip();
			}
			break;

		  default:
			return;
		}
		event.preventDefault();
	});
}
