import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { LOCALES } from './contracts.mjs';
import { read } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';
import { compactHtml, cssText } from './kit/markup.mjs';

class ClassList {
	constructor() { this.values = new Set(); }
	add(...names) { for (const name of names) this.values.add(name); }
	remove(...names) { for (const name of names) this.values.delete(name); }
	contains(name) { return this.values.has(name); }
	toggle(name, force) {
		if (force === void 0) {
			force = !this.values.has(name);
		}
		if (force) {
			this.values.add(name);
		} else {
			this.values.delete(name);
		}
		return force;
	}
}

class FakeStyle {
	constructor() {
		this.properties = {};
	}
	setProperty(name, value) {
		this.properties[name] = String(value);
	}
	getPropertyValue(name) {
		return this.properties[name] || '';
	}
	removeProperty(name) {
		delete this.properties[name];
	}
}

class FakeElement {
	constructor(tagName) {
		this.tagName = tagName.toUpperCase();
		this.nodeType = 1;
		this.children = [];
		this.parentNode = null;
		this.dataset = {};
		this.style = new FakeStyle();
		this.attributes = {};
		this.classList = new ClassList();
		this.listeners = {};
		this.text = '';
		this.title = '';
		this.value = '';
		this.src = '';
		this.hidden = false;
		this.rect = { width: 1000, height: 800, top: 0, left: 0, right: 1000, bottom: 800 };
	}
	get className() { return [ ...this.classList.values ].join(' '); }
	set className(value) { this.classList.values = new Set(String(value).split(/\s+/).filter(Boolean)); }
	get textContent() { return this.text; }
	set textContent(value) { this.text = String(value); }
	appendChild(child) {
		this.children.push(child);
		child.parentNode = this;
		return child;
	}
	insertBefore(child, reference) {
		const index = this.children.indexOf(reference);
		if (index === -1) {
			return this.appendChild(child);
		}
		this.children.splice(index, 0, child);
		child.parentNode = this;
		return child;
	}
	remove() {
		if (this.parentNode) {
			const index = this.parentNode.children.indexOf(this);
			if (index !== -1) {
				this.parentNode.children.splice(index, 1);
			}
		}
	}
	setAttribute(name, value) {
		this.attributes[name] = String(value);
		if (name === 'hidden') {
			this.hidden = true;
		}
	}
	getAttribute(name) {
		return this.attributes[name] === void 0 ? null : this.attributes[name];
	}
	removeAttribute(name) {
		delete this.attributes[name];
		if (name === 'hidden') {
			this.hidden = false;
		}
	}
	addEventListener(type, handler) {
		(this.listeners[type] ||= []).push(handler);
	}
	removeEventListener(type, handler) {
		this.listeners[type] = (this.listeners[type] || []).filter(listener => listener !== handler);
	}
	setPointerCapture(pointerId) { this.capturedPointer = pointerId; }
	fire(type, event = {}) {
		for (const handler of this.listeners[type] || []) {
			handler(event);
		}
	}
	focus() {}
	getBoundingClientRect() {
		return this.rect;
	}
	querySelector(selector) {
		if (selector === 'use') {
			return this.useElement || (this.useElement = new FakeElement('use'));
		}
		return null;
	}
}

class FakeOption {
	constructor(text, value) {
		this.text = text;
		this.value = value;
	}
}

async function createSplitHarness(search = '?channel=alpha,beta,gamma', options = {}) {
	const registry = new Map();
	const makeElement = (tagName, id) => {
		const element = new FakeElement(tagName);
		if (tagName === 'select') {
			element.options = [];
			element.add = option => element.options.push(option);
			Object.defineProperty(element, 'textContent', {
				get() { return ''; },
				set(value) {
					if (value === '') {
						element.options = [];
					}
				}
			});
		}
		if (id) {
			element.id = id;
			registry.set(id, element);
		}
		return element;
	};
	for (const [ tagName, id ] of [
		[ 'div', 'split-view' ], [ 'div', 'split-grid' ], [ 'div', 'split-chat-panel' ],
		[ 'div', 'split-chat-tabs' ], [ 'iframe', 'split-chat' ], [ 'button', 'split-add' ],
		[ 'button', 'split-chat-hide' ],
		[ 'div', 'split-dialog' ], [ 'input', 'split-channel-input' ], [ 'div', 'split-channel-error' ],
		[ 'button', 'split-channel-add' ], [ 'button', 'split-channel-cancel' ],
		[ 'div', 'split-followed' ],
		[ 'button', 'toggle-split' ]
	]) {
		makeElement(tagName, id);
	}
	registry.get('split-view').appendChild(registry.get('split-grid'));
	registry.get('split-view').appendChild(registry.get('split-chat-panel'));
	for (const id of [ 'split-view', 'split-dialog' ]) {
		registry.get(id).hidden = true;
	}
	const body = new FakeElement('body');
	// The stream's own settings button, hidden in split view but still clickable.
	const settingsToggle = { clicks: 0, click() { this.clicks++; } };
	const documentObject = {
		currentScript: void 0,
		body,
		listeners: {},
		createElement(tagName) {
			const element = makeElement(tagName);
			if (tagName === 'iframe') {
				element.contentWindow = {
					posted: [],
					postMessage(message, origin) { this.posted.push({ message, origin }); }
				};
			}
			return element;
		},
		createElementNS(namespace, tagName) { return this.createElement(tagName); },
		getElementById(id) { return registry.get(id) || null; },
		// Tests point at an element to say what is under the pointer.
		pointTarget: null,
		elementFromPoint() { return this.pointTarget; },
		querySelector(selector) { return selector === '[data-window-toggle="settings"]' ? settingsToggle : null; },
		addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); },
		fire(type, event) { for (const handler of this.listeners[type] || []) handler(event); }
	};
	const locationObject = {
		origin: 'chrome-extension://test',
		search,
		href: `chrome-extension://test/player.html${search}`,
		replaced: [],
		replace(url) { this.replaced.push(url); },
		reloads: 0,
		reload() { this.reloads++; }
	};
	let currentUrl = locationObject.href;
	const historyObject = {
		replaceState(state, title, url) { currentUrl = url; }
	};
	const settingsValues = {
		chatPanelWidth: 340,
		splitColumnRatio: .5,
		splitRowRatio: .5,
		splitChatPanelWidth: 340,
		isFullChat: false,
		shouldDimChat: false,
		splitChatHidden: false,
		splitLayout: 'grid',
		splitStripPosition: 'auto',
		splitStripRatio: .24,
		autoHideInterval: 4,
		splitToolbarTipShown: true,
		...options.settingsValues
	};
	const settingsObject = {
		get(key) { return settingsValues[key]; },
		set(key, value) { settingsValues[key] = value; }
	};
	const storedValues = { ...options.storedValues };
	const storageListeners = [];
	const changeStoredValue = (key, value) => {
		const oldValue = storedValues[key];
		storedValues[key] = value;
		for (const listener of storageListeners) {
			listener({ [key]: { oldValue, newValue: value } }, 'local');
		}
	};
	const eventHandlers = new Map();
	const eventsObject = {
		addHandler(name, handler) {
			const handlers = eventHandlers.get(name) || new Set();
			handlers.add(handler);
			eventHandlers.set(name, handlers);
		},
		removeHandler(name, handler) {
			eventHandlers.get(name)?.delete(handler);
		},
		sendEvent(name, data) {
			for (const handler of eventHandlers.get(name) || []) {
				handler(data, name);
			}
		}
	};
	const parentPosted = [];
	// Stands in for src/player/fullscreen.js; tests/fullscreen.test.mjs covers the real one.
	const fullscreenCalls = [];
	const fullscreenObject = {
		delegate: null,
		remoteStates: [],
		enable() { fullscreenCalls.push('enable'); return true; },
		disable() { fullscreenCalls.push('disable'); return true; },
		delegateToParent(request) { this.delegate = request; },
		setRemoteState(isEnabled) { this.remoteStates.push(isEnabled); }
	};
	const windowObject = {
		listeners: {},
		parent: { postMessage(message, origin) { parentPosted.push({ message, origin }); } },
		addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); },
		fire(type, event) { for (const handler of this.listeners[type] || []) handler(event); }
	};
	// Timers run only when a test asks, so hiding after a delay can be checked step by step.
	let timers = [];
	let timerCount = 0;
	const runTimers = () => {
		const due = timers;
		timers = [];
		for (const timer of due) timer.callback();
		return due.map(timer => timer.delay);
	};
	const context = vm.createContext({
		console,
		setTimeout(callback, delay) { timers.push({ id: ++timerCount, callback, delay }); return timerCount; },
		clearTimeout(id) { timers = timers.filter(timer => timer.id !== id); },
		getMessageText: options.getMessageText || (key => key),
		window: windowObject,
		document: documentObject,
		location: locationObject,
		history: historyObject,
		settings: settingsObject,
		events: eventsObject,
		fullscreen: fullscreenObject,
		log: { logOk() {}, logInfo() {}, logError() {} },
		Option: FakeOption,
		URL,
		URLSearchParams,
		ResizeObserver: options.ResizeObserver,
		MutationObserver: options.MutationObserver,
		NodeList: class NodeList {},
		HTMLCollection: class HTMLCollection {},
		navigator: { userAgent: 'Chrome/120', userAgentData: { brands: [], mobile: false } },
		globalIsWorkFinished: false,
		showElement(id, shouldShow) {
			const element = registry.get(id);
			if (shouldShow) {
				element.removeAttribute('hidden');
			} else {
				element.setAttribute('hidden', '');
			}
		},
		chrome: {
			runtime: { getURL: resource => `chrome-extension://test/${resource}`, getManifest: () => ({ version: '1' }) },
			storage: {
				// Like Chrome: the answer comes later, not during the call.
				local: {
					get(key) {
						const values = key in storedValues ? { [key]: storedValues[key] } : {};
						return new Promise(resolve => setImmediate(() => resolve(values)));
					}
				},
				onChanged: { addListener(listener) { storageListeners.push(listener); } }
			}
		}
	});
	if (options.followedLive !== void 0) {
		context.twitch = { getFollowedLive: () => options.followedLive };
	}
	context.globalThis = context;
	const split = (await loadModule(context, 'src/player/split.js')).createSplit();
	const grid = registry.get('split-grid');
	const chatTabs = () => registry.get('split-chat-tabs').children;
	const selectedChat = () => chatTabs().filter(tab => tab.getAttribute('aria-selected') === 'true').map(tab => tab.textContent).join();
	const tiles = () => grid.children.filter(child => child.classList.contains('split-tile') && !child.classList.contains('split-empty'));
	const emptyTiles = () => grid.children.filter(child => child.classList.contains('split-empty'));
	const frameOf = tile => tile.children.find(child => child.tagName === 'IFRAME');
	const audioMessagesFor = tile => frameOf(tile).contentWindow.posted.filter(entry => entry.message.type === 'tw5-split-audio');
	const fireFrameLoad = tile => frameOf(tile).fire('load');
	const sendChildMessage = (tile, data) => windowObject.fire('message', {
		origin: locationObject.origin,
		data,
		source: frameOf(tile).contentWindow
	});
	const removeButtonOf = tile => tile.children.find(child => child.classList.contains('split-tile-remove'));
	const clickRemove = tile => removeButtonOf(tile).fire('click', { stopPropagation() {} });
	const openAddDialog = () => registry.get('split-add').fire('click');
	const confirmAdd = value => {
		registry.get('split-channel-input').value = value;
		registry.get('split-channel-add').fire('click');
	};
	const headerButton = (tile, className) => tile.children
		.find(child => child.classList.contains('split-tile-header'))
		.children.find(child => child.classList.contains(className));
	const findElement = (root, predicate) => {
		for (const child of root.children || []) {
			if (predicate(child)) return child;
			const found = findElement(child, predicate);
			if (found) return found;
		}
		return null;
	};
	const toolbar = () => findElement(grid, child => child.id === 'split-toolbar');
	const toolbarButton = option => findElement(grid, child => child.dataset && child.dataset.splitOption === option);
	const toolbarAction = action => findElement(grid, child => child.dataset && child.dataset.splitAction === action);
	const toolbarGroup = name => findElement(grid, child => child.dataset && child.dataset.splitGroup === name);
	const sendParentMessage = data => windowObject.fire('message', {
		origin: locationObject.origin,
		data,
		source: windowObject.parent
	});
	const messagesFor = (tile, type) => frameOf(tile).contentWindow.posted.filter(entry => entry.message.type === type).map(entry => entry.message);
	return {
		audioMessagesFor,
		body,
		fullscreenCalls,
		fullscreenObject,
		headerButton,
		removeButtonOf,
		toolbar,
		toolbarButton,
		toolbarGroup,
		toolbarAction,
		settingsToggle,
		locationObject,
		frameOf,
		runTimers,
		documentObject,
		messagesFor,
		parentPosted,
		sendParentMessage,
		changeStoredValue,
		chatFrameSrc: () => registry.get('split-chat').src,
		chatTabs,
		selectedChat,
		clickRemove,
		confirmAdd,
		currentUrl: () => currentUrl,
		emptyTiles,
		events: eventsObject,
		fireFrameLoad,
		grid,
		locationObject,
		openAddDialog,
		registry,
		sendChildMessage,
		settingsValues,
		split,
		tiles,
		windowObject
	};
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('split chat uses the saved Twitch dark theme, also after switching streams', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { storedValues: { tw5ChatTheme: 'dark' } });
	harness.settingsValues.isFullChat = true;
	harness.split.startParent([ 'alpha', 'beta' ]);
	await flush();
	assert.match(harness.chatFrameSrc(), /\/popout\/alpha\/chat\?.*darkpopout/);
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-select' });
	assert.match(harness.chatFrameSrc(), /\/popout\/beta\/chat\?.*darkpopout/);
});

