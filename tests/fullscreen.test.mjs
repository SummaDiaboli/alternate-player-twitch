// Runs the real src/player/fullscreen.js against a fake document.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { read } from './harness.mjs';

function createFullscreen() {
	const documentListeners = {};
	const requests = [];
	const sentEvents = [];
	const buttonStates = [];
	const playerAndChat = {
		requestFullscreen() {
			requests.push('request');
			documentObject.fullscreenElement = playerAndChat;
			return Promise.resolve();
		}
	};
	const documentObject = {
		fullscreenElement: null,
		exitFullscreen() {
			requests.push('exit');
			documentObject.fullscreenElement = null;
		},
		addEventListener(type, handler) { (documentListeners[type] ||= []).push(handler); }
	};
	const context = vm.createContext({
		TW5: { player: {} },
		document: documentObject,
		element: id => id === 'player-and-chat' ? playerAndChat : { addEventListener() {} },
		wrapErrors: callback => callback,
		leftButton: 0,
		log: { logOk() {}, logInfo() {}, logError() {} },
		autoHide: { hide() {} },
		pictureInPictureModule: { disableControl() {} },
		events: { sendEvent: (name, data) => sentEvents.push([ name, data ]) },
		updateButton: (id, state) => buttonStates.push([ id, state ])
	});
	vm.runInContext(read('src/player/fullscreen.js'), context, { filename: 'src/player/fullscreen.js' });
	const fullscreen = vm.runInContext('TW5.player.fullscreen.create()', context);
	const fireChange = () => (documentListeners.fullscreenchange || []).forEach(handler => handler());
	return { fullscreen, requests, sentEvents, buttonStates, fireChange };
}

test('a standalone player fullscreens its own player and chat', () => {
	const { fullscreen, requests } = createFullscreen();
	fullscreen.toggle2();
	assert.deepEqual(requests, [ 'request' ]);
	assert.equal(fullscreen.isEnabled2(), true);
	fullscreen.toggle2();
	assert.deepEqual(requests, [ 'request', 'exit' ]);
});

test('a split stream asks the split view to go fullscreen instead of fullscreening itself', () => {
	const { fullscreen, requests } = createFullscreen();
	const asked = [];
	fullscreen.delegateToParent(shouldEnable => asked.push(shouldEnable));
	fullscreen.toggle2();
	assert.deepEqual(asked, [ true ]);
	assert.deepEqual(requests, [], 'the stream itself is not fullscreened');
	assert.equal(fullscreen.isEnabled2(), false, 'nothing changes until the split view reports it');
	fullscreen.setRemoteState(true);
	assert.equal(fullscreen.isEnabled2(), true);
	fullscreen.toggle2();
	assert.deepEqual(asked, [ true, false ]);
	assert.equal(fullscreen.disable(), true);
	assert.deepEqual(asked, [ true, false, false ]);
	assert.deepEqual(requests, []);
});

test('a split stream does not ask to leave fullscreen when the split view is not fullscreen', () => {
	const { fullscreen } = createFullscreen();
	const asked = [];
	fullscreen.delegateToParent(shouldEnable => asked.push(shouldEnable));
	assert.equal(fullscreen.disable(), false);
	assert.deepEqual(asked, []);
});

test('a split stream updates its button and listeners when the split view changes fullscreen', () => {
	const { fullscreen, sentEvents, buttonStates } = createFullscreen();
	fullscreen.delegateToParent(() => {});
	fullscreen.setRemoteState(true);
	assert.deepEqual(sentEvents.at(-1), [ 'fullscreen-mode-changed', true ]);
	assert.deepEqual(buttonStates.at(-1), [ 'toggle-fullscreen', true ]);
	fullscreen.setRemoteState(false);
	assert.deepEqual(sentEvents.at(-1), [ 'fullscreen-mode-changed', false ]);
	assert.deepEqual(buttonStates.at(-1), [ 'toggle-fullscreen', false ]);
});

test('the real fullscreen module has everything the split view calls on it', () => {
	const { fullscreen } = createFullscreen();
	// tests/split.test.mjs uses a stand-in, so check the stand-in's calls against the real API.
	const called = new Set([ ...read('src/player/split.js').matchAll(/fullscreenMode\.(\w+)\(/g) ].map(match => match[1]));
	assert.ok(called.size > 0);
	for (const name of called) {
		assert.equal(typeof fullscreen[name], 'function', `fullscreenMode.${name} is used by split.js`);
	}
});
