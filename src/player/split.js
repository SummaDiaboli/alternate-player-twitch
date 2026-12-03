// @ts-nocheck: checked after the module split.
'use strict';

(function () {
	const create = () => (() => {
		const splitReadyMessage = 'tw5-split-ready';
		const splitAudioMessage = 'tw5-split-audio';
		const splitSelectMessage = 'tw5-split-select';
		const splitMuteMessage = 'tw5-split-mute';
		let _isParent = false;
		let _isChild = false;
		let _channels = [];
		let _tiles = [];
		let _selectedIndex = 0;
		let _chatFrame = null;
		let _chatChannelSelect = null;
		let _emptyTile = null;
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

		function reportSelect() {
			if (_isChild) {
				window.parent.postMessage({
					type: splitSelectMessage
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

		function updateMuteButton(tile) {
			tile.muteButton.title = TW5.messages.getMessageText(tile.isMuted ? 'J0109' : 'J0108');
			tile.muteButton.setAttribute('aria-label', tile.muteButton.title);
			const useElement = tile.muteButton.querySelector('use');
			if (useElement) {
				useElement.setAttribute('href', tile.isMuted ? '#svg-mute-true' : '#svg-mute-false');
			}
			tile.element.classList.toggle('tile-muted', tile.isMuted);
		}

		function toggleTileMuted(tile) {
			setTileMuted(tile, !tile.isMuted);
		}

		function setTileMuted(tile, isMuted) {
			if (tile.isMuted === isMuted) {
				return;
			}
			tile.isMuted = isMuted;
			updateMuteButton(tile);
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
			header.appendChild(nameElement);

			const muteButton = document.createElement('button');
			muteButton.type = 'button';
			muteButton.className = 'split-tile-button split-tile-mute';
			const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
			const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
			use.setAttribute('href', '#svg-mute-false');
			svg.appendChild(use);
			muteButton.appendChild(svg);
			muteButton.addEventListener('click', event => {
				event.stopPropagation();
				toggleTileMuted(tile);
			});
			header.appendChild(muteButton);

			const removeButton = createButton('split-tile-button split-tile-remove', '\u00d7');
			removeButton.title = TW5.messages.getMessageText('F1604');
			removeButton.setAttribute('aria-label', removeButton.title);
			removeButton.addEventListener('click', event => {
				event.stopPropagation();
				removeTile(tile);
			});
			header.appendChild(removeButton);
			tileElement.appendChild(header);

			const tile = {
				channel,
				element: tileElement,
				frame,
				header,
				nameElement,
				muteButton,
				isMuted
			};
			tileElement.addEventListener('click', () => selectTile(_tiles.indexOf(tile)));
			frame.addEventListener('load', () => sendAudioState(tile));
			updateMuteButton(tile);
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
				_emptyTile.title = TW5.messages.getMessageText('F1608');
				_emptyTile.setAttribute('aria-label', _emptyTile.title);
				_emptyTile.addEventListener('click', openDialog);
				gridElement.appendChild(_emptyTile);
			}
		}

		function updateChatChannelList() {
			if (!_chatChannelSelect) {
				return;
			}
			_chatChannelSelect.textContent = '';
			for (const channel of _channels) {
				_chatChannelSelect.add(new Option(channel, channel, false, false));
			}
			if (_selectedIndex >= 0 && _selectedIndex < _channels.length) {
				_chatChannelSelect.value = _channels[_selectedIndex];
			}
		}

		function updateChatFrame() {
			if (!_chatFrame || _selectedIndex < 0 || _selectedIndex >= _channels.length) {
				return;
			}
			const channel = _channels[_selectedIndex];
			const address = getChatUrl(channel, settings.get('isFullChat'), false, settings.get('shouldDimChat'));
			if (_chatFrame.src !== address) {
				_chatFrame.src = address;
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
			if (_chatChannelSelect) {
				_chatChannelSelect.value = _channels[index];
			}
			updateChatFrame();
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
				break;

			  case splitSelectMessage:
				selectTile(_tiles.indexOf(tile));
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
			errorElement.textContent = TW5.messages.getMessageText(messageKey);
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
			element('split-channel-input').placeholder = TW5.messages.getMessageText('A1607');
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
			TW5.player.splitAudio = {
				isChild: true,
				isMuted: true
			};
			function applyMutedState() {
				if (typeof applyVolume == 'function') {
					applyVolume();
				} else {
					const mediaElement = document.getElementById('eye');
					if (mediaElement) {
						mediaElement.muted = TW5.player.splitAudio.isMuted;
					}
				}
			}
			window.addEventListener('message', wrapErrors(event => {
				if (event.origin !== location.origin || !isObject(event.data) || event.data.type !== splitAudioMessage) {
					return;
				}
				TW5.player.splitAudio.isMuted = Boolean(event.data.muted);
				applyMutedState();
			}));
			document.addEventListener('pointerdown', reportSelect, {
				capture: true,
				passive: true
			});
			window.addEventListener('focus', reportSelect);
			applyMutedState();
			window.parent.postMessage({
				type: splitReadyMessage,
				channel: getLocationChannelList()[0] || ''
			}, location.origin);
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
			_chatChannelSelect = element('split-chat-channel');
			_chatChannelSelect.addEventListener('change', () => {
				selectTile(_channels.indexOf(_chatChannelSelect.value));
			});
			const chatPanelElement = element('split-chat-panel');
			chatPanelElement.style.flexBasis = `${settings.get('chatPanelWidth')}px`;
			element('split-add').addEventListener('click', openDialog);
			setupDialog();
			window.addEventListener('message', wrapErrors(handleChildMessage));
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
	})();

	TW5.player = TW5.player || {};
	TW5.player.split = { create };
})();