test('split chat waits for the theme instead of loading light first', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { storedValues: { tw5ChatTheme: 'dark' } });
	harness.settingsValues.isFullChat = true;
	harness.split.startParent([ 'alpha', 'beta' ]);
	assert.equal(harness.chatFrameSrc(), '', 'no chat before the theme is known');
	await flush();
	assert.match(harness.chatFrameSrc(), /darkpopout/);
});

test('a theme change does not reload the split chat, and the next chat uses it', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { storedValues: { tw5ChatTheme: 'dark' } });
	harness.settingsValues.isFullChat = true;
	harness.split.startParent([ 'alpha', 'beta' ]);
	await flush();
	const darkSrc = harness.chatFrameSrc();
	// The chat frame restyles itself from storage (src/content/chatTheme.js); reloading would lose the chat.
	harness.changeStoredValue('tw5ChatTheme', 'light');
	assert.equal(harness.chatFrameSrc(), darkSrc, 'not reloaded');
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-select' });
	assert.match(harness.chatFrameSrc(), /\/popout\/beta\/chat\?/);
	assert.doesNotMatch(harness.chatFrameSrc(), /darkpopout/);
	harness.changeStoredValue('unrelated', 'x');
	harness.changeStoredValue('tw5ChatTheme', 'dark');
	harness.sendChildMessage(harness.tiles()[0], { type: 'tw5-split-select' });
	assert.match(harness.chatFrameSrc(), /\/popout\/alpha\/chat\?.*darkpopout/);
});

test('split chat is light when no theme was saved', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.settingsValues.isFullChat = true;
	harness.split.startParent([ 'alpha', 'beta' ]);
	await flush();
	assert.match(harness.chatFrameSrc(), /\/popout\/alpha\/chat\?/);
	assert.doesNotMatch(harness.chatFrameSrc(), /darkpopout/);
});

test('split parent renders three streams with an empty cell and default audio', async () => {
	const harness = await createSplitHarness();
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	assert.equal(harness.tiles().length, 3);
	assert.equal(harness.emptyTiles().length, 1);
	assert.ok(harness.grid.classList.contains('split-count-3'));
	assert.deepEqual(harness.tiles().map(tile => tile.dataset.channel), [ 'alpha', 'beta', 'gamma' ]);
	const firstHeader = harness.tiles()[0].children.find(child => child.classList.contains('split-tile-header'));
	assert.deepEqual(firstHeader.children.map(child => child.className), [ 'split-tile-name', 'split-tile-button split-tile-chat' ]);
	assert.deepEqual(harness.chatTabs().map(tab => tab.textContent), [ 'alpha', 'beta', 'gamma' ]);
	assert.equal(harness.selectedChat(), 'alpha');
	assert.ok(harness.tiles()[0].classList.contains('tile-selected'));
	for (const tile of harness.tiles()) {
		harness.fireFrameLoad(tile);
	}
	assert.equal(harness.audioMessagesFor(harness.tiles()[0]).at(-1).message.muted, false);
	assert.equal(harness.audioMessagesFor(harness.tiles()[1]).at(-1).message.muted, true);
	assert.equal(harness.audioMessagesFor(harness.tiles()[2]).at(-1).message.muted, true);
});

test('split children select their tile and request per-tile mute changes', async () => {
	const harness = await createSplitHarness();
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	for (const tile of harness.tiles()) {
		harness.fireFrameLoad(tile);
	}
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-select' });
	assert.equal(harness.selectedChat(), 'beta');
	assert.ok(harness.tiles()[1].classList.contains('tile-selected'));
	assert.ok(!harness.tiles()[0].classList.contains('tile-selected'));
	assert.equal(harness.audioMessagesFor(harness.tiles()[1]).at(-1).message.muted, true, 'selection does not change audio');
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-mute', muted: false });
	assert.equal(harness.audioMessagesFor(harness.tiles()[1]).at(-1).message.muted, false);
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-mute', muted: true });
	assert.equal(harness.audioMessagesFor(harness.tiles()[1]).at(-1).message.muted, true);
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-mute' });
	assert.equal(harness.audioMessagesFor(harness.tiles()[1]).at(-1).message.muted, false, 'toggle uses tile state');
});

test('split raids replace only the selected tile', async () => {
	const harness = await createSplitHarness();
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-select' });
	harness.split.handleRaid('alpha');
	assert.deepEqual(harness.tiles().map(tile => tile.dataset.channel), [ 'alpha', 'beta', 'gamma' ], 'existing channel is ignored');
	harness.split.handleRaid('ALPHA');
	assert.deepEqual(harness.tiles().map(tile => tile.dataset.channel), [ 'alpha', 'beta', 'gamma' ], 'existing channel is matched case-insensitively');
	harness.split.handleRaid('@Delta');
	assert.deepEqual(harness.tiles().map(tile => tile.dataset.channel), [ 'alpha', 'delta', 'gamma' ]);
	assert.equal(harness.selectedChat(), 'delta');
	assert.deepEqual(harness.chatTabs().map(tab => tab.textContent), [ 'alpha', 'delta', 'gamma' ]);
	assert.ok(harness.currentUrl().endsWith('alpha,delta,gamma'));
});

