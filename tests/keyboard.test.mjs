// The player's keyboard shortcuts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCommon } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';

async function loadKeyboard() {
	const { context } = await loadCommon();
	const calls = [];
	const record = name => (...args) => calls.push([ name, ...args ]);
	context.getSelection = () => ({ removeAllRanges: record('removeAllRanges') });
	context.windowModule = { close: record('windowModule.close'), toggle: record('windowModule.toggle') };
	context.autoHide = { hide: record('autoHide.hide'), show: record('autoHide.show') };
	context.fullscreenMode = { toggle2: record('fullscreenMode.toggle2') };
	context.pictureInPictureModule = { toggle: record('pictureInPictureModule.toggle') };
	context.chat = { togglePanelState: record('chat.togglePanelState') };
	context.getVolume = () => 50;
	context.getMaxVolume = () => 100;
	const { createKeyboardHandler } = await loadModule(context, 'src/player/controls/keyboard.js');
	const handler = createKeyboardHandler({
		getState: () => 0,
		saveAndApplyVolume: record('saveAndApplyVolume'),
		configureReplaySpeed: record('configureReplaySpeed'),
		updateSettingsWindow: record('updateSettingsWindow'),
		toggleStreamViewing: record('toggleStreamViewing'),
		toggleStatsWindow: record('toggleStatsWindow'),
		isCurrentlyMuted: () => false,
		applyImageScaling: record('applyImageScaling')
	});
	const press = (keyCode, options = {}) => {
		let prevented = false;
		handler({ type: 'keydown', keyCode, repeat: false, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, target: null, preventDefault() { prevented = true; }, ...options });
		return prevented;
	};
	return { press, calls };
}

const names = calls => calls.map(([ name ]) => name);

test('Escape closes windows, hides the controls and clears the selection', async () => {
	const { press, calls } = await loadKeyboard();
	assert.equal(press(27), true, 'the browser does not also handle it');
	assert.deepEqual(names(calls), [ 'removeAllRanges', 'windowModule.close', 'autoHide.hide' ]);
});

test('F and Enter toggle fullscreen, Shift+Enter picture-in-picture, a held key only once', async () => {
	const { press, calls } = await loadKeyboard();
	press(70);
	press(13);
	press(13, { repeat: true });
	press(13, { shiftKey: true });
	assert.deepEqual(names(calls), [ 'fullscreenMode.toggle2', 'fullscreenMode.toggle2', 'pictureInPictureModule.toggle' ]);
});

test('Space pauses or plays, C opens the chat, M mutes, arrows change the volume', async () => {
	const { press, calls } = await loadKeyboard();
	press(32);
	press(67);
	press(77);
	press(38);
	press(40);
	assert.deepEqual(names(calls), [ 'toggleStreamViewing', 'autoHide.show', 'chat.togglePanelState', 'saveAndApplyVolume', 'saveAndApplyVolume', 'saveAndApplyVolume' ]);
	assert.deepEqual(calls[3].slice(1), [ true ], 'M mutes when not muted');
	assert.equal(calls[4][1], false, 'volume up unmutes');
	assert.equal(calls[4][2], 54, 'and raises the volume');
	assert.equal(calls[5][2], 48, 'volume down lowers it by a smaller step');
});

test('typing in a text field is not a shortcut, except Escape', async () => {
	const { press, calls } = await loadKeyboard();
	for (const tagName of [ 'INPUT', 'TEXTAREA', 'SELECT' ]) {
		press(70, { target: { tagName } });
	}
	press(70, { target: { tagName: 'DIV', isContentEditable: true } });
	assert.deepEqual(calls, []);
	press(27, { target: { tagName: 'INPUT' } });
	assert.deepEqual(names(calls), [ 'removeAllRanges', 'windowModule.close', 'autoHide.hide' ]);
});
