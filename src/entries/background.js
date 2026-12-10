// @ts-check

// Service worker for Manifest V3
// Note: webRequest functionality has been moved to declarativeNetRequest rules in rules.json

/** @typedef {import('../shared/types.js').RuntimeMessage} RuntimeMessage */

// Handle extension installation and updates
chrome.runtime.onInstalled.addListener((details) => {
	if (details.reason === 'install') {
		console.log('Extension installed');
	} else if (details.reason === 'update') {
		console.log('Extension updated');
	}
});

// Handle messages from content scripts


// Listen for the message from the content script.
chrome.runtime.onMessage.addListener(/** @param {RuntimeMessage} message */ (message, sender, sendResponse) => {
	if (message.type === 'InsertThirdPartyExtensions') {
		// Pass both tabId and frameId
		insertThirdPartyExtensions(sender.tab.id, sender.frameId);
		sendResponse({status: 'Injections started.'});
		return true; // Indicates you will send a response asynchronously.
	}
});

// Picks the chat extension to inject: the installed one, or the user's choice when both are.
// Only one is injected; both in the same chat frame is untested.
/**
 * @param {boolean} isBttvEnabled
 * @param {boolean} isFfzEnabled
 * @param {unknown} preferredExtension
 * @returns {'bttv' | 'ffz' | null}
 */
function chooseChatExtension(isBttvEnabled, isFfzEnabled, preferredExtension) {
	if (isBttvEnabled && isFfzEnabled) {
		return preferredExtension === 'bttv' ? 'bttv' : 'ffz';
	}
	return isBttvEnabled ? 'bttv' : isFfzEnabled ? 'ffz' : null;
}

// This is where the main logic will now live. The service worker determines which scripts to inject,
// and then uses chrome.scripting.executeScript to run them on the page.
async function insertThirdPartyExtensions(tabId, frameId) {
	try {
		const extensions = await chrome.management.getAll();
		let bttvEnabled = false;
		let ffzEnabled = false;

		for (const ext of extensions) {
			if (ext.enabled) {
				if (ext.name.includes('BetterTTV') || ext.id === 'ajopnjidmegmdimjlfnijceegpefgped') {
					bttvEnabled = true;
				}
				if (ext.name.includes('FrankerFaceZ') || ext.id === 'fadndhdgpmmaapbmfcknlfgcflmmmieb') {
					ffzEnabled = true;
				}
			}
		}

		// The player's settings live in chrome.storage.local; see preferredChatExtension in settings.js.
		const { preferredChatExtension } = await chrome.storage.local.get('preferredChatExtension');
		const chatExtension = chooseChatExtension(bttvEnabled, ffzEnabled, preferredChatExtension);
		if (chatExtension === null) {
			return;
		}
		const name = chatExtension === 'bttv' ? 'BTTV' : 'FFZ';
		chrome.scripting.executeScript({
			target: { tabId: tabId, frameIds: [frameId] },
			files: [chatExtension === 'bttv' ? 'vendor/betterttv.js' : 'vendor/avalon.js'],
			world: 'MAIN' // Inject into main world
		}).then(() => console.log(`${name} injection initiated.`)).catch(error => {
			console.warn(`${name} injection skipped:`, error.message);
		});

	} catch (error) {
		console.error('Error in insertThirdPartyExtensions:', error);
	}
}