test('split tiles can be added and removed live', async () => {
	const harness = await createSplitHarness();
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	harness.openAddDialog();
	harness.confirmAdd('delta');
	assert.equal(harness.tiles().length, 4);
	assert.equal(harness.emptyTiles().length, 0);
	assert.ok(harness.grid.classList.contains('split-count-4'));
	assert.ok(harness.currentUrl().endsWith('alpha,beta,gamma,delta'));
	harness.openAddDialog();
	harness.confirmAdd('epsilon');
	assert.equal(harness.tiles().length, 4, 'hard cap keeps four streams');
	assert.equal(harness.registry.get('split-channel-error').textContent, 'F1606');
	harness.clickRemove(harness.tiles()[3]);
	assert.equal(harness.tiles().length, 3);
	assert.equal(harness.emptyTiles().length, 1);
	harness.clickRemove(harness.tiles()[2]);
	assert.equal(harness.tiles().length, 2);
	assert.ok(harness.grid.classList.contains('split-count-2'));
	assert.ok(harness.currentUrl().endsWith('alpha,beta'));
	harness.clickRemove(harness.tiles()[0]);
	assert.equal(harness.locationObject.replaced.length, 1);
	assert.ok(harness.locationObject.replaced[0].includes('player.html?channel=beta'));
});

test('split button opens the inline dialog and joins channels in single mode', async () => {
	const harness = await createSplitHarness('?channel=alpha');
	harness.split.start();
	assert.ok(harness.registry.get('split-dialog').hidden);
	harness.registry.get('toggle-split').fire('click');
	assert.ok(!harness.registry.get('split-dialog').hidden);
	harness.confirmAdd('');
	assert.equal(harness.registry.get('split-channel-error').textContent, 'F1609');
	assert.equal(harness.locationObject.href, 'chrome-extension://test/player.html?channel=alpha');
	harness.confirmAdd('beta,gamma');
	assert.equal(harness.locationObject.href, 'chrome-extension://test/player.html?channel=alpha,beta,gamma');
});

test('split dividers resize panes and chat, persist sizes, and reset', async () => {
	const harness = await createSplitHarness();
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	const columnDivider = harness.grid.children.find(child => child.id === 'split-divider-column');
	const rowDivider = harness.grid.children.find(child => child.id === 'split-divider-row');
	const chatDivider = harness.registry.get('split-view').children.find(child => child.id === 'split-chat-divider');
	assert.ok(columnDivider);
	assert.ok(rowDivider);
	assert.ok(chatDivider);
	assert.equal(harness.grid.style.getPropertyValue('--split-column'), '50%');
	assert.equal(harness.grid.style.getPropertyValue('--split-row'), '50%');
	assert.equal(harness.registry.get('split-chat-panel').style.flexBasis, '340px');
	assert.equal(columnDivider.getAttribute('data-drag-handle'), 'split-divider-column');
	assert.equal(chatDivider.getAttribute('data-drag-handle'), 'split-chat-divider');

	harness.events.sendEvent('drag-handle-dragging-split-divider-column', { step: 1, hasXChanged: false, deltaX: 0 });
	harness.events.sendEvent('drag-handle-dragging-split-divider-column', { step: 2, hasXChanged: true, deltaX: 200 });
	assert.equal(harness.grid.style.getPropertyValue('--split-column'), '70%');
	harness.events.sendEvent('drag-handle-dragging-split-divider-column', { step: 3 });
	assert.equal(harness.settingsValues.splitColumnRatio, .7);

	harness.events.sendEvent('drag-handle-dragging-split-divider-row', { step: 1, hasYChanged: false, deltaY: 0 });
	harness.events.sendEvent('drag-handle-dragging-split-divider-row', { step: 2, hasYChanged: true, deltaY: 120 });
	assert.equal(harness.grid.style.getPropertyValue('--split-row'), '65%');
	harness.events.sendEvent('drag-handle-dragging-split-divider-row', { step: 3 });
	assert.equal(harness.settingsValues.splitRowRatio, .65);

	harness.registry.get('split-chat-panel').rect.width = 340;
	harness.events.sendEvent('drag-handle-dragging-split-chat-divider', { step: 1, hasXChanged: false, deltaX: 0 });
	harness.events.sendEvent('drag-handle-dragging-split-chat-divider', { step: 2, hasXChanged: true, deltaX: -100 });
	assert.equal(harness.registry.get('split-chat-panel').style.flexBasis, '440px');
	harness.events.sendEvent('drag-handle-dragging-split-chat-divider', { step: 3 });
	assert.equal(harness.settingsValues.splitChatPanelWidth, 440);

	columnDivider.fire('dblclick');
	assert.equal(harness.grid.style.getPropertyValue('--split-column'), '50%');
	assert.equal(harness.settingsValues.splitColumnRatio, .5);
	let prevented = false;
	columnDivider.fire('keydown', {
		key: 'ArrowRight',
		shiftKey: false,
		preventDefault() { prevented = true; },
		stopPropagation() {}
	});
	assert.ok(prevented);
	assert.equal(harness.grid.style.getPropertyValue('--split-column'), '52%');
});

test('split row divider is only available for three or four streams', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const rowDivider = harness.grid.children.find(child => child.id === 'split-divider-row');
	assert.ok(rowDivider);
	assert.equal(rowDivider.hidden, true);
	harness.openAddDialog();
	harness.confirmAdd('gamma');
	assert.equal(rowDivider.hidden, false);
});

test('split dividers tolerate a missing optional tooltip message', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', {
		getMessageText(key) {
			if (key === 'A1611') {
				throw new Error(`No text found for ${key}`);
			}
			return key;
		}
	});
	assert.doesNotThrow(() => harness.split.startParent([ 'alpha', 'beta' ]));
	const columnDivider = harness.grid.children.find(child => child.id === 'split-divider-column');
	assert.ok(columnDivider);
	assert.equal(columnDivider.title, '');
	assert.equal(columnDivider.getAttribute('aria-label'), null);
});

// Returns the markup inside the <div> with the given id, by matching its closing tag.
function divContent(htmlText, id) {
	const start = htmlText.search(new RegExp(`<div id=${id}[\s>]`));
	assert.notEqual(start, -1, `#${id} not found`);
	const tagPattern = /<div[\s>]|<\/div>/g;
	tagPattern.lastIndex = start;
	let depth = 0;
	for (let match; (match = tagPattern.exec(htmlText)) !== null;) {
		depth += match[0] === '</div>' ? -1 : 1;
		if (depth === 0) {
			return htmlText.slice(start, match.index);
		}
	}
	assert.fail(`#${id} is not closed`);
}

test('the add-stream dialog is inside the fullscreen element, so it shows in fullscreen', async () => {
	const playerHtml = compactHtml('player.html');
	assert.match(read('src/player/fullscreen.js'), /return element\('player-and-chat'\);/);
	assert.match(divContent(playerHtml, 'player-and-chat'), /<div id=split-dialog[\s>]/);
	assert.equal(playerHtml.match(/id=split-dialog[\s>]/g).length, 1);
});

test('a split stream sends its fullscreen requests to the split view', async () => {
	const harness = await createSplitHarness('?channel=alpha&splitChild=1');
	harness.split.startChild(() => {});
	assert.equal(typeof harness.fullscreenObject.delegate, 'function', 'fullscreen is handed to the split view');
	harness.fullscreenObject.delegate(true);
	harness.fullscreenObject.delegate(false);
	const requests = harness.parentPosted.filter(entry => entry.message.type === 'tw5-split-fullscreen');
	assert.deepEqual(requests.map(entry => entry.message.enabled), [ true, false ]);
	assert.ok(requests.every(entry => entry.origin === 'chrome-extension://test'));
});

test('a split stream follows the fullscreen state the split view reports', async () => {
	const harness = await createSplitHarness('?channel=alpha&splitChild=1');
	harness.split.startChild(() => {});
	harness.sendParentMessage({ type: 'tw5-split-fullscreen-state', enabled: true });
	harness.sendParentMessage({ type: 'tw5-split-fullscreen-state', enabled: false });
	assert.deepEqual(harness.fullscreenObject.remoteStates, [ true, false ]);
	harness.windowObject.fire('message', { origin: 'https://evil.test', data: { type: 'tw5-split-fullscreen-state', enabled: true } });
	assert.deepEqual(harness.fullscreenObject.remoteStates, [ true, false ], 'other origins are ignored');
});

test('the split view goes fullscreen when a stream asks, and tells every stream', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-fullscreen', enabled: true });
	assert.deepEqual(harness.fullscreenCalls, [ 'enable' ]);
	harness.events.sendEvent('fullscreen-mode-changed', true);
	for (const tile of harness.tiles()) {
		assert.deepEqual({ ...harness.messagesFor(tile, 'tw5-split-fullscreen-state').at(-1) }, { type: 'tw5-split-fullscreen-state', enabled: true });
	}
	harness.sendChildMessage(harness.tiles()[2], { type: 'tw5-split-fullscreen', enabled: false });
	assert.deepEqual(harness.fullscreenCalls, [ 'enable', 'disable' ]);
	harness.events.sendEvent('fullscreen-mode-changed', false);
	assert.equal(harness.messagesFor(harness.tiles()[0], 'tw5-split-fullscreen-state').at(-1).enabled, false);
});

