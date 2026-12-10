// The chat theme last chosen on twitch.tv or in the player's chat: 'dark' or 'light'. The content script
// saves it, and the player reads it for each chat it loads.

const chatThemeStorageKey = 'tw5ChatTheme';

/** @returns {Promise<unknown>} What was saved, which may be missing or out of date. */
export async function readChatTheme() {
	const values = await chrome.storage.local.get(chatThemeStorageKey);
	return values[chatThemeStorageKey];
}

/** @param {string} themeValue */
export function saveChatTheme(themeValue) {
	return chrome.storage.local.set({ [chatThemeStorageKey]: themeValue });
}

/** @param {(themeValue: unknown) => void} callback Called with each later change. */
export function watchChatTheme(callback) {
	chrome.storage.onChanged.addListener((changes, areaName) => {
		if (areaName === 'local' && changes[chatThemeStorageKey]) {
			callback(changes[chatThemeStorageKey].newValue);
		}
	});
}
