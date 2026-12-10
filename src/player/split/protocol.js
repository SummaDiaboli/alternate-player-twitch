// Messages between the split view and its streams. Each stream is a player page in a frame of the split
// view page, on the same origin.
import { isObject, parseChannelList } from '../../shared/helpers.js';

export const splitMessage = {
	// A stream has started; the split view sends it its sound and fullscreen state.
	ready: 'tw5-split-ready',
	// The split view mutes or unmutes a stream.
	audio: 'tw5-split-audio',
	// A stream was clicked or focused, so the split view selects it.
	select: 'tw5-split-select',
	// A stream's own mute button asks the split view to mute or unmute it.
	mute: 'tw5-split-mute',
	// A stream asks the split view to enter or leave fullscreen; the split view reports its state.
	fullscreen: 'tw5-split-fullscreen',
	fullscreenState: 'tw5-split-fullscreen-state',
	// A stream tells the split view when its controls show or hide, so the layout toolbar matches them.
	controls: 'tw5-split-controls',
	// The split view asks the selected stream to open its settings window.
	openSettings: 'tw5-split-open-settings',
	// A stream tells the split view when one of its windows (settings, menu) opens or closes.
	window: 'tw5-split-window',
	// A stream passes on the split view's keys: 1 to 4 pick a stream, G switches the layout.
	key: 'tw5-split-key',
	// A stream tells the split view when it is offline or has ended. The player keeps checking
	// and plays again by itself when the channel goes live.
	state: 'tw5-split-state'
};

/** @typedef {{ type: string } & Record<string, unknown>} SplitMessage A type from splitMessage and its fields. */

const splitKeyPattern = /^(?:(?:Digit|Numpad)[1-4]|KeyG)$/;

/** Whether a key code is one of the split view's keys: 1 to 4 pick a stream, G switches the layout. */
export function isSplitKey(code) {
	return typeof code === 'string' && splitKeyPattern.test(code);
}

/**
 * The split view's key in a keydown event, or '' for any other key and for typing in a text field.
 * @param {KeyboardEvent} event
 */
export function getSplitKey(event) {
	if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
		return '';
	}
	const target = /** @type {HTMLElement} */ (event.target);
	if (target && (/^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) {
		return '';
	}
	return isSplitKey(event.code) ? event.code : '';
}

/** The channels in this page's address: the split view's streams, or a stream's own channel. */
export function getLocationChannelList() {
	return parseChannelList(new URLSearchParams(location.search).get('channel') || '');
}

/** Whether a message event comes from the split view or one of its streams. */
export function isSplitPageMessage(event) {
	return event.origin === location.origin && isObject(event.data);
}

/** @param {SplitMessage} message */
export function postToParent(message) {
	window.parent.postMessage(message, location.origin);
}

/**
 * @param {HTMLIFrameElement} frame A stream's frame.
 * @param {SplitMessage} message
 */
export function postToChild(frame, message) {
	if (frame.contentWindow) {
		frame.contentWindow.postMessage(message, location.origin);
	}
}
