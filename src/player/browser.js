// The player's tab and its Twitch cookies, through the extension APIs.
import { isObject, wrapErrors } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { debug } from './app.js';

getCurrentTab.tabId = NaN;

getCurrentTab.cookieStore = '';

/** @returns {Promise<void>} */
export function getCurrentTab() {
	return new Promise(execute => {
		chrome.tabs.getCurrent(wrapErrors(tab => {
			if (chrome.runtime.lastError || !isObject(tab) || !Number.isSafeInteger(tab.id) || tab.id === chrome.tabs.TAB_ID_NONE) {
				console.error('tabs.getCurrent', chrome.runtime.lastError && chrome.runtime.lastError.message);
				debug.finishAndShowMessage('J0221');
			}
			getCurrentTab.tabId = tab.id;
			execute();
		}));
	});
}

export function getAllCookies(address) {
	return new Promise(execute => {
		const params = {
			url: address
		};
		if (getCurrentTab.cookieStore) {
			params.storeId = getCurrentTab.cookieStore;
		}
		chrome.cookies.getAll(params, wrapErrors(cookiesStorage => {
			if (!chrome.runtime.lastError && Array.isArray(cookiesStorage)) {
				log.logInfo(`[API] Cookie count: ${cookiesStorage.length}`);
				execute(cookiesStorage);
			} else {
				console.error('cookies.getAll', chrome.runtime.lastError && chrome.runtime.lastError.message);
				debug.finishAndShowMessage('J0221');
			}
		}));
	});
}

/** @returns {Promise<void>} */
export function removeCookie(name, address) {
	return new Promise(execute => {
		chrome.cookies.remove({
			name: name,
			url: address
		}, wrapErrors(() => {
			if (chrome.runtime.lastError) {
				console.error('cookies.remove', chrome.runtime.lastError.message);
				debug.finishAndShowMessage('J0221');
			}
			execute();
		}));
	});
}
