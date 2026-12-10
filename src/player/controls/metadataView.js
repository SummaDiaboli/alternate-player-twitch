// The channel, viewer and stream details on the player's panel, from Twitch's metadata.
import { assert, element, isNonEmptyString } from '../../shared/helpers.js';
import { i18n } from '../../shared/i18n.js';
import { getMessageText } from '../../shared/messages.js';
import { mediaQuery } from '../app.js';
import { SUBSCRIPTION_UPDATING, subscriptionNotify } from '../constants.js';
import { setDocumentTitle, showElement } from '../dom.js';

export function showChannelMetadata(metadata) {
	if (metadata.name !== void 0) {
		setDocumentTitle(`${metadata.name} - Alternate Player for Twitch.tv`);
		element('channel-name').textContent = metadata.name;
	}
	if (metadata.avatarUrl !== void 0) {
		assert(metadata.avatarUrl);
		element('channel-avatar').src = metadata.avatarUrl;
	}
	if (metadata.descriptionText !== void 0) {
		element('channel-description').textContent = metadata.descriptionText || '';
	}
	if (metadata.languageCode !== void 0) {
		const elementRef = element('channel-language');
		if (metadata.languageCode) {
			elementRef.textContent = i18n.getLanguageName(metadata.languageCode);
			showElement(elementRef.parentNode, true);
		} else {
			showElement(elementRef.parentNode, false);
		}
	}
	if (metadata.subscriberCount !== void 0) {
		const elementRef = element('channel-subscribers');
		if (Number.isFinite(metadata.subscriberCount)) {
			elementRef.textContent = i18n.formatNumber(metadata.subscriberCount);
			showElement(elementRef.parentNode, true);
		} else {
			showElement(elementRef.parentNode, false);
		}
	}
	if (metadata.channelCreatedAt !== void 0) {
		const elementRef = element('channel-created');
		if (Number.isFinite(metadata.channelCreatedAt)) {
			elementRef.textContent = i18n.formatDate(metadata.channelCreatedAt);
			showElement(elementRef.parentNode, true);
		} else {
			showElement(elementRef.parentNode, false);
		}
	}
	if (metadata.commandsMap !== void 0) {
		showLinksArray(metadata.commandsMap, 'channel-commands');
	}
}
function showLinksArray(linksModule, insert) {
	const insertElement = element(insert);
	if (linksModule.length === 0) {
		showElement(insertElement.parentNode, false);
	} else {
		const fragment = document.createDocumentFragment();
		for (let linkObject, yMarker = 0; linkObject = linksModule[yMarker]; ++yMarker) {
			if (yMarker !== 0) {
				fragment.appendChild(document.createTextNode(', '));
			}
			assert(isNonEmptyString(linkObject.address) && isNonEmptyString(linkObject.name));
			const linkElement = document.createElement('a');
			linkElement.href = linkObject.address;
			linkElement.rel = 'noopener noreferrer';
			linkElement.target = '_blank';
			if (linkObject.descriptionText) {
				linkElement.className = 'channel-link';
				linkElement.title = linkObject.descriptionText;
			}
			linkElement.textContent = linkObject.name;
			fragment.appendChild(linkElement);
		}
		insertElement.textContent = '';
		insertElement.appendChild(fragment);
		showElement(insertElement.parentNode, true);
	}
}
export function showViewerMetadata(metadata) {
	if (metadata.name !== void 0) {
		if (metadata.name !== '') {
			element('viewer-name').textContent = metadata.name;
		} else {
			i18n.InsertAdjacentHtmlMessage('viewer-name', 'content', 'F0590');
		}
	}
	if (metadata.subscriptionCount !== void 0) {
		const elementRef = element('viewer-subscription');
		if (metadata.subscriptionCount === SUBSCRIPTION_UPDATING) {
			elementRef.classList.add('updating');
		} else {
			elementRef.classList.remove('updating');
			elementRef.setAttribute('data-subscription', metadata.subscriptionCount);
			element('viewer-notify').checked = metadata.subscriptionCount === subscriptionNotify;
		}
	}
}
// [ text, tooltip, whether it is live ] for each type of stream.
const _streamTypes = {
	completed: [ 'J0145', 'J0100', false ],
	live: [ 'J0146', 'J0149', true ],
	replay: [ 'J0147', 'J0150', false ]
};
export function showStreamMetadata(metadata) {
	if (metadata.streamType !== void 0) {
		const elementRef = element('stream-type');
		if (typeof metadata.streamType == 'string') {
			assert(_streamTypes.hasOwnProperty(metadata.streamType));
			elementRef.textContent = getMessageText(_streamTypes[metadata.streamType][0]);
			elementRef.parentElement.title = getMessageText(_streamTypes[metadata.streamType][1]);
			elementRef.classList.toggle('live-stream', _streamTypes[metadata.streamType][2]);
			showElement(elementRef.parentElement, true);
		} else {
			showElement(elementRef.parentElement, false);
		}
		mediaQuery.refreshFast();
	}
	if (metadata.streamTitle !== void 0) {
		assert(metadata.streamTitle !== null);
		const elementRef = element('stream-title');
		elementRef.title = metadata.streamTitle + getMessageText('J0101');
		elementRef.textContent = metadata.streamTitle;
		mediaQuery.refreshFast();
	}
	if (metadata.gameTitle !== void 0) {
		const elementRef = element('stream-category');
		if (metadata.gameTitle) {
			elementRef.textContent = metadata.gameTitle;
			elementRef.title = elementRef.previousElementSibling.title = metadata.gameTitle + getMessageText('J0102');
			if (metadata.gameAddress) {
				elementRef.href = metadata.gameAddress;
			} else {
				elementRef.removeAttribute('href');
			}
			showElement(elementRef, true);
			showElement(elementRef.previousElementSibling, true);
		} else {
			showElement(elementRef, false);
			showElement(elementRef.previousElementSibling, false);
		}
		mediaQuery.refreshFast();
	}
	if (metadata.viewerCount !== void 0) {
		const elementRef = element('viewer-count');
		if (Number.isFinite(metadata.viewerCount) && metadata.viewerCount >= 0) {
			elementRef.textContent = i18n.formatNumber(metadata.viewerCount);
			showElement(elementRef, true);
			showElement(elementRef.previousElementSibling, true);
		} else {
			showElement(elementRef, false);
			showElement(elementRef.previousElementSibling, false);
		}
		mediaQuery.refreshFast();
	}
	if (metadata.streamDuration !== void 0) {
		element('position').textContent = Number.isFinite(metadata.streamDuration) && metadata.streamDuration >= 0 ? i18n.secondsToString(metadata.streamDuration / 1e3, false) : '';
	}
}