test('a reloaded split stream gets the current fullscreen state', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	harness.events.sendEvent('fullscreen-mode-changed', true);
	harness.sendChildMessage(harness.tiles()[0], { type: 'tw5-split-ready' });
	assert.deepEqual(harness.messagesFor(harness.tiles()[0], 'tw5-split-fullscreen-state').map(message => message.enabled), [ true, true ]);
});

test('the split chat can be hidden from its header and stays hidden in settings', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { storedValues: { tw5ChatTheme: 'dark' } });
	harness.split.startParent([ 'alpha', 'beta' ]);
	await flush();
	const chatSrc = harness.chatFrameSrc();
	assert.ok(!harness.body.classList.contains('split-chat-hidden'));
	harness.registry.get('split-chat-hide').fire('click');
	assert.ok(harness.body.classList.contains('split-chat-hidden'));
	assert.equal(harness.settingsValues.splitChatHidden, true);
	assert.equal(harness.chatFrameSrc(), chatSrc, 'the chat stays loaded while hidden');
});

test('each stream has a button that shows the hidden chat with that stream selected', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { settingsValues: { splitChatHidden: true } });
	harness.split.startParent([ 'alpha', 'beta' ]);
	await flush();
	assert.ok(harness.body.classList.contains('split-chat-hidden'), 'restored from the setting');
	const showButton = harness.headerButton(harness.tiles()[1], 'split-tile-chat');
	assert.ok(showButton, 'show-chat button in the stream header');
	showButton.fire('click', { stopPropagation() {} });
	harness.tiles()[1].fire('click');
	assert.ok(!harness.body.classList.contains('split-chat-hidden'));
	assert.equal(harness.settingsValues.splitChatHidden, false);
	assert.equal(harness.selectedChat(), 'beta');
});

test('the show-chat buttons only appear while the split chat is hidden', async () => {
	const css = cssText('player.css');
	assert.match(css, /\.split-tile-chat\{[^}]*display:none/);
	assert.match(css, /\.split-chat-hidden \.split-tile-chat\{[^}]*display:flex/);
	assert.match(css, /\.split-chat-hidden #split-chat-panel,\.split-chat-hidden #split-chat-divider\{display:none\}/);
	assert.match(compactHtml('player.html'), /<button id=split-chat-hide [^>]*data-i18n=\^A\d{4}>/);
});

test('the close button sits on the stream itself, not in the header that hides', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	for (const tile of harness.tiles()) {
		const removeButton = harness.removeButtonOf(tile);
		assert.ok(removeButton, 'close button is a direct child of the tile');
		assert.equal(harness.headerButton(tile, 'split-tile-remove'), undefined, 'not inside the header');
		assert.equal(removeButton.title, 'A1617');
		assert.equal(removeButton.getAttribute('aria-label'), 'A1617');
	}
	const css = cssText('player.css');
	assert.match(css, /\.split-tile-remove\{position:absolute;[^}]*opacity:\.6/, 'visible without hovering');
	assert.match(css, /\.split-tile:hover \.split-tile-remove[^{]*\{opacity:1\}/);
});

test('closing a stream does not select it first', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	let isPropagationStopped = false;
	harness.removeButtonOf(harness.tiles()[2]).fire('click', { stopPropagation() { isPropagationStopped = true; } });
	assert.ok(isPropagationStopped);
	assert.deepEqual(harness.tiles().map(tile => tile.dataset.channel), [ 'alpha', 'beta' ]);
	assert.equal(harness.selectedChat(), 'alpha', 'the selected stream did not change');
});

test('the stream name explains that clicking a stream shows its chat', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const nameElement = harness.tiles()[0].children
		.find(child => child.classList.contains('split-tile-header'))
		.children.find(child => child.classList.contains('split-tile-name'));
	assert.equal(nameElement.title, 'A1616');
});

test('split header buttons keep a white icon on hover, readable on the selection colour', async () => {
	const css = cssText('player.css');
	// Beats `.clickable:not(:disabled):not(select):hover`, which tints the icon with the selection colour.
	assert.match(css, /#split-chat-header \.split-header-button:hover\{[^}]*color:#fff!important/);
	assert.match(css, /\.split-header-button:hover\{background:rgb\(var\(--selection-color,145,71,255\)\)!important\}/);
});

test('the empty cell fills its space with a centred plus and no dashed border', async () => {
	const rule = /\.split-empty\{([^}]*)\}/.exec(cssText('player.css'));
	assert.ok(rule, '.split-empty rule exists');
	// The global button rule sets a fixed height, which put the plus at the top of the cell.
	assert.match(rule[1], /height:auto/);
	assert.match(rule[1], /align-self:stretch/);
	assert.match(rule[1], /align-items:center;justify-content:center/);
	assert.doesNotMatch(cssText('player.css'), /\.split-empty[^{]*\{[^}]*dashed/);
});

const mainTiles = harness => harness.tiles().filter(tile => tile.classList.contains('tile-main'));

test('focus layout is restored from the setting with the selected stream as the main one', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	assert.ok(harness.grid.classList.contains('split-layout-focus'));
	assert.deepEqual(mainTiles(harness).map(tile => tile.dataset.channel), [ 'alpha' ]);
});

test('the toolbar switches between grid and focus without moving or reloading streams', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	const order = harness.grid.children.slice();
	const sources = harness.tiles().map(tile => tile.children.find(child => child.tagName === 'IFRAME').src);
	assert.ok(!harness.grid.classList.contains('split-layout-focus'), 'grid by default');
	assert.equal(harness.toolbarButton('grid').getAttribute('aria-pressed'), 'true');
	assert.equal(harness.toolbarButton('focus').getAttribute('aria-pressed'), 'false');
	for (const option of [ 'grid', 'focus' ]) {
		assert.equal(harness.toolbarButton(option).textContent, '', 'an icon, no text');
		assert.ok(harness.toolbarButton(option).children.some(child => child.tagName.toLowerCase() === 'svg'), `${option} has an icon`);
	}
	assert.equal(harness.toolbarButton('grid').title, 'A1619');
	assert.equal(harness.toolbarButton('focus').title, 'A1618');
	assert.equal(harness.toolbarButton('focus').getAttribute('aria-label'), 'A1618', 'named for screen readers');
	harness.toolbarButton('focus').fire('click');
	assert.ok(harness.grid.classList.contains('split-layout-focus'));
	assert.equal(harness.settingsValues.splitLayout, 'focus');
	assert.equal(mainTiles(harness).length, 1);
	assert.equal(harness.toolbarButton('focus').getAttribute('aria-pressed'), 'true');
	harness.toolbarButton('focus').fire('click');
	assert.ok(harness.grid.classList.contains('split-layout-focus'), 'pressing the current layout keeps it');
	harness.toolbarButton('grid').fire('click');
	assert.ok(!harness.grid.classList.contains('split-layout-focus'));
	assert.equal(harness.settingsValues.splitLayout, 'grid');
	assert.equal(mainTiles(harness).length, 0);
	assert.deepEqual(harness.grid.children, order, 'streams were not moved in the page');
	assert.deepEqual(harness.tiles().map(tile => tile.children.find(child => child.tagName === 'IFRAME').src), sources);
});

test('focus layout CSS places the main stream large and the others in a strip', async () => {
	const css = cssText('player.css');
	assert.match(css, /#split-grid\.split-layout-focus \.tile-main\{[^}]*grid-(row|column):1\/-1/);
	assert.match(css, /#split-grid\.split-layout-focus \.split-empty,#split-grid\.split-layout-focus \.split-divider-column,#split-grid\.split-layout-focus \.split-divider-row\{display:none\}/);
	assert.match(read('src/shared/settings.js'), /splitLayout: setting\.createEnum\('grid', \[ 'grid', 'focus' \]\)/);
});

const isMuted = (harness, tile) => harness.audioMessagesFor(tile).at(-1).message.muted;

test('in focus, clicking a small stream makes it the main one, with its audio, without reloading or muting the old one', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	for (const tile of harness.tiles()) {
		harness.fireFrameLoad(tile);
	}
	const order = harness.grid.children.slice();
	const sources = harness.tiles().map(tile => tile.children.find(child => child.tagName === 'IFRAME').src);
	harness.sendChildMessage(harness.tiles()[2], { type: 'tw5-split-select' });
	assert.deepEqual(mainTiles(harness).map(tile => tile.dataset.channel), [ 'gamma' ]);
	assert.equal(harness.selectedChat(), 'gamma', 'its chat shows');
	assert.deepEqual(harness.tiles().map(tile => isMuted(harness, tile)), [ false, true, false ], 'the old main stream keeps its sound');
	assert.deepEqual(harness.grid.children, order);
	assert.deepEqual(harness.tiles().map(tile => tile.children.find(child => child.tagName === 'IFRAME').src), sources);
});

test('switching to focus unmutes the selected stream and keeps the others', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	for (const tile of harness.tiles()) {
		harness.fireFrameLoad(tile);
	}
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-select' });
	assert.equal(isMuted(harness, harness.tiles()[1]), true, 'grid: selecting does not change audio');
	harness.toolbarButton('focus').fire('click');
	assert.deepEqual(harness.tiles().map(tile => isMuted(harness, tile)), [ false, false, true ]);
});

test('a small stream can still be unmuted on its own in focus', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	for (const tile of harness.tiles()) {
		harness.fireFrameLoad(tile);
	}
	harness.sendChildMessage(harness.tiles()[2], { type: 'tw5-split-mute', muted: false });
	assert.deepEqual(harness.tiles().map(tile => isMuted(harness, tile)), [ false, true, false ]);
	assert.deepEqual(mainTiles(harness).map(tile => tile.dataset.channel), [ 'alpha' ], 'unmuting does not change the main stream');
});

