// The player's tab and its Twitch cookies, through the extension APIs.
import { isObject } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { debug } from './app.js';

let currentTabId = NaN;

// The player cannot work without these APIs: it stops with an error page.
function failApiCall(apiName, error) {
	console.error(apiName, error && error.message);
	debug.finishAndShowMessage('J0221');
}

/** The player's own tab, known once getCurrentTab has finished. */
export function getCurrentTabId() {
	return currentTabId;
}

/** @returns {Promise<void>} */
export async function getCurrentTab() {
	let tab;
	try {
		tab = await chrome.tabs.getCurrent();
	} catch (error) {
		failApiCall('tabs.getCurrent', error);
	}
	if (!isObject(tab) || !Number.isSafeInteger(tab.id) || tab.id === chrome.tabs.TAB_ID_NONE) {
		failApiCall('tabs.getCurrent');
	}
	currentTabId = tab.id;
}

/** @returns {Promise<chrome.cookies.Cookie[]>} */
export async function getAllCookies(address) {
	let cookies;
	try {
		cookies = await chrome.cookies.getAll({ url: address });
	} catch (error) {
		failApiCall('cookies.getAll', error);
	}
	if (!Array.isArray(cookies)) {
		failApiCall('cookies.getAll');
	}
	log.logInfo(`[API] Cookie count: ${cookies.length}`);
	return cookies;
}

/** @returns {Promise<void>} */
export async function removeCookie(name, address) {
	try {
		await chrome.cookies.remove({ name, url: address });
	} catch (error) {
		failApiCall('cookies.remove', error);
	}
}
