import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_PARTY_JS, INTERFACE_LANGUAGE_KEYS, LOCALES } from './contracts.mjs';
import { loadCommon, read, readJson } from './harness.mjs';

const localeFiles = Object.fromEntries(LOCALES.map(locale => [locale, readJson(`_locales/${locale}/messages.json`)]));
const keySets = Object.fromEntries(LOCALES.map(locale => [locale, new Set(Object.keys(localeFiles[locale]))]));

function placeholders(message) {
	return [...message.matchAll(/\$\d/g)].map(match => match[0]).sort().join(',');
}

test('all locales declare the same keys', () => {
	const reference = keySets.en;
	for (const locale of LOCALES.slice(1)) {
		assert.deepEqual([...keySets[locale]].sort(), [...reference].sort(), `${locale} key set differs`);
	}
});

test('placeholders match across locales', () => {
	for (const key of Object.keys(localeFiles.en)) {
		const expected = placeholders(localeFiles.en[key].message);
		for (const locale of LOCALES.slice(1)) {
			assert.equal(placeholders(localeFiles[locale][key].message), expected, `${locale}:${key} placeholders differ`);
		}
	}
});

test('every statically referenced message key exists in every locale', () => {
	const sources = ['player.html', ...FIRST_PARTY_JS];
	const referenced = new Set();
	for (const file of sources) {
		const text = read(file);
		for (const match of text.matchAll(/data-i18n=(?:"([^"]+)"|'([^"]+)'|([^\s>]+))/g)) {
			for (const name of (match[1] || match[2] || match[3]).split('^')) {
				if (name) referenced.add(name);
			}
		}
		for (const match of text.matchAll(/(?:GetMessage|getMessageText)\('([^']+)'\)/g)) {
			referenced.add(match[1]);
		}
	}
	assert.ok(referenced.size > 0);
	for (const key of referenced) {
		for (const locale of LOCALES) {
			assert.ok(keySets[locale].has(key), `${locale} is missing ${key}`);
		}
	}
});

test('English developer descriptions contain no Russian text', () => {
	for (const [key, entry] of Object.entries(localeFiles.en)) {
		assert.doesNotMatch(entry.description ?? '', /[\u0400-\u04FF]/, `${key} has a Russian description`);
	}
});

test('message lookup resolves and throws for unknown keys', async () => {
	const { i18n } = await loadCommon();
	assert.ok(i18n.GetMessage('M0001').length > 0);
	assert.throws(() => i18n.GetMessage('NO_SUCH_KEY'));
});

test('interface language override loads the selected locale', async () => {
	const { i18n } = await loadCommon({ locale: 'en' });
	const key = INTERFACE_LANGUAGE_KEYS.browserDefault;
	const browserText = localeFiles.en[key].message;
	assert.equal(i18n.GetMessage(key), browserText);
	await i18n.prepare('fr');
	assert.equal(i18n.GetMessage(key), localeFiles.fr[key].message);
	await i18n.prepare('auto');
	assert.equal(i18n.GetMessage(key), browserText);
});

// Every place that can name a message: the scripts (data-i18n values, lookups and the news list), the pages
// and the manifest (__MSG_key__). Keys are a letter and four digits, so any such word counts as a use.
const messageSources = [ ...FIRST_PARTY_JS, 'worker/worker.js', 'player.html', 'report.html', 'manifest.json' ];
const referencedKeys = new Set(messageSources.flatMap(file => [...read(file).replace(/__MSG_(\w+)__/g, ' $1 ').matchAll(/(?<![\w-])([A-Z]\d{4})(?![\w-])/g)].map(match => match[1])));

test('every message in the locales is used somewhere', () => {
	const unused = [...keySets.en].filter(key => !referencedKeys.has(key)).sort();
	assert.deepEqual(unused, []);
});

test('the report page and the manifest only use messages that exist', () => {
	for (const file of [ 'report.html', 'manifest.json' ]) {
		for (const match of read(file).matchAll(/data-i18n="([^"]+)"|__MSG_(\w+)__/g)) {
			for (const key of (match[1] || match[2]).split('^').filter(Boolean)) {
				assert.ok(keySets.en.has(key), `${file} uses missing message ${key}`);
			}
		}
	}
});

// Whole words only: "fichier" (file) or "доступ" (access) contain crude words without being crude.
const CRUDE_WORDS = {
	en: /\b(?:shit\w*|fuck\w*|damn|crap|bastard|piss\w*)\b/i,
	ru: /(?<![а-яё])(?:дерьм\w*|говн\w*|хрен\w*|хер\w*|хуй\w*|пизд\w*|бля\w*|жоп\w*)/iu,
	fr: /\b(?:merde|putain|bordel|chier|connerie)\b/i,
	es: /\b(?:mierda|joder|coño|carajo|puta)\b/iu,
	de: /\b(?:scheiße|scheiss\w*|kacke|arsch\w*|verdammt)\b/iu
};

test('no message uses crude language', () => {
	for (const locale of LOCALES) {
		for (const [ key, { message } ] of Object.entries(localeFiles[locale])) {
			assert.doesNotMatch(message, CRUDE_WORDS[locale], `${locale} ${key}`);
		}
	}
});

test('the "can\'t play" message no longer tells people to remove the extension', () => {
	assert.doesNotMatch(localeFiles.en.J0201.message, /remove/i);
	assert.match(localeFiles.en.J0201.message, /hardware acceleration/);
});
