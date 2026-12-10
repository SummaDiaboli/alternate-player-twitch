// @ts-check
// Message lookup is shared by the player page and content scripts. The i18n
// object is handed in by i18n.js once it has been initialized.

/** @type {{ GetMessage: (code: string, substitution?: unknown) => string } | null} */
let i18nApi = null;

/** @param {{ GetMessage: (code: string, substitution?: unknown) => string }} api */
export function setI18n(api) {
	i18nApi = api;
}

/**
 * @param {string} code
 * @param {unknown} [substitution]
 * @returns {string}
 */
export function getMessageText(code, substitution) {
	if (i18nApi === null) {
		throw new Error('i18n is not initialized');
	}
	return i18nApi.GetMessage(code, substitution);
}
