// The split view's toolbar: the layout and strip position, fullscreen and the selected stream's settings.
// It shows while a stream shows its controls, like the player's own controls.
import { wrapErrors } from '../../shared/helpers.js';
import { getMessageText } from '../../shared/messages.js';
import { settings } from '../../shared/settings.js';
import { createButton } from '../dom.js';

// The layout toolbar: [ value, icon drawn in a 20 by 14 box, tooltip ] for each choice.
const layoutChoices = [
	[ 'grid', 'M1 1h8v5H1zM11 1h8v5h-8zM1 8h8v5H1zM11 8h8v5h-8z', 'A1619' ],
	[ 'focus', 'M1 1h12v12H1zM15 1h4v3h-4zM15 5.5h4v3h-4zM15 10h4v3h-4z', 'A1618' ]
];
const stripChoices = [
	[ 'auto', 'M1 1h12v8H1zM15 1h4v8h-4zM1 11h18v2H1z', 'A1620' ],
	[ 'side', 'M1 1h13v12H1zM16 1h3v5h-3zM16 8h3v5h-3z', 'A1621' ],
	[ 'bottom', 'M1 1h18v8H1zM1 11h8v2H1zM11 11h8v2h-8z', 'A1622' ]
];

// A path drawn in a 20 by 14 box, or '#id' to reuse one of the player's own icons.
export function createToolbarIcon(path) {
	const namespace = 'http://www.w3.org/2000/svg';
	const icon = document.createElementNS(namespace, 'svg');
	icon.setAttribute('aria-hidden', 'true');
	if (path.startsWith('#')) {
		icon.setAttribute('class', 'split-toolbar-player-icon');
		const use = document.createElementNS(namespace, 'use');
		use.setAttribute('href', path);
		icon.appendChild(use);
		return icon;
	}
	icon.setAttribute('viewBox', '0 0 20 14');
	const shape = document.createElementNS(namespace, 'path');
	shape.setAttribute('d', path);
	icon.appendChild(shape);
	return icon;
}

/**
 * @param {object} view
 * @param {() => HTMLElement} view.getGridElement The toolbar is placed over the streams' grid.
 * @param {(layout: string) => void} view.setLayout
 * @param {(position: string) => void} view.setStripPosition
 * @param {[ string, string, string, () => void ][]} view.actions [ action, icon, tooltip, handler ] for each button.
 * @param {() => boolean} view.isFullscreen
 * @param {() => boolean} view.isAnyStreamShowingControls
 */