test('closing the main stream in focus makes another the main one, with its audio', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	for (const tile of harness.tiles()) {
		harness.fireFrameLoad(tile);
	}
	harness.clickRemove(harness.tiles()[0]);
	assert.equal(mainTiles(harness).length, 1);
	const main = mainTiles(harness)[0];
	assert.equal(isMuted(harness, main), false);
});

test('a stream says when a click was on its controls', async () => {
	const harness = await createSplitHarness('?channel=alpha&splitChild=1');
	harness.split.startChild(() => {});
	const selects = () => harness.parentPosted.filter(entry => entry.message.type === 'tw5-split-select').map(entry => entry.message.fromControls);
	harness.documentObject.fire('pointerdown', { target: { closest: selector => selector === '.panel' ? {} : null } });
	harness.documentObject.fire('pointerdown', { target: { closest: () => null } });
	assert.deepEqual(selects(), [ true, false ]);
});

test('the focus that follows a click on a stream is not reported again', async () => {
	const harness = await createSplitHarness('?channel=alpha&splitChild=1');
	harness.split.startChild(() => {});
	const selects = () => harness.parentPosted.filter(entry => entry.message.type === 'tw5-split-select').map(entry => entry.message.fromControls);
	harness.documentObject.fire('pointerdown', { target: { closest: selector => selector === '.panel' ? {} : null } });
	harness.windowObject.fire('focus', {});
	assert.deepEqual(selects(), [ true ], 'the click already said where it was');
	harness.runTimers();
	harness.windowObject.fire('focus', {});
	assert.deepEqual(selects(), [ true, false ], 'focus from the keyboard still selects');
});

test('in focus, using a small stream\'s controls does not make it the main one', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	for (const tile of harness.tiles()) {
		harness.fireFrameLoad(tile);
	}
	harness.sendChildMessage(harness.tiles()[2], { type: 'tw5-split-select', fromControls: true });
	harness.sendChildMessage(harness.tiles()[2], { type: 'tw5-split-mute', muted: false });
	assert.deepEqual(mainTiles(harness).map(tile => tile.dataset.channel), [ 'alpha' ]);
	assert.deepEqual(harness.tiles().map(tile => isMuted(harness, tile)), [ false, true, false ], 'both keep their sound');
});

test('in grid, using a stream\'s controls still shows its chat', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-select', fromControls: true });
	assert.equal(harness.selectedChat(), 'beta');
});

test('in focus, streams playing together keep their sound when the main one changes', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	for (const tile of harness.tiles()) {
		harness.fireFrameLoad(tile);
	}
	harness.sendChildMessage(harness.tiles()[1], { type: 'tw5-split-mute', muted: false });
	harness.sendChildMessage(harness.tiles()[2], { type: 'tw5-split-select' });
	assert.deepEqual(mainTiles(harness).map(tile => tile.dataset.channel), [ 'gamma' ]);
	assert.deepEqual(harness.tiles().map(tile => isMuted(harness, tile)), [ false, false, false ], 'the new main joins in');
});

const stripSide = harness => harness.grid.classList.contains('split-strip-side') ? 'side' : harness.grid.classList.contains('split-strip-bottom') ? 'bottom' : '';

test('auto puts the small streams beside on wide windows and below on tall ones', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' } });
	harness.grid.rect = { ...harness.grid.rect, width: 1600, height: 800 };
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	assert.equal(stripSide(harness), 'side');
	harness.grid.rect = { ...harness.grid.rect, width: 900, height: 900 };
	harness.windowObject.fire('resize', {});
	assert.equal(stripSide(harness), 'bottom');
});

test('the toolbar position choices show only in focus and pick auto, side or bottom', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.grid.rect = { ...harness.grid.rect, width: 1600, height: 800 };
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	assert.equal(harness.toolbarGroup('strip').hidden, true, 'hidden in the grid layout');
	harness.toolbarButton('focus').fire('click');
	assert.equal(harness.toolbarGroup('strip').hidden, false);
	const pressed = () => [ 'auto', 'side', 'bottom' ].filter(option => harness.toolbarButton(option).getAttribute('aria-pressed') === 'true');
	assert.deepEqual(pressed(), [ 'auto' ]);
	assert.deepEqual([ 'auto', 'side', 'bottom' ].map(option => harness.toolbarButton(option).title), [ 'A1620', 'A1621', 'A1622' ]);
	assert.deepEqual([ 'auto', 'side', 'bottom' ].map(option => harness.toolbarButton(option).getAttribute('aria-label')), [ 'A1620', 'A1621', 'A1622' ]);
	assert.ok([ 'auto', 'side', 'bottom' ].every(option => harness.toolbarButton(option).children.some(child => child.tagName.toLowerCase() === 'svg')), 'icons');
	harness.toolbarButton('bottom').fire('click');
	assert.equal(harness.settingsValues.splitStripPosition, 'bottom');
	assert.deepEqual(pressed(), [ 'bottom' ]);
	assert.equal(stripSide(harness), 'bottom', 'forced even on a wide window');
	harness.toolbarButton('side').fire('click');
	assert.equal(stripSide(harness), 'side');
	harness.toolbarButton('auto').fire('click');
	assert.equal(harness.settingsValues.splitStripPosition, 'auto');
	assert.equal(stripSide(harness), 'side');
});

