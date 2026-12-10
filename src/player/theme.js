import { assert, wrapErrors } from '../shared/helpers.js';
import { i18n } from '../shared/i18n.js';
import { settings } from '../shared/settings.js';
import { events, mediaQuery } from './app.js';
import { showElement } from './dom.js';
import { numberInput } from './numberInput.js';
import { limit, round } from './utils.js';

export function createTheme() {
	const colorButtonSelector = 'input[type="color"]';
	/** @type {Map<string, import('../shared/settings.js').SettingKey>} */
	const colorSettingNames = new Map([
		[ 'background-color', 'backgroundColor' ],
		[ 'gradient-color', 'gradientColor' ],
		[ 'button-color', 'buttonColor' ],
		[ 'header-color', 'titleColor' ],
		[ 'selection-color', 'selectionColor' ]
	]);
	function getColorSettingName(buttonElement) {
		const name = colorSettingNames.get(buttonElement.id);
		assert(name);
		return name;
	}
	let _opacityInfo = null;
	const handleColorInput = wrapErrors(event => {
		if (event.target.matches(colorButtonSelector)) {
			updateStyles();
		}
	});
	const handleColorChange = wrapErrors(event => {
		if (event.target.matches(colorButtonSelector)) {
			settings.set(getColorSettingName(event.target), event.target.value);
		}
	});
	function handleThemePresetChange() {
		updateSettingsWindow();
		updateStyles();
	}
	// Colours, transparency or size changed in another stream of the split view.
	function handleSettingsSynced() {
		handleThemePresetChange();
		applyUiSize();
	}
	function getColorButtons() {
		return /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll(colorButtonSelector));
	}
	function updateSettingsWindow() {
		for (const buttonElement of getColorButtons()) {
			buttonElement.value = settings.get(getColorSettingName(buttonElement));
		}
		_opacityInfo.update();
	}
	function updateStyles() {
		const style = document.documentElement.style;
		for (const buttonElement of getColorButtons()) {
			style.setProperty(`--${buttonElement.id}`, Number.parseInt(buttonElement.value.slice(1, 3), 16) + ',' + Number.parseInt(buttonElement.value.slice(3, 5), 16) + ',' + Number.parseInt(buttonElement.value.slice(5, 7), 16));
		}
		const opacity = round(1 - settings.get('opacityValue') / 100, 2);
		style.setProperty('--opacity', String(opacity));
		style.setProperty('--window-opacity', String(limit(opacity, .85, 1)));
	}
	function applyUiSize() {
		document.documentElement.style.fontSize = `${16 * settings.get('uiSize') / 100}px`;
		mediaQuery.updateSlowly();
	}
	function start() {
		i18n.TranslateDocument(document);
		_opacityInfo = new numberInput('opacityValue', 5, 0, 'transparency');
		_opacityInfo.afterChange = updateStyles;
		document.addEventListener('input', handleColorInput);
		document.addEventListener('change', handleColorChange);
		events.addHandler('settings-appearance-preset-changed', handleThemePresetChange);
		events.addHandler('settings-synced', handleSettingsSynced);
		handleThemePresetChange();
		new numberInput('uiSize', 1, 0, 'interface-size').afterChange = applyUiSize;
		applyUiSize();
		showElement(document.body, true);
	}
	return {
		start
	};
}
