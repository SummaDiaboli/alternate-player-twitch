// The settings window's form: it shows the saved settings, and the interface language select.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { loadModule } from './kit/modules.mjs';

const RIGHT = 2;
const BOTTOM = 3;
const LEFT = 4;

const defaults = {
	concurrentLoadCount: 2,
	closedChatStateCode: 1,
	isFullChat: false,
	shouldDimChat: true,
	preferredChatExtension: 'ffz',
	shouldScaleImage: true,
	volumeBoostEnabled: false,
	followRaids: true,
	isUiAnimationEnabled: false,
	shouldChangeVolumeWithWheel: true,
	wheelVolumeStep: 5,
	isChatAutoPosition: false,
	chatHorizontalPosition: LEFT,
	chatVerticalPosition: BOTTOM,
	chatPanelPosition: RIGHT,
	interfaceLanguage: 'auto'
};

async function loadSettingsWindow(stored = {}) {
	const values = { ...defaults, ...stored };
	const saved = [];
	const elements = new Map();
	const checkedSelectors = [];
	const numberInputs = [];
	let reloadCount = 0;
	const getElement = id => {
		if (!elements.has(id)) {
			const listeners = {};
			elements.set(id, {
				id, nodeType: 1, value: '', checked: false, selectedIndex: -1, options: [],
				addEventListener: (type, listener) => { listeners[type] = listener; },
				fire: (type, event) => listeners[type](event)
			});
		}
		return elements.get(id);
	};
	// The chat position radios: top, right, bottom, left.
	const sideElements = [ 1, RIGHT, BOTTOM, LEFT ].map(side => ({ value: String(side), name: '', checked: false }));
	const context = vm.createContext({
		document: {
			getElementById: getElement,
			querySelector(selector) {
				checkedSelectors.push(selector);
				return { set checked(value) { assert.equal(value, true); } };
			},
			querySelectorAll: selector => selector === '.chat-position input' ? sideElements : []
		},
		window: { location: { reload: () => reloadCount++ } },
		settings: {
			get: name => {
				assert.ok(name in values, `unexpected setting ${name}`);
				return values[name];
			},
			set: (name, value) => saved.push([ name, value ]),
			flushChanges: () => saved.push('flush')
		},
		connectPlayerUi() {},
		i18n: { getLanguageName: code => `Language ${code}` },
		stats: { clearHistory() {} },
		numberInput: class {
			constructor(settingName) {
				this.settingName = settingName;
				this.updateCount = 0;
				numberInputs.push(this);
			}
			update() {
				this.updateCount++;
			}
		}
	});
	const window = await loadModule(context, 'src/player/controls/settingsWindow.js');
	return { window, element: getElement, saved, checkedSelectors, numberInputs, sideElements, reloadCount: () => reloadCount };
}

test('the form shows the saved settings', async () => {
	const { window, element, checkedSelectors } = await loadSettingsWindow();
	window.updateSettingsWindow();
	assert.deepEqual(checkedSelectors, [
		'input[name="concurrent-loads"][value="2"]',
		'input[name="closed-chat-state-setting"][value="1"]'
	]);
	assert.equal(element('chat-url').selectedIndex, 2, 'dimmed chat');
	assert.equal(element('chat-extension').value, 'ffz');
	assert.equal(element('scale-image').checked, true);
	assert.equal(element('allow-volume-boost').checked, false);
	assert.equal(element('follow-raids').checked, true);
	assert.equal(element('interface-animation').checked, false);
	assert.equal(element('change-volume-with-wheel').value, 5);
});

test('changing the volume with the wheel shows empty when it is off', async () => {
	const { window, element } = await loadSettingsWindow({ shouldChangeVolumeWithWheel: false, isFullChat: true });
	window.updateSettingsWindow();
	assert.equal(element('change-volume-with-wheel').value, '');
	assert.equal(element('chat-url').selectedIndex, 0, 'full chat');
});

test('a fixed chat position is one radio group', async () => {
	const { window, element, sideElements } = await loadSettingsWindow();
	window.updateSettingsWindow();
	assert.equal(element('auto-chat-position').checked, false);
	assert.deepEqual(sideElements.map(side => side.name), [ 'chat-position', 'chat-position', 'chat-position', 'chat-position' ]);
	assert.deepEqual(sideElements.map(side => side.checked), [ false, true, false, false ]);
});

test('an automatic chat position has a horizontal and a vertical group', async () => {
	const { window, element, sideElements } = await loadSettingsWindow({ isChatAutoPosition: true });
	window.updateSettingsWindow();
	assert.equal(element('auto-chat-position').checked, true);
	assert.deepEqual(sideElements.map(side => side.name), [
		'chat-vertical-position-setting', 'chat-horizontal-position-setting', 'chat-vertical-position-setting', 'chat-horizontal-position-setting'
	]);
	assert.deepEqual(sideElements.map(side => side.checked), [ false, false, true, true ]);
});

test('the number fields are created once, then updated', async () => {
	const { window, numberInputs } = await loadSettingsWindow();
	window.updateSettingsWindow();
	assert.deepEqual(numberInputs.map(input => input.settingName), [ 'playbackStartMs', 'bufferSize', 'bufferStretchMs', 'replayDuration2', 'autoHideInterval' ]);
	window.updateSettingsWindow();
	assert.equal(numberInputs.length, 5);
	assert.deepEqual(numberInputs.map(input => input.updateCount), [ 1, 1, 1, 1, 1 ]);
});

test('the language select names each language and saves a change, then reloads', async () => {
	const { window, element, saved, reloadCount } = await loadSettingsWindow({ interfaceLanguage: 'fr' });
	const select = element('interface-language');
	select.options = [ { value: 'auto', textContent: 'Automatic' }, { value: 'fr', textContent: '' }, { value: 'de', textContent: '' } ];
	Object.defineProperty(select, 'value', { get() { return this._value; }, set(value) { this._value = value; }, configurable: true });
	window.setupLanguageSelect();
	assert.deepEqual(select.options.map(option => option.textContent), [ 'Automatic', 'Language fr', 'Language de' ]);
	assert.equal(select.value, 'fr');
	select.fire('change', { target: { value: 'de' } });
	assert.deepEqual(saved, [ [ 'interfaceLanguage', 'de' ], 'flush' ]);
	assert.equal(reloadCount(), 1);
});