test('the layout toolbar sits on the split area, not in the chat header', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	assert.ok(harness.toolbar(), 'toolbar inside the split area');
	assert.equal(harness.toolbar().getAttribute('role'), 'toolbar');
	assert.doesNotMatch(compactHtml('player.html'), /id=split-layout|id=split-strip/, 'the old header buttons are gone');
	const css = cssText('player.css');
	assert.match(css, /#split-toolbar\{position:absolute;[^}]*left:50%/);
	assert.match(css, /#split-toolbar\{[^}]*bottom:2\.75rem/, 'at the bottom, above the stream controls');
	assert.doesNotMatch(css, /#split-toolbar\{[^}]*top:/);
});

test('focus layout CSS has a bottom strip', async () => {
	const css = cssText('player.css');
	assert.match(css, /#split-grid\.split-layout-focus\.split-strip-bottom \.tile-main\{grid-column:1\/-1;grid-row:1\}/);
	assert.match(css, /#split-grid\.split-layout-focus\.split-strip-bottom \.split-tile:not\(\.tile-main\)\{grid-column:auto;grid-row:2\}/);
	assert.match(read('src/shared/settings.js'), /splitStripPosition: setting\.createEnum\('auto', \[ 'auto', 'side', 'bottom' \]\)/);
});

test('auto also follows the split area when the chat is hidden or resized', async () => {
	const observed = [];
	class ResizeObserver {
		constructor(callback) { this.callback = callback; }
		observe(target) { observed.push({ target, callback: this.callback }); }
	}
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' }, ResizeObserver });
	harness.grid.rect = { ...harness.grid.rect, width: 1100, height: 800 };
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	assert.equal(stripSide(harness), 'bottom');
	const gridObserver = observed.find(entry => entry.target === harness.grid);
	assert.ok(gridObserver, 'the split area is observed');
	harness.grid.rect = { ...harness.grid.rect, width: 1440, height: 800 };
	gridObserver.callback([]);
	assert.equal(stripSide(harness), 'side');
});

const stripDivider = harness => harness.grid.children.find(child => child.id === 'split-divider-strip');
const stripSize = harness => harness.grid.style.getPropertyValue('--split-strip');
const dragStrip = (harness, delta) => {
	harness.events.sendEvent('drag-handle-dragging-split-divider-strip', { step: 1 });
	harness.events.sendEvent('drag-handle-dragging-split-divider-strip', { step: 2, hasXChanged: 'deltaX' in delta, hasYChanged: 'deltaY' in delta, deltaX: 0, deltaY: 0, ...delta });
	harness.events.sendEvent('drag-handle-dragging-split-divider-strip', { step: 3 });
};

test('the strip divider resizes a side strip and remembers it', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus', splitStripPosition: 'side' } });
	harness.grid.rect = { ...harness.grid.rect, width: 1600, height: 800 };
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	assert.ok(stripDivider(harness), 'divider in the split area');
	assert.equal(stripDivider(harness).getAttribute('aria-orientation'), 'vertical');
	assert.equal(stripSize(harness), '24%');
	dragStrip(harness, { deltaX: -160 });
	assert.equal(stripSize(harness), '34%', 'dragging left widens the strip');
	assert.equal(harness.settingsValues.splitStripRatio, .34);
	dragStrip(harness, { deltaX: -1600 });
	assert.equal(harness.settingsValues.splitStripRatio, .45, 'limited so the main stream stays the largest');
});

test('the strip divider resizes a bottom strip', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus', splitStripPosition: 'bottom' } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	assert.equal(stripDivider(harness).getAttribute('aria-orientation'), 'horizontal');
	dragStrip(harness, { deltaY: 80 });
	assert.equal(harness.settingsValues.splitStripRatio, .14, 'dragging down shrinks the strip');
	dragStrip(harness, { deltaY: 800 });
	assert.equal(harness.settingsValues.splitStripRatio, .1);
});

test('the strip size is restored, reset by double-click and Home, and changed with arrow keys', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus', splitStripPosition: 'side', splitStripRatio: .3 } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	assert.equal(stripSize(harness), '30%');
	const keydown = key => stripDivider(harness).fire('keydown', { key, preventDefault() {}, stopPropagation() {} });
	keydown('ArrowLeft');
	assert.equal(harness.settingsValues.splitStripRatio, .32);
	keydown('ArrowRight');
	keydown('ArrowRight');
	assert.equal(harness.settingsValues.splitStripRatio, .28);
	stripDivider(harness).fire('dblclick');
	assert.equal(harness.settingsValues.splitStripRatio, .24);
	keydown('ArrowLeft');
	keydown('Home');
	assert.equal(harness.settingsValues.splitStripRatio, .24);
});

test('the strip divider only shows in focus, on the edge of the strip', async () => {
	const css = cssText('player.css');
	assert.match(css, /\.split-divider-strip\{display:none/);
	assert.match(css, /#split-grid\.split-layout-focus \.split-divider-strip\{display:block\}/);
	assert.match(css, /#split-grid\.split-strip-side \.split-divider-strip\{[^}]*left:calc\(100% - var\(--split-strip,24%\)/);
	assert.match(css, /#split-grid\.split-strip-bottom \.split-divider-strip\{[^}]*top:calc\(100% - var\(--split-strip,24%\)/);
	assert.match(read('src/shared/settings.js'), /splitStripRatio: setting\.createRange\(\.24, \.1, \.45\)/);
});

const isToolbarShown = harness => !harness.toolbar().classList.contains('split-toolbar-idle');

const controls = (harness, tile, visible) => harness.sendChildMessage(tile, { type: 'tw5-split-controls', visible });

test('the toolbar shows exactly while a stream shows its controls', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const [ alpha, beta ] = harness.tiles();
	assert.equal(isToolbarShown(harness), false, 'nothing shown yet');
	controls(harness, beta, true);
	assert.equal(isToolbarShown(harness), true);
	controls(harness, alpha, true);
	controls(harness, beta, false);
	assert.equal(isToolbarShown(harness), true, 'another stream still shows its controls');
	controls(harness, alpha, false);
	assert.equal(isToolbarShown(harness), false, 'hidden at once, no extra delay');
	assert.deepEqual(harness.runTimers(), []);
	assert.match(cssText('player.css'), /#split-toolbar\.split-toolbar-idle\{opacity:0;pointer-events:none\}/);
});

test('closing a stream whose controls show does not leave the toolbar up', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	controls(harness, harness.tiles()[2], true);
	harness.clickRemove(harness.tiles()[2]);
	assert.equal(isToolbarShown(harness), false);
});

test('moving over the split area outside the streams shows the toolbar for the auto-hide delay', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	harness.grid.fire('pointermove', {});
	assert.equal(isToolbarShown(harness), true);
	assert.deepEqual(harness.runTimers(), [ 4000 ]);
	assert.equal(isToolbarShown(harness), false);
});

test('the toolbar stays while the mouse or keyboard focus is on it', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const [ alpha ] = harness.tiles();
	controls(harness, alpha, true);
	harness.toolbar().fire('pointerenter', {});
	controls(harness, alpha, false);
	assert.equal(isToolbarShown(harness), true, 'hovered, even after the stream hid its controls');
	harness.toolbar().fire('pointerleave', {});
	assert.equal(isToolbarShown(harness), false);
	harness.toolbar().fire('focusin', {});
	assert.equal(isToolbarShown(harness), true, 'focused with the keyboard');
	harness.toolbar().fire('focusout', {});
	assert.equal(isToolbarShown(harness), false);
});

test('a stream reports when its controls show and hide', async () => {
	let observer = null;
	class MutationObserver {
		constructor(callback) { this.callback = callback; }
		observe(target, options) { observer = { target, options, callback: this.callback }; }
	}
	const harness = await createSplitHarness('?channel=alpha&splitChild=1', { MutationObserver });
	harness.split.startChild(() => {});
	const reports = () => harness.parentPosted.filter(entry => entry.message.type === 'tw5-split-controls').map(entry => entry.message.visible);
	assert.equal(observer.target, harness.body);
	assert.deepEqual([ ...observer.options.attributeFilter ], [ 'class', 'data-window-opened', 'data-state' ]);
	assert.deepEqual(reports(), [ true ], 'shown when the stream starts');
	harness.body.classList.add('auto-hide');
	observer.callback([]);
	observer.callback([]);
	assert.deepEqual(reports(), [ true, false ], 'only changes are reported');
	harness.body.classList.remove('auto-hide');
	observer.callback([]);
	assert.deepEqual(reports(), [ true, false, true ]);
	assert.equal(harness.parentPosted.at(-1).origin, 'chrome-extension://test');
});

test('the toolbar fullscreen button covers the whole split view', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const button = harness.toolbarAction('fullscreen');
	assert.ok(button, 'fullscreen button on the toolbar');
	assert.equal(button.title, 'A0511');
	assert.equal(button.getAttribute('aria-label'), 'A0511');
	assert.ok(button.children.some(child => child.tagName.toLowerCase() === 'svg'));
	assert.equal(button.getAttribute('aria-pressed'), 'false');
	button.fire('click');
	assert.deepEqual(harness.fullscreenCalls, [ 'enable' ]);
	harness.events.sendEvent('fullscreen-mode-changed', true);
	assert.equal(button.getAttribute('aria-pressed'), 'true');
	button.fire('click');
	assert.deepEqual(harness.fullscreenCalls, [ 'enable', 'disable' ]);
});

test('streams in split view do not show their own fullscreen button', async () => {
	assert.match(cssText('player.css'), /\.split-child #toggle-fullscreen\{display:none\}/);
});

const openSettingsMessages = (harness, tile) => harness.frameOf(tile).contentWindow.posted.filter(entry => entry.message.type === 'tw5-split-open-settings');

test('the toolbar settings button opens the settings of the selected stream', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	const button = harness.toolbarAction('settings');
	assert.ok(button, 'settings button on the toolbar');
	assert.equal(button.title, 'A0510');
	assert.equal(button.getAttribute('aria-label'), 'A0510');
	assert.ok(button.children.some(child => child.tagName.toLowerCase() === 'svg'));
	const [ alpha, beta ] = harness.tiles();
	button.fire('click');
	assert.equal(openSettingsMessages(harness, alpha).length, 1, 'the main stream');
	assert.equal(openSettingsMessages(harness, alpha)[0].origin, 'chrome-extension://test');
	harness.sendChildMessage(beta, { type: 'tw5-split-select' });
	button.fire('click');
	assert.equal(openSettingsMessages(harness, beta).length, 1, 'follows the newly selected stream');
	assert.equal(openSettingsMessages(harness, alpha).length, 1);
});

test('a stream opens its settings when the split view asks', async () => {
	const harness = await createSplitHarness('?channel=alpha&splitChild=1');
	harness.split.startChild(() => {});
	harness.sendParentMessage({ type: 'tw5-split-open-settings' });
	assert.equal(harness.settingsToggle.clicks, 1);
	assert.match(cssText('player.css'), /\.split-child \[data-window-toggle=settings\]\{display:none\}/);
});

test('the split chat follows a chat setting changed in a stream', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { storedValues: { tw5ChatTheme: 'dark' } });
	harness.split.startParent([ 'alpha', 'beta' ]);
	await new Promise(setImmediate);
	assert.doesNotMatch(harness.chatFrameSrc(), /popout/);
	harness.settingsValues.isFullChat = true;
	harness.events.sendEvent('settings-synced', [ 'isFullChat' ]);
	assert.match(harness.chatFrameSrc(), /popout/, 'reloaded with the full chat');
	assert.equal(harness.locationObject.reloads, 0);
});

test('the split view reloads when the language is changed in a stream', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	harness.events.sendEvent('settings-synced', [ 'interfaceLanguage' ]);
	assert.equal(harness.locationObject.reloads, 1);
});

test('the toolbar settings button uses the player settings icon', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const icon = harness.toolbarAction('settings').children.find(child => child.tagName.toLowerCase() === 'svg');
	const use = icon.children.find(child => child.tagName.toLowerCase() === 'use');
	assert.ok(use, 'refers to the shared icon');
	assert.equal(use.getAttribute('href'), '#svg-settings');
	assert.match(compactHtml('player.html'), /<symbol id=svg-settings /);
});

test('a stream reports when one of its windows opens and closes', async () => {
	let observer = null;
	class MutationObserver {
		constructor(callback) { this.callback = callback; }
		observe(target, options) { observer = { target, options, callback: this.callback }; }
	}
	const harness = await createSplitHarness('?channel=alpha&splitChild=1', { MutationObserver });
	harness.split.startChild(() => {});
	const reports = () => harness.parentPosted.filter(entry => entry.message.type === 'tw5-split-window').map(entry => entry.message.open);
	assert.deepEqual(reports(), [ false ]);
	harness.body.setAttribute('data-window-opened', 'settings');
	observer.callback([]);
	observer.callback([]);
	assert.deepEqual(reports(), [ false, true ], 'only changes are reported');
	harness.body.removeAttribute('data-window-opened');
	observer.callback([]);
	assert.deepEqual(reports(), [ false, true, false ]);
});

