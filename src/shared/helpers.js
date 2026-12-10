// @ts-nocheck: checked after the module split.
import { errorReporter, globalIsWorkFinished } from './state.js';

// True in the content scripts on Twitch's pages, false on the extension's own pages.
export const isContentScript = !globalThis.location || location.protocol !== 'chrome-extension:';

export const urlNoRedirect = 'twitch5=0';

// Twitch's public web client ID, sent with every GQL request.
export const twitchClientId = 'kimne78kx3ncx6brgo4mv6wki5h1ko';

// chrome.storage key of the chat theme, shared by Twitch's chat pages, the player and split view.
export const chatThemeStorageKey = 'tw5ChatTheme';

export const leftButton = 0;

export const middleButton = 1;

export const leftButtonPressed = 1;

export const passiveHandler = {
	passive: true
};

export const minSettingValue = Number.MIN_SAFE_INTEGER + 1e3;

export const maxSettingValue = Number.MAX_SAFE_INTEGER - 1e3;

export const autoTune = Number.MIN_SAFE_INTEGER;

export const minVolume = 1;

export const maxVolume = 100;

export const maxAmplifiedVolume = 200;

export const volumeUpKeyStep = 4;

export const volumeDownKeyStep = 2;

export const chatUnloaded = 0;

export const chatHidden = 1;

export const chatPanel = 2;

export const topSide = 1;

export const rightSide = 2;

export const bottomSide = 3;

export const leftSide = 4;

export const minRepeatDuration = 30;

export const maxRepeatDuration = 300;

export const minBufferSize = 1.5;

export const maxBufferSize = 30;

export const minBufferStretch = 9;

export const maxBufferStretch = 30;

export const bufferOverflow = maxBufferSize + maxBufferStretch;

export const placeholder = () => {};

export function assert(conditionValue) {
	if (!conditionValue) {
		throw new Error('Assertion failed');
	}
}

export function wrapErrors(callbackFunction) {
	return function() {
		if (globalIsWorkFinished) {
			return;
		}
		try {
			return callbackFunction.apply(this, arguments);
		} catch (exception) {
			errorReporter.exceptionCaught(exception);
		}
	};
}

export function convertExceptionToString(exception) {
	return exception instanceof Error ? exception.stack : `[typeof ${typeof exception}] ${new Error(exception).stack}`;
}

export function type(value) {
	return value === null ? 'null' : typeof value;
}

export function thisNumber(value) {
	return typeof value == 'number' && value == value;
}

export function isObject(value) {
	return typeof value == 'object' && value !== null;
}

export function isNonEmptyString(value) {
	return typeof value == 'string' && value !== '';
}

export function clampStringLength(stringValue, maxLength) {
	return stringValue.length <= maxLength ? stringValue : `${stringValue.slice(0, maxLength)}---8<---${stringValue.length - maxLength}`;
}

export function isMobileDevice() {
	if (!isMobileDevice.hasOwnProperty('_result')) {
		isMobileDevice._result = navigator.userAgentData ? navigator.userAgentData.mobile : navigator.userAgent.includes('Android');
	}
	return isMobileDevice._result;
}

export function element(elementValue) {
	const elementItem = typeof elementValue == 'string' ? document.getElementById(elementValue) : elementValue;
	assert(elementItem.nodeType === 1);
	return elementItem;
}

export function createGqlRequestBody(requestText, variables) {
	assert(isNonEmptyString(requestText) && isObject(variables));
	return `{"query":${JSON.stringify(requestText)},"variables":${JSON.stringify(variables)}}`;
}

export function mergeGqlRequests(requestBodies) {
	assert(requestBodies[0][0] === '{');
	return `[${requestBodies.join(',')}]`;
}

export const maxSplitChannels = 4;

export function parseChannelList(channelValue) {
	const channelList = [];
	if (typeof channelValue != 'string') {
		return channelList;
	}
	for (const part of channelValue.split(',')) {
		const channelCode = part.trim().replace(/^@/, '').toLowerCase();
		if (channelCode === '' || channelList.includes(channelCode)) {
			continue;
		}
		channelList.push(channelCode);
		if (channelList.length === maxSplitChannels) {
			break;
		}
	}
	return channelList;
}

export function getPlayerUrl(channelCode) {
	const parameters = '?channel=' + encodeURIComponent(channelCode);
	return chrome.runtime.getURL('player.html') + parameters;
}

export function getSplitPlayerUrl(channelList) {
	const channelCodes = Array.isArray(channelList) ? channelList : parseChannelList(channelList);
	const parameters = '?channel=' + channelCodes.map(channelCode => encodeURIComponent(channelCode)).join(',');
	return chrome.runtime.getURL('player.html') + parameters;
}

export function getSplitChildUrl(channelCode) {
	return getPlayerUrl(channelCode) + '&splitChild=1';
}

export function isSplitChildSearch(searchText) {
	return /(?:^|[?&])splitChild=1(?:&|$)/.test(String(searchText));
}

export function getChatUrl(channelCode, isFullChat, isDarkTheme, shouldDimChat) {
	const encodedChannel = encodeURIComponent(channelCode);
	if (isFullChat) {
		return `https://www.twitch.tv/popout/${encodedChannel}/chat?no-mobile-redirect=true&popout=${isDarkTheme ? '&darkpopout' : ''}`;
	}
	return `https://www.twitch.tv/embed/${encodedChannel}/chat?${shouldDimChat ? 'darkpopout&' : ''}parent=localhost`;
}

export function writeTextToLocalFile(textString, dataTypeName, fileName) {
	assert(typeof textString == 'string' && isNonEmptyString(dataTypeName) && isNonEmptyString(fileName));
	const linkElement = document.createElement('a');
	linkElement.href = URL.createObjectURL(new Blob([ textString ], {
		type: dataTypeName
	}));
	linkElement.download = fileName;
	linkElement.dispatchEvent(new MouseEvent('click'));
}
