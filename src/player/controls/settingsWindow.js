// The settings window's form: the saved settings, and the interface language select.
import { assert, element, leftSide, rightSide, wrapErrors } from '../../shared/helpers.js';
import { i18n } from '../../shared/i18n.js';
import { settings } from '../../shared/settings.js';
import { stats } from '../app.js';
import { numberInput } from '../numberInput.js';

// The number fields, created the first time the form is shown.
let _playbackStartInfo, _bufferSizeInfo, _bufferStretchInfo, _repeatDurationObj;
let _autoHideIntervalObj;

const handleLanguageChange = wrapErrors(event => {
	const languageCode = event.target.value;
	settings.set('interfaceLanguage', languageCode);
	settings.flushChanges();
	window.location.reload();
});
export function setupLanguageSelect() {
	const selectElement = element('interface-language');
	for (const optionElement of selectElement.options) {
		if (optionElement.value !== 'auto') {
			optionElement.textContent = i18n.getLanguageName(optionElement.value);
		}
	}
	selectElement.value = settings.get('interfaceLanguage');
	assert(selectElement.value);
	selectElement.addEventListener('change', handleLanguageChange);
}
function checkRadio(selector) {
	/** @type {HTMLInputElement} */ (document.querySelector(selector)).checked = true;
}
// Shows the saved settings in the form.
export function updateSettingsWindow() {
	checkRadio(`input[name="concurrent-loads"][value="${settings.get('concurrentLoadCount')}"]`);
	checkRadio(`input[name="closed-chat-state-setting"][value="${settings.get('closedChatStateCode')}"]`);
	element('chat-url').selectedIndex = settings.get('isFullChat') ? 0 : settings.get('shouldDimChat') ? 2 : 1;
	element('chat-extension').value = settings.get('preferredChatExtension');
	element('scale-image').checked = settings.get('shouldScaleImage');
	element('allow-volume-boost').checked = settings.get('volumeBoostEnabled');
	element('follow-raids').checked = settings.get('followRaids');
	element('interface-animation').checked = settings.get('isUiAnimationEnabled');
	element('change-volume-with-wheel').value = settings.get('shouldChangeVolumeWithWheel') ? settings.get('wheelVolumeStep') : '';
	const isAutoPosition = settings.get('isChatAutoPosition');
	element('auto-chat-position').checked = isAutoPosition;
	const sideElements = /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('.chat-position input'));
	if (isAutoPosition) {
		const horizontalPosition = settings.get('chatHorizontalPosition');
		const verticalPosition = settings.get('chatVerticalPosition');
		let horizontalPositionElement, verticalPositionElement;
		for (const sideElement of sideElements) {
			const sideValue = Number.parseInt(sideElement.value, 10);
			if (horizontalPosition === sideValue) {
				horizontalPositionElement = sideElement;
			}
			if (verticalPosition === sideValue) {
				verticalPositionElement = sideElement;
			}
			sideElement.name = sideValue === rightSide || sideValue === leftSide ? 'chat-horizontal-position-setting' : 'chat-vertical-position-setting';
		}
		horizontalPositionElement.checked = verticalPositionElement.checked = true;
	} else {
		const position = settings.get('chatPanelPosition');
		let positionElement;
		for (const sideElement of sideElements) {
			if (position === Number.parseInt(sideElement.value, 10)) {
				positionElement = sideElement;
			}
			sideElement.name = 'chat-position';
		}
		positionElement.checked = true;
	}
	if (_playbackStartInfo) {
		_playbackStartInfo.update();
		_bufferSizeInfo.update();
		_bufferStretchInfo.update();
		_repeatDurationObj.update();
		_autoHideIntervalObj.update();
	} else {
		_playbackStartInfo = new numberInput('playbackStartMs', .5, 1, 'playback-start');
		_bufferSizeInfo = new numberInput('bufferSize', .5, 1, 'buffer-size');
		_bufferStretchInfo = new numberInput('bufferStretchMs', .5, 1, 'buffer-stretching');
		_repeatDurationObj = new numberInput('replayDuration2', 30, 0, 'replay-duration');
		_playbackStartInfo.afterChange = _bufferSizeInfo.afterChange = _bufferStretchInfo.afterChange = stats.clearHistory;
		_autoHideIntervalObj = new numberInput('autoHideInterval', .5, 1, 'auto-hide-interval');
	}
}