test('a stream with an open window is lifted above the toolbar', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const [ alpha, beta ] = harness.tiles();
	harness.sendChildMessage(beta, { type: 'tw5-split-window', open: true });
	assert.ok(beta.classList.contains('tile-window-open'));
	assert.ok(!alpha.classList.contains('tile-window-open'));
	harness.sendChildMessage(beta, { type: 'tw5-split-window', open: false });
	assert.ok(!beta.classList.contains('tile-window-open'));
	const css = cssText('player.css');
	assert.match(css, /#split-toolbar\{position:absolute;z-index:4;/);
	assert.match(css, /#split-grid \.split-tile\.tile-window-open\{z-index:5\}/);
});

test('the toolbar fullscreen button uses the player icons and shows how to exit', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const iconUse = () => harness.toolbarAction('fullscreen').children
		.find(child => child.tagName.toLowerCase() === 'svg').children
		.find(child => child.tagName.toLowerCase() === 'use');
	assert.equal(iconUse().getAttribute('href'), '#svg-fullscreen-false');
	harness.events.sendEvent('fullscreen-mode-changed', true);
	assert.equal(iconUse().getAttribute('href'), '#svg-fullscreen-true');
	harness.events.sendEvent('fullscreen-mode-changed', false);
	assert.equal(iconUse().getAttribute('href'), '#svg-fullscreen-false');
});

test('every stream has a speaker button that shows and toggles its sound', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	for (const tile of harness.tiles()) {
		harness.fireFrameLoad(tile);
	}
	const speaker = tile => tile.children.find(child => child.classList.contains('split-tile-audio'));
	const iconOf = tile => speaker(tile).children.find(child => child.tagName.toLowerCase() === 'svg').children[0].getAttribute('href');
	const [ alpha, beta ] = harness.tiles();
	assert.equal(speaker(alpha).tagName, 'BUTTON', 'on the stream itself, not in the header that hides');
	assert.equal(iconOf(alpha), '#svg-mute-false');
	assert.equal(speaker(alpha).title, 'A1629');
	assert.equal(speaker(alpha).getAttribute('aria-label'), 'A1629');
	assert.equal(iconOf(beta), '#svg-mute-true');
	assert.equal(speaker(beta).title, 'A1630');
	let isPropagated = true;
	speaker(beta).fire('click', { stopPropagation() { isPropagated = false; } });
	assert.equal(isPropagated, false, 'the click does not pick the stream');
	assert.equal(harness.selectedChat(), 'alpha');
	assert.equal(isMuted(harness, beta), false);
	assert.equal(isMuted(harness, alpha), false, 'both play');
	assert.equal(iconOf(beta), '#svg-mute-false');
	assert.equal(speaker(beta).title, 'A1629');
	speaker(alpha).fire('click', { stopPropagation() {} });
	assert.equal(isMuted(harness, alpha), true);
	assert.equal(iconOf(alpha), '#svg-mute-true');
	harness.sendChildMessage(alpha, { type: 'tw5-split-mute', muted: false });
	assert.equal(iconOf(alpha), '#svg-mute-false', 'follows the stream\'s own controls');
	const css = cssText('player.css');
	assert.match(css, /\.split-tile-audio\{position:absolute;/);
	assert.match(css, /\.split-tile-header\{[^}]*padding:[^}]*1\.9rem/);
});

const toolbarTip = harness => harness.toolbar().children.find(child => child.id === 'split-toolbar-tip');

test('the first split view shows a tip about the toolbar until it is dismissed', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { settingsValues: { splitToolbarTipShown: false } });
	harness.split.startParent([ 'alpha', 'beta' ]);
	const tip = toolbarTip(harness);
	assert.ok(tip, 'tip shown');
	assert.equal(tip.getAttribute('role'), 'status');
	assert.equal(tip.children[0].textContent, 'F1625');
	harness.runTimers();
	assert.equal(isToolbarShown(harness), true, 'the toolbar stays while the tip shows');
	const gotIt = tip.children.find(child => child.tagName === 'BUTTON');
	assert.equal(gotIt.textContent, 'F1626');
	gotIt.fire('click', { stopPropagation() {} });
	assert.equal(toolbarTip(harness), undefined);
	assert.equal(harness.settingsValues.splitToolbarTipShown, true);
	assert.equal(isToolbarShown(harness), false);
});

test('using the toolbar also dismisses the tip, and it does not come back', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { settingsValues: { splitToolbarTipShown: false } });
	harness.split.startParent([ 'alpha', 'beta' ]);
	harness.toolbarButton('focus').fire('click');
	assert.equal(toolbarTip(harness), undefined);
	assert.equal(harness.settingsValues.splitToolbarTipShown, true);
	const again = await createSplitHarness('?channel=alpha,beta');
	again.split.startParent([ 'alpha', 'beta' ]);
	assert.equal(toolbarTip(again), undefined);
	assert.match(read('src/shared/settings.js'), /splitToolbarTipShown: setting\.create\(false\)/);
	assert.match(cssText('player.css'), /#split-toolbar-tip\{position:absolute;bottom:calc\(100% \+ \.5rem\)/);
});

test('the split chat has a tab for each stream', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	await new Promise(setImmediate);
	const tabs = harness.chatTabs();
	assert.deepEqual(tabs.map(tab => tab.getAttribute('role')), [ 'tab', 'tab', 'tab' ]);
	assert.deepEqual(tabs.map(tab => tab.title), [ 'alpha', 'beta', 'gamma' ], 'full name when cut short');
	assert.equal(harness.selectedChat(), 'alpha');
	tabs[2].fire('click');
	assert.equal(harness.selectedChat(), 'gamma');
	assert.match(harness.chatFrameSrc(), /\/gamma\/chat/);
	assert.ok(harness.tiles()[2].classList.contains('tile-selected'), 'the stream is selected too');
	const html = compactHtml('player.html');
	assert.match(html, /<div id=split-chat-tabs role=tablist/);
	assert.doesNotMatch(html, /id=split-chat-channel/, 'the drop-down list is gone');
	assert.match(cssText('player.css'), /\.split-chat-tab\[aria-selected=true\]\{/);
});

const nameOf = tile => tile.children.find(child => child.classList.contains('split-tile-header')).children.find(child => child.classList.contains('split-tile-name'));
const dragName = (harness, tile, target, distance = 200) => {
	const name = nameOf(tile);
	name.fire('pointerdown', { button: 0, pointerId: 7, clientX: 10, clientY: 10 });
	harness.documentObject.pointTarget = target;
	name.fire('pointermove', { clientX: 10 + distance, clientY: 10 });
	return name;
};

test('dragging a stream name onto another stream swaps them without reloading', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	const [ alpha, beta, gamma ] = harness.tiles();
	const order = harness.grid.children.slice();
	const sources = harness.tiles().map(tile => harness.frameOf(tile).src);
	const name = dragName(harness, alpha, harness.frameOf(gamma));
	assert.equal(name.capturedPointer, 7, 'keeps the pointer while over the streams');
	assert.ok(harness.grid.classList.contains('split-dragging'));
	assert.ok(alpha.classList.contains('tile-dragged'));
	assert.ok(gamma.classList.contains('tile-drop-target'));
	name.fire('pointerup', { clientX: 210, clientY: 10 });
	assert.deepEqual([ alpha, beta, gamma ].map(tile => tile.style.order), [ '2', '1', '0' ]);
	assert.deepEqual(harness.chatTabs().map(tab => tab.textContent), [ 'gamma', 'beta', 'alpha' ]);
	assert.equal(harness.documentObject.title, 'gamma + beta + alpha', 'the address keeps the new order');
	assert.equal(harness.selectedChat(), 'alpha', 'the selected stream stays selected');
	assert.ok(!harness.grid.classList.contains('split-dragging'));
	assert.ok(!alpha.classList.contains('tile-dragged'));
	assert.ok(!gamma.classList.contains('tile-drop-target'));
	assert.deepEqual(harness.grid.children, order, 'streams were not moved in the page');
	assert.deepEqual(harness.tiles().map(tile => harness.frameOf(tile).src), sources);
});

test('the click that ends a drag does not select the stream, a plain click still does', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma', { settingsValues: { splitLayout: 'focus' } });
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	const [ , beta, gamma ] = harness.tiles();
	dragName(harness, beta, harness.frameOf(gamma)).fire('pointerup', {});
	beta.fire('click');
	assert.equal(harness.selectedChat(), 'alpha', 'dragging a small stream does not make it the main one');
	harness.runTimers();
	const name = dragName(harness, beta, harness.frameOf(gamma), 3);
	name.fire('pointerup', {});
	assert.equal(beta.style.order, '2', 'a tiny movement is a click, not a drag');
	beta.fire('click');
	assert.equal(harness.selectedChat(), 'beta');
});

test('dropping a stream on itself or outside the streams changes nothing', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const [ alpha, beta ] = harness.tiles();
	dragName(harness, alpha, harness.frameOf(alpha)).fire('pointerup', {});
	dragName(harness, alpha, harness.registry.get('split-chat')).fire('pointerup', {});
	dragName(harness, alpha, harness.frameOf(beta)).fire('pointercancel', {});
	assert.deepEqual([ alpha, beta ].map(tile => tile.style.order), [ '0', '1' ]);
	assert.ok(!beta.classList.contains('tile-drop-target'));
	assert.match(cssText('player.css'), /\.split-tile-name\{[^}]*cursor:grab/);
});

const keyEvent = (code, extra = {}) => ({ code, target: { tagName: 'DIV' }, preventDefault() { this.prevented = true; }, ...extra });

