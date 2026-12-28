// Reads the What's new entries of a newer version on GitHub, so the update banner can list them.
// The remote text is only ever shown as plain text.

/**
 * @param {string} versionName A version such as '2026.12.28' or '2026.12.28.1'.
 * @returns {number}
 */
export function convertVersionToMilliseconds(versionName) {
	const [ , year, month, day, extra ] = /^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?$/.exec(versionName).map(part => Number(part) | 0);
	return Date.UTC(year, month - 1, day, 0, 0, 0, extra);
}

const maxVersionCount = 5;

/**
 * Finds the entries of `_newsModule` in the text of news.js that are newer than the installed version.
 * @param {string} newsSource The text of src/player/news.js.
 * @param {string} installedVersion
 * @returns {{version: string, textKeys: string[]}[]} Newest first, without the title keys.
 */
export function parseNewsEntries(newsSource, installedVersion) {
	const moduleLine = /const _newsModule = \[(.*)\];/.exec(newsSource);
	if (!moduleLine) {
		return [];
	}
	const installedNumber = convertVersionToMilliseconds(installedVersion);
	const entries = [];
	for (const [ , version, keys ] of moduleLine[1].matchAll(/\[ '(\d+\.\d+\.\d+(?:\.\d+)?)', ('\w+'(?:, '\w+')*) \]/g)) {
		if (version.startsWith('2000') || convertVersionToMilliseconds(version) <= installedNumber) {
			continue;
		}
		const textKeys = keys.split(', ').map(key => key.slice(1, -1)).slice(1);
		if (textKeys.length !== 0) {
			entries.push({ version, textKeys });
		}
	}
	entries.sort((first, second) => convertVersionToMilliseconds(second.version) - convertVersionToMilliseconds(first.version));
	return entries.slice(0, maxVersionCount);
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': '\'', nbsp: ' ' };

/**
 * Turns a What's new message into its list items as plain text.
 * @param {unknown} messageHtml Such as '<ul><li>One<li>Two</ul>'.
 * @returns {string[]}
 */
export function readNewsItems(messageHtml) {
	if (typeof messageHtml !== 'string') {
		return [];
	}
	return messageHtml.split(/<li\b[^>]*>/i)
		.map(item => item.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => entities[name]).replace(/\s+/g, ' ').trim())
		.filter(item => item !== '');
}
