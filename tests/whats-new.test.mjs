// The update banner and the What's new entry for this version.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOCALES } from './contracts.mjs';
import { read } from './harness.mjs';
import { compactHtml } from './kit/markup.mjs';

test('the update banner says how to update from GitHub', () => {
	assert.match(compactHtml('player.html'), /<div id=extension-update class="extension-update window"><button type=button class=close-extension-update data-window-toggle=extension-update>X<\/button><p data-i18n=F1632><\/p><\/div>/);
	const english = JSON.parse(read('_locales/en/messages.json')).F1632.message;
	assert.match(english, /GitHub/);
	assert.match(english, /chrome:\/\/extensions/);
	assert.match(english, /<a href="https:\/\/github\.com\/SummaDiaboli\/alternate-player-twitch\/commits\/main" target=_blank rel=noopener>/);
	for (const locale of LOCALES) {
		assert.match(JSON.parse(read(`_locales/${locale}/messages.json`)).F1632.message, /commits\/main/, locale);
	}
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
