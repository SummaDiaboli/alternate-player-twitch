// @ts-nocheck: checked after the module split.
'use strict';

(function () {
	function create() {
		const cookieName = 'tw5~chat-theme';
		const cookieAttributes = 'path=/tw5~storage/; domain=.twitch.tv; samesite=none; secure; max-age=86400';
		const chatPathPattern = /^\/(?:embed|popout)\/[^/]+\/chat(?:[/?]|$)/;

		function getSiteThemeValue() {
			return document.documentElement && document.documentElement.classList.contains('tw-root--theme-dark') ? 'dark' : 'light';
		}

		function saveThemeValue(themeValue) {
			if (saveThemeValue.lastValue === themeValue) {
				return;
			}
			saveThemeValue.lastValue = themeValue;
			document.cookie = `${cookieName}=${themeValue}; ${cookieAttributes}`;
			chrome.storage.local.set({ [chatThemeStorageKey]: themeValue });
			log.logOk(`[content.js] Twitch chat theme: ${themeValue}`);
		}

		function observeClassChanges(callback) {
			if (!document.documentElement) {
				return;
			}
			new MutationObserver(callback).observe(document.documentElement, {
				attributes: true,
				attributeFilter: [ 'class' ]
			});
		}

		function startSiteSync() {
			const update = () => saveThemeValue(getSiteThemeValue());
			if (document.readyState === 'loading') {
				document.addEventListener('DOMContentLoaded', () => {
					update();
					observeClassChanges(update);
				}, { once: true });
			} else {
				update();
				observeClassChanges(update);
			}
		}

		function applyFrameTheme(themeValue) {
			const rootElement = document.documentElement;
			if (!rootElement || (themeValue !== 'dark' && themeValue !== 'light')) {
				return;
			}
			rootElement.classList.toggle('tw-root--theme-dark', themeValue === 'dark');
			rootElement.classList.toggle('tw-root--theme-light', themeValue === 'light');
		}

		// A theme change this soon after a click or key press in the chat is the user's choice.
		const userChoiceWindowMs = 2000;

		function startFrameSync() {
			let lastInputTime = -Infinity;
			const noteInput = () => {
				lastInputTime = performance.now();
			};
			document.addEventListener('pointerdown', noteInput, true);
			document.addEventListener('keydown', noteInput, true);
			const applySavedTheme = () => chrome.storage.local.get(chatThemeStorageKey, values => applyFrameTheme(values[chatThemeStorageKey]));
			// The last choice wins: a switch made in the player's chat is saved like one made on twitch.tv.
			// Other changes, such as Twitch setting up the chat, get the saved theme applied again.
			// Only storage is updated: the cookie means "changed on twitch.tv" and reloads the
			// single-stream chat, while this chat has already switched.
			const handleClassChange = () => {
				if (performance.now() - lastInputTime <= userChoiceWindowMs) {
					const themeValue = getSiteThemeValue();
					chrome.storage.local.set({ [chatThemeStorageKey]: themeValue });
					log.logOk(`[content.js] Chat theme chosen in the player: ${themeValue}`);
				} else {
					applySavedTheme();
				}
			};
			applySavedTheme();
			chrome.storage.onChanged.addListener((changes, areaName) => {
				if (areaName === 'local' && changes[chatThemeStorageKey]) {
					applyFrameTheme(changes[chatThemeStorageKey].newValue);
				}
			});
			observeClassChanges(handleClassChange);
		}

		// Only chats inside the player are synced, not Twitch chats embedded on other websites.
		// The player's pages are extension pages; ancestorOrigins lists the frames above this one.
		function isInsidePlayer() {
			const ancestorOrigins = location.ancestorOrigins;
			if (!ancestorOrigins) {
				return true;
			}
			const topOrigin = ancestorOrigins[ancestorOrigins.length - 1];
			return typeof topOrigin == 'string' && topOrigin.startsWith('chrome-extension://');
		}

		function start() {
			if (window.top !== window) {
				if (chatPathPattern.test(location.pathname) && isInsidePlayer()) {
					startFrameSync();
				}
				return;
			}
			startSiteSync();
		}

		return { start };
	}

	TW5.content = TW5.content || {};
	TW5.content.chatTheme = { create };
})();
