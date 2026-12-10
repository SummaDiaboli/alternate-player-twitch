// Script and markup agree: element ids, classes, theme inputs and the language list.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INTERFACE_LANGUAGE_KEYS, INTERFACE_LANGUAGE_SETTING, LOCALES } from './contracts.mjs';
import { read } from './harness.mjs';
import { html, stringLiterals, contentSources, contentCode, css, sharedSources, playerSources, playerCode, htmlIds } from './kit/sources.mjs';

test('every literal element lookup targets an element declared in markup', () => {
	const ids = htmlIds(html);
	for (const match of contentCode.matchAll(/\bid=(?:"([^"]+)"|'([^"]+)'|([^\s>]+))/g)) {
		ids.add(match[1] || match[2] || match[3]);
	}
	const referenced = new Set();
	for (const source of [ ...playerSources, ...contentSources, ...sharedSources ]) {
		for (const match of source.matchAll(/\belement\(\s*(['"])([^'"]+)\1\s*\)/g)) {
			referenced.add(match[2]);
		}
		for (const match of source.matchAll(/getElementById\(\s*(['"])([^'"]+)\1\s*\)/g)) {
			referenced.add(match[2]);
		}
		for (const match of source.matchAll(/querySelector\(\s*(['"])#([^'"]+)\1\s*\)/g)) {
			referenced.add(match[2]);
		}
	}
	assert.ok(referenced.size > 0);
	for (const id of referenced) {
		assert.ok(ids.has(id), `no markup declares id ${id}`);
	}
});

test('interface language selector is wired to the saved setting', () => {
	assert.match(html, new RegExp(`data-i18n=${INTERFACE_LANGUAGE_KEYS.label}`));
	assert.match(html, new RegExp(`data-i18n=\\^${INTERFACE_LANGUAGE_KEYS.tooltip}`));
	assert.match(html, new RegExp(`<option value=auto data-i18n=${INTERFACE_LANGUAGE_KEYS.browserDefault}>`));
	for (const languageCode of LOCALES) {
		assert.match(html, new RegExp(`<option value=${languageCode}>`), `missing option ${languageCode}`);
	}
	assert.match(playerCode, new RegExp(`i18n\\.prepare\\(settings\\.get\\('${INTERFACE_LANGUAGE_SETTING}'\\)\\)`));
	assert.match(playerCode, new RegExp(`settings\\.set\\('${INTERFACE_LANGUAGE_SETTING}', languageCode\\)`));
	assert.match(playerCode, /window\.location\.reload\(\)/);
});

test('dynamic scroll indicator id matches player.html', () => {
	assert.match(playerCode, /scroll-indicator-\$\{scrollElement\.id\}/);
	assert.match(html, /\bid=scroll-indicator-news-body\b/);
});

test('theme color inputs map to settings and CSS custom properties', () => {
	const pairs = [
		[ 'background-color', 'backgroundColor' ],
		[ 'gradient-color', 'gradientColor' ],
		[ 'button-color', 'buttonColor' ],
		[ 'header-color', 'titleColor' ],
		[ 'selection-color', 'selectionColor' ]
	];
	const colorIds = [...html.matchAll(/<input[^>]*\bid=([^\s>]+)[^>]*\btype=color\b/g)].map(match => match[1]);
	assert.deepEqual(colorIds.sort(), pairs.map(([id]) => id).sort());
	const settingsSource = read('src/shared/settings.js');
	for (const [id, settingName] of pairs) {
		assert.match(html, new RegExp(`\\bid=${id}\\b`));
		assert.match(css, new RegExp(`--${id}\\b`));
		assert.match(settingsSource, new RegExp(`\\b${settingName}: setting\\.`));
		assert.match(playerCode, new RegExp(`\\[\\s*'${id}',\\s*'${settingName}'\\s*\\]`));
	}
	assert.doesNotMatch(html, /-color-setting\b/);
});

test('CSS class selectors refer to classes declared in markup or script', () => {
	const declared = new Set();
	for (const match of html.matchAll(/\bclass=(?:"([^"]+)"|'([^"]+)'|([^\s>]+))/g)) {
		for (const name of (match[1] || match[2] || match[3]).split(/\s+/)) declared.add(name);
	}
	for (const source of [html, ...playerSources, ...contentSources, ...sharedSources]) {
		for (const literal of stringLiterals(source)) {
			for (const name of literal.split(/\s+/)) declared.add(name);
		}
	}
	const selectors = new Set([...css.matchAll(/(?:^|[\s,>+~{([])\.([-\u0400-\u04FFa-zA-Z_][-\u0400-\u04FFa-zA-Z0-9_]*)/gm)].map(match => match[1]));
	assert.ok(selectors.size > 0);
	for (const selector of selectors) {
		assert.ok(declared.has(selector), `CSS selector .${selector} has no matching class`);
	}
});