export function createSplitToolbar({ getGridElement, setLayout, setStripPosition, actions, isFullscreen, isAnyStreamShowingControls }) {
	let _toolbar = null;
	let _toolbarHideTimer = 0;
	let _toolbarTip = null;

	// Shown once, the first time split view opens, so the toolbar is noticed.
	function showToolbarTip() {
		_toolbarTip = document.createElement('div');
		_toolbarTip.id = 'split-toolbar-tip';
		_toolbarTip.setAttribute('role', 'status');
		const text = document.createElement('span');
		text.textContent = getMessageText('F1625');
		_toolbarTip.appendChild(text);
		const gotItButton = createButton('split-toolbar-tip-button', getMessageText('F1626'));
		gotItButton.addEventListener('click', event => {
			event.stopPropagation();
			dismissToolbarTip();
		});
		_toolbarTip.appendChild(gotItButton);
		_toolbar.appendChild(_toolbarTip);
	}

	function dismissToolbarTip() {
		if (!_toolbarTip) {
			return;
		}
		_toolbarTip.remove();
		_toolbarTip = null;
		settings.set('splitToolbarTipShown', true);
		updateToolbarVisibility();
	}
	let _isToolbarHeld = false;

	function createToolbarGroup(name, choices, onChoose) {
		const group = document.createElement('div');
		group.className = 'split-toolbar-group';
		group.dataset.splitGroup = name;
		for (const [ value, iconPath, titleKey ] of choices) {
			const button = createButton('split-toolbar-button', '', getMessageText(titleKey));
			button.setAttribute('aria-label', button.title);
			button.appendChild(createToolbarIcon(iconPath));
			button.dataset.splitOption = value;
			button.setAttribute('aria-pressed', 'false');
			button.addEventListener('click', () => {
				dismissToolbarTip();
				onChoose(value);
			});
			group.appendChild(button);
		}
		return group;
	}

	function setupToolbar() {
		if (_toolbar) {
			return;
		}
		_toolbar = document.createElement('div');
		_toolbar.id = 'split-toolbar';
		_toolbar.setAttribute('role', 'toolbar');
		_toolbar.appendChild(createToolbarGroup('layout', layoutChoices, setLayout));
		_toolbar.appendChild(createToolbarGroup('strip', stripChoices, setStripPosition));
		const actionGroup = document.createElement('div');
		actionGroup.className = 'split-toolbar-group';
		actionGroup.dataset.splitGroup = 'actions';
		for (const [ action, iconPath, titleKey, handler ] of actions) {
			const button = createButton('split-toolbar-button', '', getMessageText(titleKey));
			button.setAttribute('aria-label', button.title);
			button.appendChild(createToolbarIcon(iconPath));
			button.dataset.splitAction = action;
			button.addEventListener('click', wrapErrors(() => {
				dismissToolbarTip();
				handler();
			}));
			actionGroup.appendChild(button);
		}
		_toolbar.appendChild(actionGroup);
		getGridElement().appendChild(_toolbar);
		_toolbar.addEventListener('pointerenter', () => holdToolbar(true));
		_toolbar.addEventListener('pointerleave', () => holdToolbar(false));
		_toolbar.addEventListener('focusin', () => holdToolbar(true));
		_toolbar.addEventListener('focusout', () => holdToolbar(false));
		getGridElement().addEventListener('pointermove', showToolbar);
		if (!settings.get('splitToolbarTipShown')) {
			showToolbarTip();
		}
		updateToolbarVisibility();
	}

	// Shown while any stream shows its controls, or while the toolbar is in use.
	function updateToolbarVisibility() {
		if (!_toolbar) {
			return;
		}
		const isShown = _isToolbarHeld || _toolbarTip !== null || _toolbarHideTimer !== 0 || isAnyStreamShowingControls();
		_toolbar.classList.toggle('split-toolbar-idle', !isShown);
	}

	// Over the split area outside the streams (gaps, the toolbar), use the player's auto-hide delay.
	function showToolbar() {
		clearTimeout(_toolbarHideTimer);
		_toolbarHideTimer = setTimeout(wrapErrors(() => {
			_toolbarHideTimer = 0;
			updateToolbarVisibility();
		}), settings.get('autoHideInterval') * 1e3);
		updateToolbarVisibility();
	}

	function holdToolbar(isHeld) {
		_isToolbarHeld = isHeld;
		updateToolbarVisibility();
	}

	function updateToolbar() {
		if (!_toolbar) {
			return;
		}
		const layout = settings.get('splitLayout');
		const position = settings.get('splitStripPosition');
		for (const group of _toolbar.children) {
			if (group.dataset.splitGroup === 'actions') {
				for (const button of group.children) {
					if (button.dataset.splitAction === 'fullscreen') {
						button.setAttribute('aria-pressed', String(isFullscreen()));
						// The player's own icons: enter while windowed, exit while fullscreen.
						for (const icon of button.children) {
							for (const use of icon.children) {
								use.setAttribute('href', `#svg-fullscreen-${isFullscreen()}`);
							}
						}
					}
				}
				continue;
			}
			const current = group.dataset.splitGroup === 'layout' ? layout : position;
			for (const button of group.children) {
				button.setAttribute('aria-pressed', String(button.dataset.splitOption === current));
			}
			if (group.dataset.splitGroup === 'strip') {
				group.hidden = layout !== 'focus';
			}
		}
	}

	return {
		setup: setupToolbar,
		update: updateToolbar,
		updateVisibility: updateToolbarVisibility
	};
}
