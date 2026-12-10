// Runs the real src/content/chatTheme.js in a fake Twitch chat frame inside the player.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { loadModule } from './kit/modules.mjs';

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

async function createChatFrame(storedTheme, ancestorOrigins = [ 'chrome-extension://player' ]) {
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
					get: key => Promise.resolve(key in storedValues ? { [key]: storedValues[key] } : {}),
					set(values) {
						writes.push(values);
						Object.assign(storedValues, values);
						for (const listener of storageListeners) {
							listener(Object.fromEntries(Object.entries(values).map(([ key, value ]) => [ key, { newValue: value } ])), 'local');
						}
						return Promise.resolve();
					}
				},
				onChanged: { addListener(listener) { storageListeners.push(listener); } }
			}
		}
	});
	context.window.window = context.window;
	(await loadModule(context, 'src/content/chatTheme.js')).createChatTheme().start();
	// The saved theme is read from storage asynchronously, as in Chrome.
	await flushPromises();
	return {
		writes,
		cookies: () => documentObject.cookies,
		rootTheme,
		storedTheme: () => storedValues.tw5ChatTheme,
		// Twitch changes the theme class itself; the observer reports it.
		async twitchSetsTheme(themeValue) {
			setRootTheme(themeValue);
			for (const callback of observers) callback();
			await flushPromises();
		},
		userInput(type = 'pointerdown') {
			for (const handler of documentListeners[type] || []) handler({});
		},
		advance(milliseconds) { now += milliseconds; }
	};
}

function flushPromises() {
	return new Promise(resolve => setImmediate(resolve));
}

test('the chat frame starts with the saved theme', async () => {
	const frame = await createChatFrame('dark');
	assert.equal(frame.rootTheme(), 'dark');
});

test('a theme switch the user makes in the player chat is saved', async () => {
	const frame = await createChatFrame('dark');
	frame.userInput('pointerdown');
	frame.advance(300);
	await frame.twitchSetsTheme('light');
	assert.equal(frame.storedTheme(), 'light');
	assert.equal(frame.rootTheme(), 'light', 'the choice is not undone');
	// The cookie means "changed on twitch.tv" and makes the single-stream chat reload.
	assert.deepEqual(frame.cookies(), [], 'only storage is updated');
});

test('a theme switch made with the keyboard is saved too', async () => {
	const frame = await createChatFrame('light');
	frame.userInput('keydown');
	await frame.twitchSetsTheme('dark');
	assert.equal(frame.storedTheme(), 'dark');
});

test('Twitch setting up the chat without user input does not change the saved theme', async () => {
	const frame = await createChatFrame('dark');
	await frame.twitchSetsTheme('light');
	assert.equal(frame.storedTheme(), 'dark');
	assert.deepEqual(frame.writes, []);
	assert.equal(frame.rootTheme(), 'dark', 'the saved theme is applied again');
});

test('an old click does not count as choosing a theme', async () => {
	const frame = await createChatFrame('dark');
	frame.userInput('pointerdown');
	frame.advance(5000);
	await frame.twitchSetsTheme('light');
	assert.equal(frame.storedTheme(), 'dark');
	assert.equal(frame.rootTheme(), 'dark');
});

test('a Twitch chat embedded on another website is left alone', async () => {
	const frame = await createChatFrame('dark', [ 'https://example.com' ]);
	assert.equal(frame.rootTheme(), 'light', 'the saved theme is not applied');
	frame.userInput('pointerdown');
	await frame.twitchSetsTheme('dark');
	await frame.twitchSetsTheme('light');
	assert.deepEqual(frame.writes, [], 'nothing is saved');
});

test('a player chat nested deeper inside the player still syncs', async () => {
	const frame = await createChatFrame('dark', [ 'chrome-extension://player', 'chrome-extension://player' ]);
	assert.equal(frame.rootTheme(), 'dark');
});
