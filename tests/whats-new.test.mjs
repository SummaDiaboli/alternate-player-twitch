// The update banner and the What's new entry for this version.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOCALES } from './contracts.mjs';
import { read } from './harness.mjs';
import { compactHtml, cssText } from './kit/markup.mjs';

test('the update banner says how to update from GitHub, with room for what is new', () => {
	assert.match(compactHtml('player.html'), /<div id=extension-update class="extension-update window"><button type=button class=close-extension-update data-window-toggle=extension-update>X<\/button><p data-i18n=F1632><\/p><div id=extension-update-news class=extension-update-news><\/div><\/div>/);
	const english = JSON.parse(read('_locales/en/messages.json')).F1632.message;
	assert.match(english, /GitHub/);
	assert.match(english, /chrome:\/\/extensions/);
	for (const locale of LOCALES) {
		// The banner lists what is new itself: no link to the commit list.
		assert.doesNotMatch(JSON.parse(read(`_locales/${locale}/messages.json`)).F1632.message, /<a |commits/, locale);
	}
	assert.match(cssText('player.css'), /\.extension-update-news\{[^}]*overflow:auto/);
});

test('this version has a what\'s new entry in every language', () => {
	const version = JSON.parse(read('manifest.json')).version;
	// The newest entry comes first: [ version, title key, text key ].
	const [ , newestVersion, titleKey, textKey ] = /const _newsModule = \[ \[ '([^']+)', '(\w+)', '(\w+)' \]/.exec(read('src/player/news.js'));
	assert.equal(newestVersion, version, 'the newest What\'s new entry is for this version');
	for (const locale of LOCALES) {
		const messages = JSON.parse(read(`_locales/${locale}/messages.json`));
		assert.ok(messages[titleKey], `${locale} has the title`);
		assert.match(messages[textKey].message, /^<ul><li>/, locale);
	}
});
