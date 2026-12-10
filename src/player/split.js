import { readChatTheme, watchChatTheme } from '../shared/chatThemeStore.js';
import { element, getChatUrl, getPlayerUrl, getSplitChildUrl, getSplitPlayerUrl, isNonEmptyString, isObject, maxSplitChannels, parseChannelList, wrapErrors } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { getMessageText } from '../shared/messages.js';
import { settings } from '../shared/settings.js';
import { events, fullscreenMode } from './app.js';
import { showElement } from './dom.js';
import { createSplitResizers } from './split/resizers.js';

// A split stream's sound: muted unless the split view unmutes it. Read by the volume controls.
export const splitAudio = {
	isChild: false,
	isMuted: true
};

export function createSplit() {
	const splitReadyMessage = 'tw5-split-ready';
	const splitAudioMessage = 'tw5-split-audio';
	const splitSelectMessage = 'tw5-split-select';
	const splitMuteMessage = 'tw5-split-mute';
	// A stream asks the split view to enter or leave fullscreen; the split view reports its state.
	const splitFullscreenMessage = 'tw5-split-fullscreen';
	const splitFullscreenStateMessage = 'tw5-split-fullscreen-state';
	// A stream tells the split view when its controls show or hide, so the layout toolbar matches them.
	const splitControlsMessage = 'tw5-split-controls';
	// The split view asks the selected stream to open its settings window.
	const splitOpenSettingsMessage = 'tw5-split-open-settings';
	// A stream tells the split view when one of its windows (settings, menu) opens or closes.
	const splitWindowMessage = 'tw5-split-window';
	// A stream passes on the split view's keys: 1 to 4 pick a stream, G switches the layout.
	const splitKeyMessage = 'tw5-split-key';
	// A stream tells the split view when it is offline or has ended. The player keeps checking
	// and plays again by itself when the channel goes live.
	const splitStateMessage = 'tw5-split-state';
	const endedStateText = '3';
	const splitKeyPattern = /^(?:(?:Digit|Numpad)[1-4]|KeyG)$/;

	function getSplitKey(event) {
		if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
			return '';
		}
		const target = event.target;
		if (target && (/^(?:INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) {
			return '';
		}
		return splitKeyPattern.test(event.code) ? event.code : '';
	}

	let _isParent = false;
	let _isChild = false;
	let _channels = [];
	const _tiles = [];
	let _selectedIndex = 0;
	let _chatFrame = null;
	// The Twitch site theme, saved by the content script (src/content/chatTheme.js).
	// null until read: the chat waits for it, so it doesn't load in the wrong theme first.
	let _isDarkTheme = null;
	let _isFullscreen = false;
	// The main stream of the focus layout; '' in the grid layout.
	let _mainChannel = '';
	let _chatTabs = null;
	let _emptyTile = null;
	// Set by a drag that just ended, so its click does not also select the stream.
	let _isTileClickSuppressed = false;
	const tileDragThreshold = 5;
	let _dialogIsOpen = false;
	let _isDialogInitialized = false;

	function getLocationChannelList() {
		return parseChannelList(new URLSearchParams(location.search).get('channel') || '');
	}

	function isChild() {
		return _isChild;
	}

	function isParent() {
		return _isParent;
	}

	// A click on the stream's controls, such as its volume, is marked so the focus layout
	// can leave the main stream as it is.
	function reportSelect(event) {
		if (_isChild) {
			const target = event && event.target;
			window.parent.postMessage({
				type: splitSelectMessage,
				fromControls: Boolean(target && typeof target.closest == 'function' && target.closest('.panel'))
			}, location.origin);
		}
	}

	function requestMute(isMuted) {
		if (_isChild) {
			window.parent.postMessage({
				type: splitMuteMessage,
				muted: typeof isMuted == 'boolean' ? isMuted : null
			}, location.origin);
		}
	}

	function postToChild(tile, message) {
		if (tile.frame.contentWindow) {
			tile.frame.contentWindow.postMessage(message, location.origin);
		}
	}

	function sendFullscreenState(tile) {
		postToChild(tile, {
			type: splitFullscreenStateMessage,
			enabled: _isFullscreen
		});
	}

	function handleFullscreenChange(isEnabled) {
		_isFullscreen = isEnabled;
		for (const tile of _tiles) {
			sendFullscreenState(tile);
		}
		updateToolbar();
	}

	function sendAudioState(tile) {
		postToChild(tile, {
			type: splitAudioMessage,
			muted: tile.isMuted
		});
	}

	function createButton(className, textContent, title) {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = className;
		button.textContent = textContent;
		if (title) {
			button.title = title;
		}
		return button;
	}

	function getSplitViewElement() {
		return element('split-view');
	}

	function getGridElement() {
		return element('split-grid');
	}

	function getChatPanelElement() {
		return element('split-chat-panel');
	}

	function getOptionalMessageText(messageKey) {
		try {
			return getMessageText(messageKey);
		} catch (exception) {
			log.logError(`[Split] Failed to read message ${messageKey}: ${exception}`);
			return '';
		}
	}

	const resizers = createSplitResizers({ getGridElement, getChatPanelElement, getSplitViewElement, getTitle: getOptionalMessageText });

	function updateTileMutedState(tile) {
		tile.element.classList.toggle('tile-muted', tile.isMuted);
		const messageText = getMessageText(tile.isMuted ? 'A1630' : 'A1629');
		tile.speakerButton.title = messageText;
		tile.speakerButton.setAttribute('aria-label', messageText);
		tile.speakerIcon.setAttribute('href', `#svg-mute-${tile.isMuted}`);
	}

	function toggleTileMuted(tile) {
		setTileMuted(tile, !tile.isMuted);
	}

	function setTileMuted(tile, isMuted) {
		if (tile.isMuted === isMuted) {
			return;
		}
		tile.isMuted = isMuted;
		updateTileMutedState(tile);
		sendAudioState(tile);
	}

	function createTile(channel, isMuted) {
		const tileElement = document.createElement('div');
		tileElement.className = 'split-tile';
		tileElement.dataset.channel = channel;

		const frame = document.createElement('iframe');
		frame.className = 'split-frame';
		frame.src = getSplitChildUrl(channel);
		frame.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
		frame.title = channel;
		tileElement.appendChild(frame);

		const header = document.createElement('div');
		header.className = 'split-tile-header';

		const nameElement = document.createElement('span');
		nameElement.className = 'split-tile-name';
		nameElement.textContent = channel;
		nameElement.title = getMessageText('A1616');
		header.appendChild(nameElement);

		// Shown only while the chat is hidden (CSS). The click also selects this stream,
		// so its chat is the one that appears.
		const showChatButton = createButton('split-tile-button split-tile-chat', '\u2039');
		showChatButton.title = getMessageText('A1615');
		showChatButton.setAttribute('aria-label', showChatButton.title);
		showChatButton.addEventListener('click', () => setChatHidden(false));
		header.appendChild(showChatButton);

		tileElement.appendChild(header);

		// On the tile itself rather than in the header, which only shows on hover, so closing
		// a stream is always visible.
		const removeButton = createButton('split-tile-button split-tile-remove', '\u00d7');
		removeButton.title = getMessageText('A1617');
		removeButton.setAttribute('aria-label', removeButton.title);
		removeButton.addEventListener('click', event => {
			event.stopPropagation();
			removeTile(tile);
		});
		tileElement.appendChild(removeButton);

		const offlineLabel = document.createElement('div');
		offlineLabel.className = 'split-tile-offline';
		offlineLabel.setAttribute('role', 'status');
		for (const messageKey of [ 'F1627', 'F1628' ]) {
			const line = document.createElement('span');
			line.textContent = getMessageText(messageKey);
			offlineLabel.appendChild(line);
		}
		tileElement.appendChild(offlineLabel);

		// Always visible, so it is clear which streams are heard, and a click mutes or
		// unmutes a stream without picking it.
		const speakerButton = createButton('split-tile-audio', '');
		const speakerIconElement = createToolbarIcon('#svg-mute-false');
		speakerButton.appendChild(speakerIconElement);
		speakerButton.addEventListener('click', event => {
			event.stopPropagation();
			toggleTileMuted(tile);
		});
		tileElement.appendChild(speakerButton);

		const tile = {
			channel,
			element: tileElement,
			frame,
			header,
			nameElement,
			speakerButton,
			speakerIcon: speakerIconElement.children[0],
			isMuted
		};
		tileElement.addEventListener('click', () => {
			if (!_isTileClickSuppressed) {
				selectTile(_tiles.indexOf(tile));
			}
		});
		nameElement.addEventListener('pointerdown', wrapErrors(event => startTileDrag(tile, event)));
		frame.addEventListener('load', () => sendAudioState(tile));
		updateTileMutedState(tile);
		return tile;
	}

	function updateGridLayout() {
		const gridElement = element('split-grid');
		gridElement.classList.toggle('split-count-2', _channels.length === 2);
		gridElement.classList.toggle('split-count-3', _channels.length === 3);
		gridElement.classList.toggle('split-count-4', _channels.length === 4);
		if (_emptyTile) {
			_emptyTile.remove();
			_emptyTile = null;
		}
		if (_channels.length === 3) {
			_emptyTile = createButton('split-tile split-empty', '+');
			_emptyTile.title = getMessageText('F1608');
			_emptyTile.setAttribute('aria-label', _emptyTile.title);
			_emptyTile.addEventListener('click', openDialog);
			gridElement.appendChild(_emptyTile);
		}
		applyTileOrder();
		resizers.updateVisibility(_channels.length);
	}

	// Streams are placed with CSS order, never moved in the page, so they keep playing.
	function applyTileOrder() {
		for (let tileIndex = 0; tileIndex < _tiles.length; ++tileIndex) {
			_tiles[tileIndex].element.style.order = String(tileIndex);
		}
		if (_emptyTile) {
			_emptyTile.style.order = String(_tiles.length);
		}
	}

	function findTileAt(x, y) {
		for (let node = /** @type {Node} */ (document.elementFromPoint(x, y)); node; node = node.parentNode) {
			const tile = _tiles.find(candidate => candidate.element === node);
			if (tile) {
				return tile;
			}
		}
		return null;
	}

	function swapTiles(firstTile, secondTile) {
		const selectedTile = _tiles[_selectedIndex];
		const firstIndex = _tiles.indexOf(firstTile);
		const secondIndex = _tiles.indexOf(secondTile);
		_tiles[firstIndex] = secondTile;
		_tiles[secondIndex] = firstTile;
		_channels[firstIndex] = secondTile.channel;
		_channels[secondIndex] = firstTile.channel;
		_selectedIndex = _tiles.indexOf(selectedTile);
		applyTileOrder();
		updateChatChannelList();
		syncUrl();
	}

	// Dragging a stream's name onto another stream swaps the two. The name keeps the pointer,
	// so the streams' frames do not take the movement.
	function startTileDrag(tile, event) {
		if (event.button !== 0) {
			return;
		}
		const nameElement = tile.nameElement;
		const startX = event.clientX;
		const startY = event.clientY;
		let isDragging = false;
		let target = null;
		if (typeof nameElement.setPointerCapture == 'function') {
			nameElement.setPointerCapture(event.pointerId);
		}
		const setTarget = newTarget => {
			if (newTarget !== target) {
				if (target) {
					target.element.classList.remove('tile-drop-target');
				}
				target = newTarget;
				if (target) {
					target.element.classList.add('tile-drop-target');
				}
			}
		};
		const handleMove = wrapErrors(moveEvent => {
			if (!isDragging) {
				if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < tileDragThreshold) {
					return;
				}
				isDragging = true;
				getGridElement().classList.add('split-dragging');
				tile.element.classList.add('tile-dragged');
			}
			const over = findTileAt(moveEvent.clientX, moveEvent.clientY);
			setTarget(over === tile ? null : over);
		});
		const finish = isDropped => wrapErrors(() => {
			nameElement.removeEventListener('pointermove', handleMove);
			nameElement.removeEventListener('pointerup', handleUp);
			nameElement.removeEventListener('pointercancel', handleCancel);
			if (!isDragging) {
				return;
			}
			const dropTarget = target;
			setTarget(null);
			getGridElement().classList.remove('split-dragging');
			tile.element.classList.remove('tile-dragged');
			if (isDropped && dropTarget && _tiles.includes(dropTarget)) {
				swapTiles(tile, dropTarget);
			}
			_isTileClickSuppressed = true;
			setTimeout(() => {
				_isTileClickSuppressed = false;
			}, 0);
		});
		const handleUp = finish(true);
		const handleCancel = finish(false);
		nameElement.addEventListener('pointermove', handleMove);
		nameElement.addEventListener('pointerup', handleUp);
		nameElement.addEventListener('pointercancel', handleCancel);
	}

	// One tab per stream above the split chat.
	function updateChatChannelList() {
		if (!_chatTabs) {
			return;
		}
		for (const tab of [ ..._chatTabs.children ]) {
			tab.remove();
		}
		for (const channel of _channels) {
			const tab = createButton('split-chat-tab', channel, channel);
			tab.setAttribute('role', 'tab');
			tab.addEventListener('click', () => selectTile(_channels.indexOf(channel)));
			_chatTabs.appendChild(tab);
		}
		updateChatTabs();
	}

	function updateChatTabs() {
		if (!_chatTabs) {
			return;
		}
		for (const tab of _chatTabs.children) {
			tab.setAttribute('aria-selected', String(tab.textContent === _channels[_selectedIndex]));
		}
	}

	function updateChatFrame() {
		if (!_chatFrame || _isDarkTheme === null || _selectedIndex < 0 || _selectedIndex >= _channels.length) {
			return;
		}
		const channel = _channels[_selectedIndex];
		const address = getChatUrl(channel, settings.get('isFullChat'), _isDarkTheme, settings.get('shouldDimChat'));
		if (_chatFrame.src !== address) {
			_chatFrame.src = address;
		}
	}

	function handleSplitKey(code) {
		if (code === 'KeyG') {
			setLayout(settings.get('splitLayout') === 'focus' ? 'grid' : 'focus');
			return true;
		}
		const index = Number(code.slice(-1)) - 1;
		if (index >= _channels.length) {
			return false;
		}
		selectTile(index);
		return true;
	}

	// A setting changed in one of the streams' settings windows.
	function handleSettingsSynced(names) {
		if (names.includes('interfaceLanguage')) {
			location.reload();
			return;
		}
		if (names.includes('isFullChat') || names.includes('shouldDimChat')) {
			updateChatFrame();
		}
	}

	function selectTile(index) {
		if (index < 0 || index >= _channels.length) {
			return;
		}
		_selectedIndex = index;
		for (let tileIndex = 0; tileIndex < _tiles.length; ++tileIndex) {
			_tiles[tileIndex].element.classList.toggle('tile-selected', tileIndex === index);
		}
		updateChatTabs();
		applyLayout();
		updateChatFrame();
	}

	// In the focus layout the selected stream is the main one. Streams are placed with CSS
	// classes, never moved in the page: moving an iframe reloads its stream.
	function applyLayout() {
		const isFocus = settings.get('splitLayout') === 'focus';
		getGridElement().classList.toggle('split-layout-focus', isFocus);
		// A new main stream is unmuted when it changes, and no stream is muted for it:
		// each stream's speaker button mutes it.
		const mainChannel = isFocus ? _channels[_selectedIndex] || '' : '';
		if (mainChannel !== _mainChannel) {
			_mainChannel = mainChannel;
			if (isFocus && _tiles[_selectedIndex]) {
				setTileMuted(_tiles[_selectedIndex], false);
			}
		}
		for (let tileIndex = 0; tileIndex < _tiles.length; ++tileIndex) {
			_tiles[tileIndex].element.classList.toggle('tile-main', isFocus && tileIndex === _selectedIndex);
		}
		applyStripPosition();
	}

	// Small streams go beside the main one on wide windows (16:9 and wider) and below it otherwise.
	const sideStripMinAspectRatio = 1.5;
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
	function createToolbarIcon(path) {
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
	// Actions for the whole split view: [ action, icon, tooltip, handler ].
	/** @type {[ string, string, string, () => void ][]} */
	/** @type {[ string, string, string, () => void ][]} */
	const toolbarActions = [
		[ 'fullscreen', '#svg-fullscreen-false', 'A0511', () => {
			if (_isFullscreen) {
				fullscreenMode.disable();
			} else {
				fullscreenMode.enable();
			}
		} ],
		[ 'settings', '#svg-settings', 'A0510', () => {
			const tile = _tiles[_selectedIndex];
			if (tile) {
				postToChild(tile, { type: splitOpenSettingsMessage });
			}
		} ]
	];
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
		for (const [ action, iconPath, titleKey, handler ] of toolbarActions) {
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
		const isShown = _isToolbarHeld || _toolbarTip !== null || _toolbarHideTimer !== 0 || _tiles.some(tile => tile.isControlsVisible);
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
						button.setAttribute('aria-pressed', String(_isFullscreen));
						// The player's own icons: enter while windowed, exit while fullscreen.
						for (const icon of button.children) {
							for (const use of icon.children) {
								use.setAttribute('href', `#svg-fullscreen-${_isFullscreen}`);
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

	function applyStripPosition() {
		const isFocus = settings.get('splitLayout') === 'focus';
		const position = settings.get('splitStripPosition');
		let isSide = position === 'side';
		if (position === 'auto') {
			const rect = getGridElement().getBoundingClientRect();
			isSide = rect.height > 0 && rect.width / rect.height >= sideStripMinAspectRatio;
		}
		getGridElement().classList.toggle('split-strip-side', isFocus && isSide);
		getGridElement().classList.toggle('split-strip-bottom', isFocus && !isSide);
		resizers.setStripOrientation(isSide);
		updateToolbar();
	}

	function setStripPosition(position) {
		settings.set('splitStripPosition', position);
		applyStripPosition();
	}

	function setLayout(layout) {
		settings.set('splitLayout', layout);
		applyLayout();
	}

	function syncUrl() {
		history.replaceState(null, '', getSplitPlayerUrl(_channels));
		document.title = _channels.join(' + ');
	}

	function addTile(channel, isMuted = true) {
		const tile = createTile(channel, isMuted);
		_tiles.push(tile);
		_channels.push(channel);
		element('split-grid').appendChild(tile.element);
		updateGridLayout();
		updateChatChannelList();
		return tile;
	}

	function removeTile(tile) {
		const tileIndex = _tiles.indexOf(tile);
		if (tileIndex === -1) {
			return;
		}
		resizers.cancelDrags();
		if (_channels.length <= 2) {
			const remainingIndex = tileIndex === 0 ? 1 : 0;
			location.replace(getPlayerUrl(_channels[remainingIndex]));
			return;
		}
		_tiles.splice(tileIndex, 1);
		_channels.splice(tileIndex, 1);
		tile.element.remove();
		if (_selectedIndex >= _channels.length) {
			_selectedIndex = _channels.length - 1;
		} else if (_selectedIndex > tileIndex) {
			--_selectedIndex;
		} else if (_selectedIndex === tileIndex) {
			_selectedIndex = Math.min(tileIndex, _channels.length - 1);
		}
		updateGridLayout();
		updateChatChannelList();
		selectTile(_selectedIndex);
		syncUrl();
		updateToolbarVisibility();
	}

	function handleRaid(channel) {
		const channelCode = isNonEmptyString(channel) ? channel.trim().replace(/^@/, '').toLowerCase() : '';
		if (!_isParent || !isNonEmptyString(channelCode) || _channels.includes(channelCode)) {
			return;
		}
		const tile = _tiles[_selectedIndex];
		if (tile) {
			log.logOk(`[Split] Raid on ${tile.channel}, following to ${channelCode}`);
			replaceTileChannel(tile, channelCode);
		}
	}

	function replaceTileChannel(tile, channel) {
		if (!isNonEmptyString(channel) || _channels.includes(channel) || tile.channel === channel) {
			return;
		}
		const tileIndex = _tiles.indexOf(tile);
		if (tileIndex === -1) {
			return;
		}
		log.logOk(`[Split] Replacing ${tile.channel} with ${channel}`);
		tile.channel = channel;
		tile.element.dataset.channel = channel;
		tile.nameElement.textContent = channel;
		tile.frame.title = channel;
		tile.frame.src = getSplitChildUrl(channel);
		_channels[tileIndex] = channel;
		if (_selectedIndex === tileIndex) {
			updateChatChannelList();
			updateChatFrame();
		} else {
			updateChatChannelList();
		}
		syncUrl();
	}

	function handleChildMessage(event) {
		if (event.origin !== location.origin || !isObject(event.data)) {
			return;
		}
		const tile = _tiles.find(tileItem => tileItem.frame.contentWindow === event.source);
		if (!tile) {
			return;
		}
		switch (event.data.type) {
		  case splitReadyMessage:
			sendAudioState(tile);
			sendFullscreenState(tile);
			break;

		  case splitFullscreenMessage:
			// The stream's click allows this frame to request fullscreen too.
			if (event.data.enabled) {
				fullscreenMode.enable();
			} else {
				fullscreenMode.disable();
			}
			break;

		  case splitSelectMessage:
			if (!(event.data.fromControls && settings.get('splitLayout') === 'focus')) {
				selectTile(_tiles.indexOf(tile));
			}
			break;

		  case splitKeyMessage:
			if (typeof event.data.code == 'string' && splitKeyPattern.test(event.data.code)) {
				handleSplitKey(event.data.code);
			}
			break;

		  case splitStateMessage:
			tile.element.classList.toggle('tile-offline', Boolean(event.data.ended));
			break;

		  case splitWindowMessage:
			tile.element.classList.toggle('tile-window-open', Boolean(event.data.open));
			break;

		  case splitControlsMessage:
			tile.isControlsVisible = Boolean(event.data.visible);
			updateToolbarVisibility();
			break;

		  case splitMuteMessage:
			if (typeof event.data.muted == 'boolean') {
				setTileMuted(tile, event.data.muted);
			} else {
				toggleTileMuted(tile);
			}
			break;
		}
	}

	function handleDialogConfirm() {
		const inputElement = element('split-channel-input');
		const inputChannels = parseChannelList(inputElement.value);
		const baseChannels = _isParent ? _channels.slice() : getLocationChannelList();
		if (inputChannels.length === 0) {
			showDialogError('F1609');
			return;
		}
		const combinedChannels = baseChannels.slice();
		for (const channel of inputChannels) {
			if (!combinedChannels.includes(channel) && combinedChannels.length < maxSplitChannels) {
				combinedChannels.push(channel);
			}
		}
		if (combinedChannels.length === baseChannels.length) {
			showDialogError(combinedChannels.length >= maxSplitChannels ? 'F1606' : 'F1609');
			return;
		}
		if (_isParent) {
			for (const channel of combinedChannels.slice(baseChannels.length)) {
				addTile(channel);
			}
			selectTile(_selectedIndex);
			syncUrl();
			closeDialog();
		} else {
			location.href = getSplitPlayerUrl(combinedChannels);
		}
	}

	function showDialogError(messageKey) {
		const errorElement = element('split-channel-error');
		errorElement.textContent = getMessageText(messageKey);
	}

	function openDialog() {
		const dialogElement = element('split-dialog');
		const inputElement = element('split-channel-input');
		const errorElement = element('split-channel-error');
		errorElement.textContent = '';
		inputElement.value = '';
		dialogElement.removeAttribute('hidden');
		_dialogIsOpen = true;
		inputElement.focus();
	}

	function closeDialog() {
		element('split-dialog').setAttribute('hidden', '');
		_dialogIsOpen = false;
	}

	function setupDialog() {
		if (_isDialogInitialized) {
			return;
		}
		_isDialogInitialized = true;
		element('split-channel-input').placeholder = getMessageText('A1607');
		element('split-channel-add').addEventListener('click', handleDialogConfirm);
		element('split-channel-cancel').addEventListener('click', closeDialog);
		element('split-channel-input').addEventListener('keydown', event => {
			if (event.key === 'Enter') {
				event.preventDefault();
				event.stopPropagation();
				handleDialogConfirm();
			} else if (event.key === 'Escape') {
				event.preventDefault();
				event.stopPropagation();
				closeDialog();
			}
		});
		document.addEventListener('keydown', event => {
			if (_dialogIsOpen && event.key === 'Escape') {
				closeDialog();
			}
		});
	}

	function start() {
		setupDialog();
		element('toggle-split').addEventListener('click', openDialog);
	}

	function startChild(applyVolume) {
		_isChild = true;
		document.body.classList.add('split-child');
		splitAudio.isChild = true;
		splitAudio.isMuted = true;
		function applyMutedState() {
			if (typeof applyVolume == 'function') {
				applyVolume();
			} else {
				const mediaElement = /** @type {HTMLMediaElement} */ (document.getElementById('eye'));
				if (mediaElement) {
					mediaElement.muted = splitAudio.isMuted;
				}
			}
		}
		window.addEventListener('message', wrapErrors(event => {
			if (event.origin !== location.origin || !isObject(event.data)) {
				return;
			}
			if (event.data.type === splitAudioMessage) {
				splitAudio.isMuted = Boolean(event.data.muted);
				applyMutedState();
			} else if (event.data.type === splitFullscreenStateMessage) {
				fullscreenMode.setRemoteState(Boolean(event.data.enabled));
			} else if (event.data.type === splitOpenSettingsMessage) {
				// The button is hidden in split view; clicking it keeps the usual window handling.
				const settingsButton = /** @type {HTMLElement} */ (document.querySelector('[data-window-toggle="settings"]'));
				if (settingsButton) {
					settingsButton.click();
				}
			}
		}));
		// The player hides its controls by adding auto-hide to the page.
		document.addEventListener('keydown', wrapErrors(event => {
			const code = getSplitKey(event);
			if (code) {
				window.parent.postMessage({ type: splitKeyMessage, code }, location.origin);
			}
		}));
		// An open window (settings, menu) is marked with data-window-opened.
		let isControlsVisible = null;
		let isWindowOpen = null;
		let isEnded = null;
		const reportControls = () => {
			const isVisible = !document.body.classList.contains('auto-hide');
			if (isVisible !== isControlsVisible) {
				isControlsVisible = isVisible;
				window.parent.postMessage({ type: splitControlsMessage, visible: isVisible }, location.origin);
			}
			const isOpen = Boolean(document.body.getAttribute('data-window-opened'));
			if (isOpen !== isWindowOpen) {
				isWindowOpen = isOpen;
				window.parent.postMessage({ type: splitWindowMessage, open: isOpen }, location.origin);
			}
			const isStreamEnded = document.body.getAttribute('data-state') === endedStateText;
			if (isStreamEnded !== isEnded) {
				isEnded = isStreamEnded;
				window.parent.postMessage({ type: splitStateMessage, ended: isStreamEnded }, location.origin);
			}
		};
		if (typeof MutationObserver == 'function') {
			new MutationObserver(wrapErrors(reportControls)).observe(document.body, { attributes: true, attributeFilter: [ 'class', 'data-window-opened', 'data-state' ] });
		}
		reportControls();
		fullscreenMode.delegateToParent(isEnabled => {
			window.parent.postMessage({
				type: splitFullscreenMessage,
				enabled: isEnabled
			}, location.origin);
		});
		// A click also focuses the stream; that focus was already reported by the click.
		let isPointerPressed = false;
		document.addEventListener('pointerdown', event => {
			isPointerPressed = true;
			setTimeout(() => {
				isPointerPressed = false;
			}, 0);
			reportSelect(event);
		}, {
			capture: true,
			passive: true
		});
		window.addEventListener('focus', () => {
			if (!isPointerPressed) {
				reportSelect();
			}
		});
		applyMutedState();
		window.parent.postMessage({
			type: splitReadyMessage,
			channel: getLocationChannelList()[0] || ''
		}, location.origin);
	}

	function startThemeSync() {
		readChatTheme().then(wrapErrors(themeValue => {
			_isDarkTheme = themeValue === 'dark';
			updateChatFrame();
		}));
		// Later changes are only remembered for the next chat load: the open chat frame
		// restyles itself (src/content/chatTheme.js), and reloading it would lose the chat.
		watchChatTheme(wrapErrors(themeValue => {
			_isDarkTheme = themeValue === 'dark';
		}));
	}

	function setChatHidden(isHidden) {
		document.body.classList.toggle('split-chat-hidden', isHidden);
		settings.set('splitChatHidden', isHidden);
	}

	function startParent(channelList) {
		_isParent = true;
		const channelsToStart = channelList.slice(0, maxSplitChannels);
		if (channelsToStart.length < 2) {
			location.replace(getPlayerUrl(channelsToStart[0] || 'channel'));
			return;
		}
		_channels = [];
		document.body.classList.add('split-mode');
		showElement('split-view', true);
		_chatFrame = element('split-chat');
		_chatTabs = element('split-chat-tabs');
		resizers.setup();
		element('split-add').addEventListener('click', openDialog);
		// Hidden, not unloaded: the chat frame keeps running, so showing it again is instant.
		document.body.classList.toggle('split-chat-hidden', settings.get('splitChatHidden'));
		element('split-chat-hide').addEventListener('click', () => setChatHidden(true));
		setupToolbar();
		// The split area also changes shape when the chat is hidden or resized, not only with the window.
		if (typeof ResizeObserver == 'function') {
			new ResizeObserver(wrapErrors(applyStripPosition)).observe(getGridElement());
		} else {
			window.addEventListener('resize', wrapErrors(applyStripPosition));
		}
		setupDialog();
		window.addEventListener('message', wrapErrors(handleChildMessage));
		events.addHandler('fullscreen-mode-changed', handleFullscreenChange);
		events.addHandler('settings-synced', handleSettingsSynced);
		document.addEventListener('keydown', wrapErrors(event => {
			const code = getSplitKey(event);
			if (code && handleSplitKey(code)) {
				event.preventDefault();
			}
		}));
		startThemeSync();
		for (let index = 0; index < channelsToStart.length; ++index) {
			addTile(channelsToStart[index], index !== 0);
		}
		selectTile(0);
		updateGridLayout();
		syncUrl();
	}

	return {
		handleRaid,
		isChild,
		isParent,
		openDialog,
		requestMute,
		start,
		startChild,
		startParent
	};
}
