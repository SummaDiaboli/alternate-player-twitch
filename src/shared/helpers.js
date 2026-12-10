// @ts-nocheck: checked after the module split.
'use strict';

const isContentScript = !document.currentScript;

const urlNoRedirect = 'twitch5=0';

// Twitch's public web client ID, sent with every GQL request.
const twitchClientId = 'kimne78kx3ncx6brgo4mv6wki5h1ko';

// chrome.storage key of the chat theme, shared by Twitch's chat pages, the player and split view.
const chatThemeStorageKey = 'tw5ChatTheme';

const leftButton = 0;

const middleButton = 1;

const leftButtonPressed = 1;

const passiveHandler = {
	passive: true
};

const minSettingValue = Number.MIN_SAFE_INTEGER + 1e3;

const maxSettingValue = Number.MAX_SAFE_INTEGER - 1e3;

const autoTune = Number.MIN_SAFE_INTEGER;

const minVolume = 1;

const maxVolume = 100;

const maxAmplifiedVolume = 200;

const volumeUpKeyStep = 4;

const volumeDownKeyStep = 2;

const chatUnloaded = 0;

const chatHidden = 1;

const chatPanel = 2;

const topSide = 1;

const rightSide = 2;

const bottomSide = 3;

const leftSide = 4;

const minRepeatDuration = 30;

const maxRepeatDuration = 300;

const minBufferSize = 1.5;

const maxBufferSize = 30;

const minBufferStretch = 9;

const maxBufferStretch = 30;

const bufferOverflow = maxBufferSize + maxBufferStretch;


const placeholder = () => {};

function assert(conditionValue) {
	if (!conditionValue) {
		throw new Error('Assertion failed');
	}
}

function wrapErrors(callbackFunction) {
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

function convertExceptionToString(exception) {
	return exception instanceof Error ? exception.stack : `[typeof ${typeof exception}] ${new Error(exception).stack}`;
}

function type(value) {
	return value === null ? 'null' : typeof value;
}

function thisNumber(value) {
	return typeof value == 'number' && value == value;
}

function isObject(value) {
	return typeof value == 'object' && value !== null;
}

function isNonEmptyString(value) {
	return typeof value == 'string' && value !== '';
}

function clampStringLength(stringValue, maxLength) {
	return stringValue.length <= maxLength ? stringValue : `${stringValue.slice(0, maxLength)}---8<---${stringValue.length - maxLength}`;
}

function isMobileDevice() {
	if (!isMobileDevice.hasOwnProperty('_result')) {
		isMobileDevice._result = navigator.userAgentData ? navigator.userAgentData.mobile : navigator.userAgent.includes('Android');
	}
	return isMobileDevice._result;
}

function element(elementValue) {
	const elementItem = typeof elementValue == 'string' ? document.getElementById(elementValue) : elementValue;
	assert(elementItem.nodeType === 1);
	return elementItem;
}

function createGqlRequestBody(requestText, variables) {
	assert(isNonEmptyString(requestText) && isObject(variables));
	return `{"query":${JSON.stringify(requestText)},"variables":${JSON.stringify(variables)}}`;
}

function mergeGqlRequests(requestBodies) {
	assert(requestBodies[0][0] === '{');
	return `[${requestBodies.join(',')}]`;
}

const maxSplitChannels = 4;

function parseChannelList(channelValue) {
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

function getPlayerUrl(channelCode) {
	const parameters = '?channel=' + encodeURIComponent(channelCode);
	return chrome.runtime.getURL('player.html') + parameters;
}

function getSplitPlayerUrl(channelList) {
	const channelCodes = Array.isArray(channelList) ? channelList : parseChannelList(channelList);
	const parameters = '?channel=' + channelCodes.map(channelCode => encodeURIComponent(channelCode)).join(',');
	return chrome.runtime.getURL('player.html') + parameters;
}

function getSplitChildUrl(channelCode) {
	return getPlayerUrl(channelCode) + '&splitChild=1';
}

function isSplitChildSearch(searchText) {
	return /(?:^|[?&])splitChild=1(?:&|$)/.test(String(searchText));
}

function getChatUrl(channelCode, isFullChat, isDarkTheme, shouldDimChat) {
	const encodedChannel = encodeURIComponent(channelCode);
	if (isFullChat) {
		return `https://www.twitch.tv/popout/${encodedChannel}/chat?no-mobile-redirect=true&popout=${isDarkTheme ? '&darkpopout' : ''}`;
	}
	return `https://www.twitch.tv/embed/${encodedChannel}/chat?${shouldDimChat ? 'darkpopout&' : ''}parent=localhost`;
}

TW5.helpers = {
	isContentScript, urlNoRedirect, twitchClientId, chatThemeStorageKey, leftButton, middleButton,
	leftButtonPressed, passiveHandler,
	minSettingValue, maxSettingValue, autoTune, minVolume, maxVolume,
	maxAmplifiedVolume, volumeUpKeyStep, volumeDownKeyStep, chatUnloaded,
	chatHidden, chatPanel, topSide, rightSide, bottomSide, leftSide,
	minRepeatDuration, maxRepeatDuration, minBufferSize, maxBufferSize,
	minBufferStretch, maxBufferStretch, bufferOverflow, placeholder, assert,
	wrapErrors, convertExceptionToString, type, thisNumber, isObject,
	isNonEmptyString, clampStringLength, isMobileDevice,
	element, createGqlRequestBody, mergeGqlRequests, getPlayerUrl,
	parseChannelList, getSplitPlayerUrl, getSplitChildUrl, isSplitChildSearch,
	getChatUrl, maxSplitChannels
};
