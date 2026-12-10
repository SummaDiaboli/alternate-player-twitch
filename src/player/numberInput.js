// A number field in the settings with - and + buttons that repeat while held.
import { assert, autoTune, isNonEmptyString, wrapErrors } from '../shared/helpers.js';
import { i18n } from '../shared/i18n.js';
import { getMessageText } from '../shared/messages.js';
import { settings } from '../shared/settings.js';
import { events } from './app.js';
import { limit, round } from './utils.js';

export class numberInput {
	constructor(settingName, step, precision, nodeId) {
		assert(precision >= 0 && isNonEmptyString(nodeId));
		this._settingName = settingName;
		this._stepNumber = step;
		this._precision = precision;
		this._addCount = 0;
		this._intervalMs = 0;
		this._timer = 0;
		this._handleTimer = wrapErrors(() => this._changeValue());
		events.addHandler(`drag-handle-dragging-${nodeId}`, params => this._handleDrag(params));
		this._numberElement = /** @type {HTMLInputElement} */ (document.querySelector(`#${nodeId} > .number-input-value`));
		this.update();
	}
	update(numericValue = settings.get(this._settingName)) {
		this._numberElement.value = numericValue === autoTune ? getMessageText(settings.getSettingParam(this._settingName).autoTuneName) : i18n.formatNumber(numericValue, this._precision);
	}
	_handleDrag(params) {
		const VALUE_CHANGE_INTERVAL = 130;
		if (params.step === 1) {
			this._addCount = params.pressedElement.classList.contains('number-input-minus') ? -this._stepNumber : this._stepNumber;
			this._intervalMs = 0;
			this._timer = setInterval(this._handleTimer, VALUE_CHANGE_INTERVAL);
			this._handleTimer();
		}
		if (params.step === 3) {
			clearInterval(this._timer);
		}
	}
	// Replaced by owners that need to react to a change.
	afterChange(_newValue) {}
	_changeValue() {
		const VALUE_CHANGE_DELAY = 3;
		if (++this._intervalMs === 1 || this._intervalMs > VALUE_CHANGE_DELAY) {
			const setupParams = settings.getSettingParam(this._settingName);
			const numericValue = settings.get(this._settingName);
			let newNumericValue;
			if (setupParams.autoTuneName && this._addCount < 0 && numericValue === setupParams.minimumNumber || setupParams.autoTuneName && this._addCount > 0 && numericValue === setupParams.maximumNumber) {
				newNumericValue = autoTune;
			} else if (numericValue === autoTune && this._addCount > 0) {
				newNumericValue = setupParams.minimumNumber;
			} else if (numericValue === autoTune && this._addCount < 0) {
				newNumericValue = setupParams.maximumNumber;
			} else {
				newNumericValue = numericValue + this._addCount;
			}
			if (newNumericValue !== autoTune) {
				newNumericValue = limit(round(newNumericValue, this._precision), setupParams.minimumNumber, setupParams.maximumNumber);
			}
			if (newNumericValue !== numericValue) {
				settings.set(this._settingName, newNumericValue);
				this.update(newNumericValue);
				this.afterChange(newNumericValue);
			}
		}
	}
}
