// The dialog that adds streams to the split view, from the split view or from a single stream.
import { element, maxSplitChannels, parseChannelList } from '../../shared/helpers.js';
import { getMessageText } from '../../shared/messages.js';
import { showElement } from '../dom.js';

/**
 * @param {object} view
 * @param {() => string[]} view.getChannels The streams shown now.
 * @param {(newChannels: string[], allChannels: string[]) => void} view.addChannels Called with the channels
 *   the user added, and with all of them.
 * @param {() => Promise<{ channels: { login: string, name: string }[] } | null>} [view.getFollowedLive] The
 *   viewer's followed live channels, offered under the input.
 */
export function createSplitDialog({ getChannels, addChannels, getFollowedLive }) {
	let _dialogIsOpen = false;
	let _isDialogInitialized = false;

	function handleDialogConfirm() {
		addInputChannels(parseChannelList(element('split-channel-input').value));
	}

	// Adds one channel without the dialog, from the Following window. The dialog opens only to say
	// why it could not be added.
	function addChannel(channel) {
		if (!addInputChannels(parseChannelList(channel))) {
			const errorText = element('split-channel-error').textContent;
			openDialog();
			element('split-channel-error').textContent = errorText;
		}
	}

	function addInputChannels(inputChannels) {
		const baseChannels = getChannels();
		if (inputChannels.length === 0) {
			showDialogError('F1609');
			return false;
		}
		const combinedChannels = baseChannels.slice();
		for (const channel of inputChannels) {
			if (!combinedChannels.includes(channel) && combinedChannels.length < maxSplitChannels) {
				combinedChannels.push(channel);
			}
		}
		if (combinedChannels.length === baseChannels.length) {
			showDialogError(combinedChannels.length >= maxSplitChannels ? 'F1606' : 'F1609');
			return false;
		}
		addChannels(combinedChannels.slice(baseChannels.length), combinedChannels);
		return true;
	}

	// Followed live channels not shown yet, as buttons that put them in the input or take them out,
	// only as many as the split view has places left.
	function showFollowedChannels() {
		const row = element('split-followed');
		row.textContent = '';
		showElement('split-followed', false);
		if (!getFollowedLive) {
			return;
		}
		Promise.resolve().then(getFollowedLive).then(answer => {
			const shown = getChannels();
			const freeCount = maxSplitChannels - shown.length;
			const channels = answer && freeCount > 0 ? answer.channels.filter(channel => !shown.includes(channel.login)) : [];
			const inputElement = element('split-channel-input');
			const buttons = channels.map(channel => {
				const button = document.createElement('button');
				button.type = 'button';
				button.className = 'split-followed-channel';
				button.textContent = channel.name;
				button.addEventListener('click', () => {
					const inputChannels = parseChannelList(inputElement.value);
					const index = inputChannels.indexOf(channel.login);
					if (index !== -1) {
						inputChannels.splice(index, 1);
					} else if (inputChannels.length >= freeCount) {
						showDialogError('F1606');
						return;
					} else {
						inputChannels.push(channel.login);
					}
					inputElement.value = inputChannels.join(', ');
					element('split-channel-error').textContent = '';
					updateButtons();
					inputElement.focus();
				});
				row.appendChild(button);
				return { button, login: channel.login };
			});
			function updateButtons() {
				const inputChannels = parseChannelList(inputElement.value);
				for (const { button, login } of buttons) {
					const isChosen = inputChannels.includes(login);
					button.setAttribute('aria-pressed', String(isChosen));
					button.disabled = !isChosen && inputChannels.length >= freeCount;
				}
			}
			inputElement.addEventListener('input', updateButtons);
			updateButtons();
			showElement('split-followed', buttons.length !== 0);
		}).catch(() => {});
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
		showFollowedChannels();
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

	return {
		setup: setupDialog,
		open: openDialog,
		close: closeDialog,
		addChannel
	};
}
