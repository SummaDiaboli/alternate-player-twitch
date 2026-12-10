// The dialog that adds streams to the split view, from the split view or from a single stream.
import { element, maxSplitChannels, parseChannelList } from '../../shared/helpers.js';
import { getMessageText } from '../../shared/messages.js';

/**
 * @param {object} view
 * @param {() => string[]} view.getChannels The streams shown now.
 * @param {(newChannels: string[], allChannels: string[]) => void} view.addChannels Called with the channels
 *   the user added, and with all of them.
 */
export function createSplitDialog({ getChannels, addChannels }) {
	let _dialogIsOpen = false;
	let _isDialogInitialized = false;

	function handleDialogConfirm() {
		const inputElement = element('split-channel-input');
		const inputChannels = parseChannelList(inputElement.value);
		const baseChannels = getChannels();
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
		addChannels(combinedChannels.slice(baseChannels.length), combinedChannels);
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

	return {
		setup: setupDialog,
		open: openDialog,
		close: closeDialog
	};
}
