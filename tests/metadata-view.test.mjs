// The channel, viewer and stream details shown on the player's panel.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCommon } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';

function createFakeElement(id) {
	const attributes = new Map();
	const classes = new Set();
	const element = {
		id, nodeType: 1, textContent: '', title: '', href: '', src: '', checked: false, children: [],
		classList: {
			add: name => classes.add(name),
			remove: name => classes.delete(name),
			toggle: (name, force) => (force ?? !classes.has(name)) ? classes.add(name) : classes.delete(name),
			contains: name => classes.has(name)
		},
		setAttribute: (name, value) => attributes.set(name, String(value)),
		getAttribute: name => attributes.get(name) ?? null,
		removeAttribute: name => attributes.delete(name),
		appendChild(child) {
			if (child.isFragment) {
				element.children.push(...child.children);
			} else {
				element.children.push(child);
			}
			return child;
		}
	};
	element.parentNode = element.parentElement = { id: `${id}-parent`, title: '' };
	element.previousElementSibling = { id: `${id}-label`, title: '' };
	return element;
}

async function loadMetadataView() {
	const { context } = await loadCommon();
	const elements = new Map();
	const shown = new Map();
	const titles = [];
	let refreshCount = 0;
	context.document.getElementById = id => {
		if (!elements.has(id)) {
			elements.set(id, createFakeElement(id));
		}
		return elements.get(id);
	};
	context.document.createDocumentFragment = () => ({ isFragment: true, children: [], appendChild(child) { this.children.push(child); return child; } });
	context.document.createTextNode = text => ({ text });
	context.document.createElement = tagName => ({ tagName, className: '', title: '', textContent: '', href: '', rel: '', target: '' });
	context.showElement = (element, isShown) => shown.set(element.id, isShown);
	context.setDocumentTitle = title => titles.push(title);
	context.mediaQuery = { refreshFast: () => refreshCount++ };
	const view = await loadModule(context, 'src/player/controls/metadataView.js');
	return { view, element: id => context.document.getElementById(id), shown, titles, refreshCount: () => refreshCount };
}

test('the channel name goes in the panel and the page title', async () => {
	const { view, element, titles } = await loadMetadataView();
	view.showChannelMetadata({ name: 'Alpha', avatarUrl: 'https://cdn.test/a.png', descriptionText: null });
	assert.equal(element('channel-name').textContent, 'Alpha');
	assert.deepEqual(titles, [ 'Alpha - Alternate Player for Twitch.tv' ]);
	assert.equal(element('channel-avatar').src, 'https://cdn.test/a.png');
	assert.equal(element('channel-description').textContent, '');
});

test('channel details that are missing are hidden', async () => {
	const { view, element, shown } = await loadMetadataView();
	view.showChannelMetadata({ subscriberCount: 1500, channelCreatedAt: NaN, languageCode: '' });
	assert.equal(shown.get('channel-subscribers-parent'), true);
	assert.notEqual(element('channel-subscribers').textContent, '');
	assert.equal(shown.get('channel-created-parent'), false);
	assert.equal(shown.get('channel-language-parent'), false);
});

test('channel commands are links that open in a new tab', async () => {
	const { view, element, shown } = await loadMetadataView();
	view.showChannelMetadata({ commandsMap: [ { address: 'https://a.test/', name: 'A' }, { address: 'https://b.test/', name: 'B', descriptionText: 'About B' } ] });
	const children = element('channel-commands').children;
	assert.deepEqual(Array.from(children, child => child.textContent ?? child.text), [ 'A', ', ', 'B' ], 'separated by a comma and an en space');
	assert.equal(children[0].target, '_blank');
	assert.equal(children[0].rel, 'noopener noreferrer');
	assert.equal(children[2].className, 'channel-link');
	assert.equal(children[2].title, 'About B');
	assert.equal(shown.get('channel-commands-parent'), true);
	view.showChannelMetadata({ commandsMap: [] });
	assert.equal(shown.get('channel-commands-parent'), false);
});

test('the viewer\'s subscription is shown, or marked while it changes', async () => {
	const { view, element } = await loadMetadataView();
	view.showViewerMetadata({ name: 'viewer', subscriptionCount: 1 });
	assert.equal(element('viewer-name').textContent, 'viewer');
	assert.equal(element('viewer-subscription').getAttribute('data-subscription'), '1');
	view.showViewerMetadata({ subscriptionCount: -1 });
	assert.equal(element('viewer-subscription').classList.contains('updating'), true);
});

test('a live stream shows its type, title, category and viewer count', async () => {
	const { view, element, shown, refreshCount } = await loadMetadataView();
	view.showStreamMetadata({ streamType: 'live', streamTitle: 'Hello', gameTitle: 'Chess', gameAddress: 'https://www.twitch.tv/directory/chess', viewerCount: 42, streamDuration: 65e3 });
	assert.equal(element('stream-type').classList.contains('live-stream'), true);
	assert.equal(shown.get('stream-type-parent'), true);
	assert.equal(element('stream-title').textContent, 'Hello');
	assert.match(element('stream-title').title, /^Hello/);
	assert.equal(element('stream-category').textContent, 'Chess');
	assert.equal(element('stream-category').href, 'https://www.twitch.tv/directory/chess');
	assert.equal(element('viewer-count').textContent, '42');
	assert.notEqual(element('position').textContent, '');
	assert.equal(refreshCount(), 4, 'the layout is refreshed after each change that can resize it');
});

test('stream details that are unknown are hidden', async () => {
	const { view, element, shown } = await loadMetadataView();
	view.showStreamMetadata({ streamType: null, gameTitle: '', viewerCount: -1, streamDuration: NaN });
	assert.equal(shown.get('stream-type-parent'), false);
	assert.equal(shown.get('stream-category'), false);
	assert.equal(shown.get('viewer-count'), false);
	assert.equal(element('position').textContent, '');
});
