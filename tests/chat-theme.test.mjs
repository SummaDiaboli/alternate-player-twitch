// Runs the real src/content/chatTheme.js in a fake Twitch chat frame inside the player.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { helperConstantsSource, read } from './harness.mjs';

class ClassList {
	constructor() { this.values = new Set(); }
	contains(name) { return this.values.has(name); }
	toggle(name, force) {
		if (force) {
			this.values.add(name);
		} else {
			this.values.delete(name);
		}
	}
}

function createChatFrame(storedTheme, ancestorOrigins = [ 'chrome-extension://player' ]) {
	let now = 1000;
	const storedValues = storedTheme ? { tw5ChatTheme: storedTheme } : {};
	const writes = [];
	const storageListeners = [];
	const observers = [];
	const documentListeners = {};
	const rootElement = { classList: new ClassList() };
	const setRootTheme = themeValue => {
		rootElement.classList.toggle('tw-root--theme-dark', themeValue === 'dark');
		rootElement.classList.toggle('tw-root--theme-light', themeValue === 'light');
	};
	const rootTheme = () => rootElement.classList.contains('tw-root--theme-dark') ? 'dark' : 'light';
	const documentObject = {
		readyState: 'complete',
		documentElement: rootElement,
		cookies: [],
		set cookie(value) { this.cookies.push(value); },
		addEventListener(type, handler) { (documentListeners[type] ||= []).push(handler); }
	};
	const windowObject = { top: {} };
	const context = vm.createContext({
		TW5: {},
		window: windowObject,
		document: documentObject,
		location: { pathname: '/popout/alpha/chat', ancestorOrigins },
		performance: { now: () => now },
		log: { logOk() {} },
		MutationObserver: class {
			constructor(callback) { this.callback = callback; }
			observe() { observers.push(this.callback); }
		},
		chrome: {
			storage: {
				local: {
					get(key, callback) { callback(key in storedValues ? { [key]: storedValues[key] } : {}); },
					set(values) {
						writes.push(values);
						Object.assign(storedValues, values);
						for (const listener of storageListeners) {
							listener(Object.fromEntries(Object.entries(values).map(([ key, value ]) => [ key, { newValue: value } ])), 'local');
						}
					}
				},
				onChanged: { addListener(listener) { storageListeners.push(listener); } }
			}
		}
	});
	context.window.window = context.window;
	vm.runInContext(helperConstantsSource('chatThemeStorageKey'), context);
	vm.runInContext(read('src/content/chatTheme.js'), context, { filename: 'src/content/chatTheme.js' });
	vm.runInContext('TW5.content.chatTheme.create().start()', context);
	return {
		writes,
		cookies: () => documentObject.cookies,
		rootTheme,
		storedTheme: () => storedValues.tw5ChatTheme,
		// Twitch changes the theme class itself; the observer reports it.
		twitchSetsTheme(themeValue) {
			setRootTheme(themeValue);
			for (const callback of observers) callback();
		},
		userInput(type = 'pointerdown') {
			for (const handler of documentListeners[type] || []) handler({});
		},
		advance(milliseconds) { now += milliseconds; }
	};
}

test('the chat frame starts with the saved theme', () => {
	const frame = createChatFrame('dark');
	assert.equal(frame.rootTheme(), 'dark');
});

test('a theme switch the user makes in the player chat is saved', () => {
	const frame = createChatFrame('dark');
	frame.userInput('pointerdown');
	frame.advance(300);
	frame.twitchSetsTheme('light');
	assert.equal(frame.storedTheme(), 'light');
	assert.equal(frame.rootTheme(), 'light', 'the choice is not undone');
	// The cookie means "changed on twitch.tv" and makes the single-stream chat reload.
	assert.deepEqual(frame.cookies(), [], 'only storage is updated');
});

test('a theme switch made with the keyboard is saved too', () => {
	const frame = createChatFrame('light');
	frame.userInput('keydown');
	frame.twitchSetsTheme('dark');
	assert.equal(frame.storedTheme(), 'dark');
});

test('Twitch setting up the chat without user input does not change the saved theme', () => {
	const frame = createChatFrame('dark');
	frame.twitchSetsTheme('light');
	assert.equal(frame.storedTheme(), 'dark');
	assert.deepEqual(frame.writes, []);
	assert.equal(frame.rootTheme(), 'dark', 'the saved theme is applied again');
});

test('an old click does not count as choosing a theme', () => {
	const frame = createChatFrame('dark');
	frame.userInput('pointerdown');
	frame.advance(5000);
	frame.twitchSetsTheme('light');
	assert.equal(frame.storedTheme(), 'dark');
	assert.equal(frame.rootTheme(), 'dark');
});

test('a Twitch chat embedded on another website is left alone', () => {
	const frame = createChatFrame('dark', [ 'https://example.com' ]);
	assert.equal(frame.rootTheme(), 'light', 'the saved theme is not applied');
	frame.userInput('pointerdown');
	frame.twitchSetsTheme('dark');
	frame.twitchSetsTheme('light');
	assert.deepEqual(frame.writes, [], 'nothing is saved');
});

test('a player chat nested deeper inside the player still syncs', () => {
	const frame = createChatFrame('dark', [ 'chrome-extension://player', 'chrome-extension://player' ]);
	assert.equal(frame.rootTheme(), 'dark');
});
