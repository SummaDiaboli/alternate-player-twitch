// The "Ad break, back in N s" card, shown instead of a bare spinner when every backup stream has
// an ad too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOCALES } from './contracts.mjs';
import { loadCommon, read, readJson } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';
import { compactHtml, cssText } from './kit/markup.mjs';

async function createCountdown() {
	let now = 0;
	const { context } = await loadCommon();
	const { createAdBreakCountdown } = await loadModule(context, 'src/player/controls/adBreak.js');
	const texts = { F1642: seconds => `back in ${seconds} s`, F1643: () => 'back in a moment' };
	const countdown = createAdBreakCountdown(() => now, (code, substitution) => texts[code](substitution));
	return { countdown, setNow: ms => { now = ms; } };
}

test('the card counts down from the seconds left, between updates too', async () => {
	const { countdown, setNow } = await createCountdown();
	countdown.setRemaining(44.2);
	assert.equal(countdown.getText(), 'back in 45 s');
	setNow(10e3);
	assert.equal(countdown.getText(), 'back in 35 s', 'counts down on its own');
	countdown.setRemaining(30);
	assert.equal(countdown.getText(), 'back in 30 s', 'a fresh number from the playlist wins');
});

test('the card says the stream is back in a moment when the time is up or unknown', async () => {
	const { countdown, setNow } = await createCountdown();
	assert.equal(countdown.getText(), 'back in a moment', 'nothing known yet');
	countdown.setRemaining(NaN);
	assert.equal(countdown.getText(), 'back in a moment');
	countdown.setRemaining(2);
	setNow(2e3);
	assert.equal(countdown.getText(), 'back in a moment', 'never 0 s');
	countdown.clear();
	setNow(0);
	assert.equal(countdown.getText(), 'back in a moment', 'cleared when the break ends');
});

test('the card sits under the spinner and only shows when no ad-free stream was found', () => {
	const html = compactHtml('player.html');
	assert.match(html, /<div class=hide-ads>.*?<\/div><\/div><div class=ad-break><div id=ad-break-text class=ad-break-text><\/div><\/div>/);
	const css = cssText('player.css');
	assert.match(css, /body:not\(\.ad\) \.ad-break,body:not\(\.ad-free-unavailable\) \.ad-break\{display:none\}/);
	assert.match(css, /\.ad-break\{position:absolute;/);
});

test('the player updates the card each second during the break and from each playlist poll', () => {
	const controls = read('src/player/controls.js');
	assert.match(controls, /events\.addHandler\('list-ad-remaining', handleAdRemaining\);/);
	assert.match(controls, /function handleAdStart\(\) \{[\s\S]*?setInterval\(showAdBreakTime, 1e3\)/);
	assert.match(controls, /function handleAdEnd\(\) \{[\s\S]*?clearInterval\(_adBreakTimer\)[\s\S]*?_adBreakCountdown\.clear\(\)/);
});

test('every language has the card\'s texts, with the number in the countdown', () => {
	for (const locale of LOCALES) {
		const messages = readJson(`_locales/${locale}/messages.json`);
		assert.match(messages.F1642.message, /\$1/, locale);
		assert.doesNotMatch(messages.F1643.message, /\$1/, locale);
	}
});

test('a single substituted word is used whole, not one letter of it', async () => {
	const { i18n } = await loadCommon({ locale: 'en' });
	assert.match(i18n.GetMessage('F1642', '45'), /\b45\b/);
	await i18n.prepare('fr');
	assert.match(i18n.GetMessage('F1642', '45'), /\b45\b/);
	await i18n.prepare('auto');
});