test('number keys pick a stream and G switches the layout', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	const event = keyEvent('Digit2');
	harness.documentObject.fire('keydown', event);
	assert.equal(harness.selectedChat(), 'beta');
	assert.equal(event.prevented, true);
	harness.documentObject.fire('keydown', keyEvent('Numpad3'));
	assert.equal(harness.selectedChat(), 'gamma');
	harness.documentObject.fire('keydown', keyEvent('Digit4'));
	assert.equal(harness.selectedChat(), 'gamma', 'no fourth stream');
	harness.documentObject.fire('keydown', keyEvent('KeyG'));
	assert.equal(harness.settingsValues.splitLayout, 'focus');
	harness.documentObject.fire('keydown', keyEvent('KeyG'));
	assert.equal(harness.settingsValues.splitLayout, 'grid');
});

test('split keys are ignored with modifiers or while typing', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	harness.documentObject.fire('keydown', keyEvent('Digit2', { ctrlKey: true }));
	harness.documentObject.fire('keydown', keyEvent('Digit2', { altKey: true }));
	harness.documentObject.fire('keydown', keyEvent('Digit2', { target: { tagName: 'INPUT' } }));
	harness.documentObject.fire('keydown', keyEvent('KeyG', { shiftKey: true }));
	assert.equal(harness.selectedChat(), 'alpha');
	assert.equal(harness.settingsValues.splitLayout, 'grid');
});

test('keys pressed in a stream reach the split view', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta,gamma');
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	harness.sendChildMessage(harness.tiles()[0], { type: 'tw5-split-key', code: 'Digit3' });
	assert.equal(harness.selectedChat(), 'gamma');
	harness.sendChildMessage(harness.tiles()[0], { type: 'tw5-split-key', code: 'KeyG' });
	assert.equal(harness.settingsValues.splitLayout, 'focus');
});

test('a stream forwards only the split keys', async () => {
	const harness = await createSplitHarness('?channel=alpha&splitChild=1');
	harness.split.startChild(() => {});
	const forwarded = () => harness.parentPosted.filter(entry => entry.message.type === 'tw5-split-key').map(entry => entry.message.code);
	harness.documentObject.fire('keydown', keyEvent('Digit2'));
	harness.documentObject.fire('keydown', keyEvent('KeyG'));
	harness.documentObject.fire('keydown', keyEvent('KeyF'));
	harness.documentObject.fire('keydown', keyEvent('Digit2', { ctrlKey: true }));
	harness.documentObject.fire('keydown', keyEvent('Digit2', { target: { tagName: 'TEXTAREA' } }));
	assert.deepEqual(forwarded(), [ 'Digit2', 'KeyG' ]);
	assert.equal(harness.parentPosted.at(-1).origin, 'chrome-extension://test');
});

test('the layout tooltips mention the G key in every language', async () => {
	for (const locale of LOCALES) {
		const messages = JSON.parse(read(`_locales/${locale}/messages.json`));
		const settingsKeyHint = messages.A0510.message.split('\n').at(-1);
		const layoutKeyHint = settingsKeyHint.replace(' V', ' G');
		assert.notEqual(layoutKeyHint, settingsKeyHint, locale);
		for (const key of [ 'A1618', 'A1619' ]) {
			assert.ok(messages[key].message.endsWith(`\n${layoutKeyHint}`), `${locale} ${key}`);
		}
	}
});

test('a stream reports when it is offline or has ended, and when it plays again', async () => {
	let observer = null;
	class MutationObserver {
		constructor(callback) { this.callback = callback; }
		observe(target, options) { observer = { target, options, callback: this.callback }; }
	}
	const harness = await createSplitHarness('?channel=alpha&splitChild=1', { MutationObserver });
	harness.split.startChild(() => {});
	const reports = () => harness.parentPosted.filter(entry => entry.message.type === 'tw5-split-state').map(entry => entry.message.ended);
	assert.deepEqual(reports(), [ false ]);
	harness.body.setAttribute('data-state', '3');
	observer.callback([]);
	observer.callback([]);
	assert.deepEqual(reports(), [ false, true ], 'the player is in its ended state');
	harness.body.setAttribute('data-state', '6');
	observer.callback([]);
	assert.deepEqual(reports(), [ false, true, false ], 'playing again');
});

test('an offline stream is labelled and says it will play when the channel is live', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta');
	harness.split.startParent([ 'alpha', 'beta' ]);
	const [ alpha, beta ] = harness.tiles();
	const label = beta.children.find(child => child.classList.contains('split-tile-offline'));
	assert.ok(label, 'on the stream itself');
	assert.equal(label.getAttribute('role'), 'status');
	assert.deepEqual(label.children.map(child => child.textContent), [ 'F1627', 'F1628' ]);
	harness.sendChildMessage(beta, { type: 'tw5-split-state', ended: true });
	assert.ok(beta.classList.contains('tile-offline'));
	assert.ok(!alpha.classList.contains('tile-offline'));
	harness.sendChildMessage(beta, { type: 'tw5-split-state', ended: false });
	assert.ok(!beta.classList.contains('tile-offline'));
	const css = cssText('player.css');
	assert.match(css, /\.split-tile-offline\{display:none;[^}]*pointer-events:none/, 'does not block the stream controls');
	assert.match(css, /\.tile-offline \.split-tile-offline\{display:flex\}/);
});

const followed = logins => Promise.resolve({ channels: logins.map(login => ({ login, name: login.toUpperCase(), avatarUrl: '', title: '', gameName: '', viewerCount: 1, isCurrent: false })), hasMore: false });
const settle = () => new Promise(resolve => setImmediate(resolve));

test('a followed channel added from the Following window joins the split view, or starts one', async () => {
	const single = await createSplitHarness('?channel=alpha');
	single.split.start();
	single.split.addChannel('beta');
	assert.equal(single.locationObject.href, 'chrome-extension://test/player.html?channel=alpha,beta');
	const parent = await createSplitHarness();
	parent.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	parent.split.addChannel('delta');
	assert.deepEqual(parent.tiles().map(tile => tile.dataset.channel), [ 'alpha', 'beta', 'gamma', 'delta' ]);
	parent.split.addChannel('epsilon');
	assert.equal(parent.tiles().length, 4, 'still four at most');
	assert.ok(!parent.registry.get('split-dialog').hidden, 'the dialog opens to say why');
	assert.equal(parent.registry.get('split-channel-error').textContent, 'F1606');
});

test('the add dialog offers followed live channels that are not shown yet', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { followedLive: followed([ 'beta', 'delta', 'epsilon' ]) });
	harness.split.startParent([ 'alpha', 'beta' ]);
	harness.openAddDialog();
	await settle();
	const row = harness.registry.get('split-followed');
	assert.ok(!row.hidden);
	assert.deepEqual(row.children.map(button => button.textContent), [ 'DELTA', 'EPSILON' ]);
	row.children[0].fire('click');
	row.children[1].fire('click');
	assert.equal(harness.registry.get('split-channel-input').value, 'delta, epsilon', 'each channel once');
	row.children[0].fire('click');
	assert.equal(harness.registry.get('split-channel-input').value, 'epsilon', 'a second click takes it back');
});

test('the add dialog shows no followed row when logged out, offline or the list fails', async () => {
	const failed = () => { const promise = Promise.reject('fail'); promise.catch(() => {}); return promise; };
	for (const followedLive of [ Promise.resolve(null), followed([]), failed(), void 0 ]) {
		const harness = await createSplitHarness(void 0, { followedLive });
		harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
		harness.openAddDialog();
		await settle();
		assert.ok(harness.registry.get('split-followed').hidden);
	}
});

test('the add dialog has a place for followed channels', () => {
	assert.match(compactHtml('player.html'), /<input id=split-channel-input[^>]*><div id=split-followed class=split-followed hidden><\/div>/);
});

test('followed suggestions fill only the free places, up to four streams', async () => {
	const harness = await createSplitHarness('?channel=alpha,beta', { followedLive: followed([ 'gamma', 'delta', 'epsilon' ]) });
	harness.split.startParent([ 'alpha', 'beta' ]);
	harness.openAddDialog();
	await settle();
	const [ gamma, delta, epsilon ] = harness.registry.get('split-followed').children;
	gamma.fire('click');
	delta.fire('click');
	assert.equal(harness.registry.get('split-channel-input').value, 'gamma, delta');
	assert.equal(epsilon.disabled, true, 'no place left for a third');
	epsilon.fire('click');
	assert.equal(harness.registry.get('split-channel-input').value, 'gamma, delta', 'a full split view takes no more');
	assert.equal(harness.registry.get('split-channel-error').textContent, 'F1606');
	delta.fire('click');
	assert.equal(harness.registry.get('split-channel-input').value, 'gamma', 'a chosen channel is taken back with a second click');
	assert.equal(epsilon.disabled, false);
	assert.equal(harness.registry.get('split-channel-error').textContent, '');
	assert.equal(gamma.getAttribute('aria-pressed'), 'true');
	assert.equal(delta.getAttribute('aria-pressed'), 'false');
});

test('a full split view offers no followed suggestions', async () => {
	const harness = await createSplitHarness(void 0, { followedLive: followed([ 'epsilon' ]) });
	harness.split.startParent([ 'alpha', 'beta', 'gamma', 'delta' ]);
	harness.openAddDialog();
	await settle();
	assert.ok(harness.registry.get('split-followed').hidden);
});

test('typed channels beyond four are not added', async () => {
	const harness = await createSplitHarness();
	harness.split.startParent([ 'alpha', 'beta', 'gamma' ]);
	harness.openAddDialog();
	harness.confirmAdd('delta, epsilon');
	assert.deepEqual(harness.tiles().map(tile => tile.dataset.channel), [ 'alpha', 'beta', 'gamma', 'delta' ]);
});
