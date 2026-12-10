import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { FIRST_PARTY_JS } from './contracts.mjs';
import { read } from './harness.mjs';
import { compactHtml } from './kit/markup.mjs';
import { loadModule } from './kit/modules.mjs';

const githubReport = await loadModule(vm.createContext({ URL, URLSearchParams }), 'src/player/githubReport.js');
const issueParams = url => {
	const parsed = new URL(url);
	assert.equal(`${parsed.origin}${parsed.pathname}`, 'https://github.com/SummaDiaboli/alternate-player-twitch/issues/new');
	return parsed.searchParams;
};

test('an error report opens an issue titled with the error, its version and browser', () => {
	const params = issueParams(githubReport.buildIssueUrl({
		isFeedback: false,
		reason: 'TypeError: x is undefined\n    at playback.js:10',
		message: 'It stopped after an ad',
		version: '2026.12.10',
		userAgent: 'Chrome/131'
	}));
	assert.equal(params.get('title'), 'Error: TypeError: x is undefined');
	const body = params.get('body');
	assert.match(body, /It stopped after an ad/);
	assert.match(body, /TypeError: x is undefined\n {4}at playback\.js:10/);
	assert.match(body, /2026\.12\.10/);
	assert.match(body, /Chrome\/131/);
	assert.match(body, /Paste it below/, 'tells the user to paste the copied debug data');
});

test('feedback opens an issue titled with the start of the message', () => {
	const params = issueParams(githubReport.buildIssueUrl({
		isFeedback: true,
		reason: '',
		message: 'Please add a button to hide the viewer count from the top bar of the player',
		version: '2026.12.10',
		userAgent: 'Chrome/131'
	}));
	assert.equal(params.get('title'), 'Feedback: Please add a button to hide the viewer count from the top bar of the…');
	assert.doesNotMatch(params.get('body'), /### Error/);
});

test('feedback without a message still gets a title and a prompt to describe the problem', () => {
	const params = issueParams(githubReport.buildIssueUrl({ isFeedback: true, reason: '', message: '  ', version: '1', userAgent: 'x' }));
	assert.equal(params.get('title'), 'Feedback');
	assert.match(params.get('body'), /Describe/);
});

test('a long message is shortened so the link stays under the length GitHub accepts', () => {
	const url = githubReport.buildIssueUrl({
		isFeedback: false,
		reason: 'ошибка '.repeat(2000),
		message: 'é'.repeat(20000),
		version: '1',
		userAgent: 'x'
	});
	assert.ok(url.length <= githubReport.maxIssueUrlLength, `${url.length} characters`);
	assert.match(issueParams(url).get('body'), /…/);
});

test('debug data leaves out stream tokens and hides addresses and signatures', () => {
	const text = githubReport.formatDebugData({
		terminationReason: 'boom',
		streamToken: 'DeviceId=abc\n{"user_ip":"203.0.113.9"}',
		adFreeStreamToken: 'secret',
		logReport: 'GET https://usher.ttvnw.net/api/channel/hls/x.m3u8?sig=abcdef&token=%7B%22user_ip%22%7D&p=123 from 198.51.100.4'
	});
	assert.match(text, /^```json\n[\s\S]*\n```$/);
	assert.match(text, /"terminationReason": "boom"/);
	assert.doesNotMatch(text, /streamToken|adFreeStreamToken|DeviceId|secret/);
	assert.doesNotMatch(text, /203\.0\.113\.9|198\.51\.100\.4|abcdef|%7B%22user_ip/);
	assert.match(text, /sig=…&token=…/);
});

test('debug data that is too long for an issue drops the segment lists first, then trims the oldest log', () => {
	const report = {
		terminationReason: 'boom',
		variantList: 'v'.repeat(1000),
		segmentLists: [ 's'.repeat(50000) ],
		logReport: 'old '.repeat(20000) + 'NEWEST'
	};
	const text = githubReport.formatDebugData(report, 30000);
	assert.ok(text.length <= 30000, `${text.length} characters`);
	assert.doesNotMatch(text, /sss/);
	assert.match(text, /"terminationReason": "boom"/);
	assert.match(text, /NEWEST/, 'keeps the end of the log');
});

test('when the setup alone is too long, the message and error give way and the link is still built', () => {
	const url = githubReport.buildIssueUrl({ isFeedback: false, reason: '𝓔'.repeat(999), message: 'x', version: '1', userAgent: 'u'.repeat(8000) });
	const body = issueParams(url).get('body');
	assert.match(body, /### Error\n```\n\n```/, 'the error text was removed');
	assert.match(body, /_Describe what you were doing/, 'the message was removed');
});

test('the error and feedback pages report on GitHub instead of sending anything', () => {
	const page = compactHtml('report.html');
	for (const formId of [ 'debug-feedback', 'debug-error' ]) {
		const form = new RegExp(`<form id=${formId} hidden>(.*?)</form>`).exec(page);
		assert.ok(form, `${formId} exists`);
		assert.match(form[1], /<button type=submit[^>]* data-i18n=F1634>/, `${formId} has the GitHub button`);
		assert.doesNotMatch(form[1], /type=email/, `${formId} does not ask for an email address`);
	}
	assert.match(page, /<form id=debug-copied hidden>.*data-i18n=F1636.*<\/form>/);
	for (const removed of [ 'debug-sending', 'debug-send-failure', 'debug-browser-outdated', 'debug-version-outdated' ]) {
		assert.doesNotMatch(page, new RegExp(`id=${removed}\b`));
	}
	const debug = read('src/player/debug.js');
	assert.doesNotMatch(debug, /XMLHttpRequest|FormData/);
	assert.match(debug, /githubReport\.buildIssueUrl\(/);
	assert.match(debug, /githubReport\.formatDebugData\(/);
	assert.match(debug, /navigator\.clipboard\.writeText\(/);
});

test('no first-party page or script talks to the original author\'s servers or uses plain http', () => {
	for (const file of [ ...FIRST_PARTY_JS, 'player.html', 'report.html' ]) {
		// XML namespace names look like addresses but are never requested.
		const text = read(file).replace(/http:\/\/www\.w3\.org\/[\w/]+/g, '');
		assert.doesNotMatch(text, /beget\.tech|coolcmd\.github\.io/, file);
		assert.doesNotMatch(text, /http:\/\//, file);
	}
});

function createReportPage() {
	const listeners = {};
	const elements = {};
	const makeForm = id => {
		const form = { id, hidden: true, elements: {}, querySelector: () => null };
		elements[id] = form;
		return form;
	};
	const forms = [ 'debug-message', 'debug-feedback', 'debug-error', 'debug-copied' ].map(makeForm);
	for (const form of [ elements['debug-feedback'], elements['debug-error'] ]) {
		const checkbox = { checked: false };
		form.elements['debug-report'] = { value: '', previousElementSibling: checkbox, isSelected: false, select() { this.isSelected = true; } };
		form.elements['debug-message'] = { value: '' };
	}
	const opened = [];
	const copied = [];
	const page = {
		forms,
		documentElement: { classList: { add() {} } },
		getElementById: id => elements[id],
		addEventListener: (type, listener) => { listeners[type] = listener; },
		defaultView: {
			navigator: { clipboard: { writeText: text => page.clipboardWorks ? (copied.push(text), Promise.resolve()) : Promise.reject(new Error('denied')) } },
			open: (...args) => opened.push(args)
		},
		clipboardWorks: true
	};
	return {
		page, elements, opened, copied,
		visibleForm: () => forms.filter(form => !form.hidden).map(form => form.id),
		click: async type => {
			listeners[type]({ preventDefault() {}, target: {} });
			await new Promise(resolve => setImmediate(resolve));
		}
	};
}

async function createDebug(reportPage) {
	const frame = { style: {}, addEventListener: (type, listener) => { frame.onload = listener; }, contentDocument: reportPage.page };
	const reloads = [];
	const assigned = [];
	const context = {
		getMessageText: key => key,
		console: { error() {} },
		navigator: { userAgent: 'TestBrowser/1', languages: [], deviceMemory: 8, hardwareConcurrency: 4 },
		performance: { now: () => 0 },
		chrome: { extension: { inIncognitoContext: false }, system: {}, runtime: { getManifest: () => ({ version: '2026.12.10' }) } },
		window: { location: { href: 'chrome-extension://test/player.html?channel=alpha', reload: () => reloads.push(true), assign: url => assigned.push(url) }, screen: {} },
		document: {
			body: { textContent: '', removeAttribute() {}, appendChild: () => frame.onload() },
			documentElement: { removeAttribute() {} },
			querySelectorAll: () => [],
			createElement: () => frame
		},
		Intl, Date, JSON, Math, Promise, URL, URLSearchParams, String,
		globalIsWorkFinished: false,
		globalExactTimeMs: 0,
		extensionVersion: '2026.12.10',
		fullscreen: { disable() {} },
		i18n: { TranslateDocument() {} },
		showElement: (form, isShown) => { form.hidden = !isShown; },
		clampStringLength: text => text,
		convertExceptionToString: String,
		round: Math.round,
		finishWork: () => { context.globalIsWorkFinished = true; },
		playback: { showState() {} },
		globalQueue: { showState() {} },
		focus: { getState: () => 'focused' },
		pulse: { getReportData: () => ({}) },
		settings: { getReportData: () => ({}) },
		stats: { getReportData: () => ({}) },
		log: { getReportData: () => 'GET https://usher.ttvnw.net/x.m3u8?sig=secret from 203.0.113.9' }
	};
	vm.createContext(context);
	const { createDebug } = await loadModule(context, 'src/player/debug.js');
	const debug = createDebug();
	return { debug, context, reloads, assigned };
}

test('feedback copies the cleaned debug data, opens a GitHub issue and says what to do next', async () => {
	const reportPage = createReportPage();
	const { debug } = await createDebug(reportPage);
	debug.saveStreamToken('{"user_ip":"203.0.113.9"}', false);
	debug.finishAndSendFeedback();
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual(reportPage.visibleForm(), [ 'debug-feedback' ]);
	const shownData = reportPage.elements['debug-feedback'].elements['debug-report'].value;
	assert.doesNotMatch(shownData, /203\.0\.113\.9|secret/, 'the data shown is the data copied, without private details');

	reportPage.elements['debug-feedback'].elements['debug-message'].value = 'Chat does not load';
	await reportPage.click('submit');
	assert.deepEqual(reportPage.copied, [ shownData ]);
	assert.equal(reportPage.opened.length, 1);
	const [ url, target, features ] = reportPage.opened[0];
	assert.equal(new URL(url).searchParams.get('title'), 'Feedback: Chat does not load');
	assert.equal(target, '_blank');
	assert.equal(features, 'noopener');
	assert.deepEqual(reportPage.visibleForm(), [ 'debug-copied' ]);
});

test('an error report names the error in the issue, and when copying fails the data is shown selected', async () => {
	const reportPage = createReportPage();
	reportPage.page.clipboardWorks = false;
	const { debug, reloads } = await createDebug(reportPage);
	assert.throws(() => debug.finishAndSendReport('Media error 3'));
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual(reportPage.visibleForm(), [ 'debug-error' ]);
	await reportPage.click('submit');
	assert.equal(new URL(reportPage.opened[0][0]).searchParams.get('title'), 'Error: Media error 3');
	const reportElement = reportPage.elements['debug-error'].elements['debug-report'];
	assert.ok(reportElement.previousElementSibling.checked, 'the debug data is shown');
	assert.ok(reportElement.isSelected, 'and selected for copying');
	assert.deepEqual(reportPage.visibleForm(), [ 'debug-error' ]);
	await reportPage.click('reset');
	assert.equal(reloads.length, 1);
});

function addMessageElements(reportPage) {
	const listeners = {};
	reportPage.elements['debug-message-text'] = { textContent: '' };
	reportPage.elements['debug-message-link'] = {
		textContent: '', hidden: true,
		addEventListener: (type, listener) => { listeners[type] = listener; },
		click: () => listeners.click({ preventDefault() {} })
	};
	return reportPage.elements['debug-message-link'];
}

test('a message that can be watched on Twitch offers a button that opens the channel there', async () => {
	const reportPage = createReportPage();
	const button = addMessageElements(reportPage);
	const { debug, assigned } = await createDebug(reportPage);
	assert.throws(() => debug.finishAndShowMessage('J0201', 'J0731', 'https://www.twitch.tv/alpha?twitch5=0'));
	await new Promise(resolve => setImmediate(resolve));
	assert.deepEqual(reportPage.visibleForm(), [ 'debug-message' ]);
	assert.equal(reportPage.elements['debug-message-text'].textContent, 'J0201');
	assert.equal(button.hidden, false);
	assert.equal(button.textContent, 'J0731');
	button.click();
	assert.deepEqual(assigned, [ 'https://www.twitch.tv/alpha?twitch5=0' ]);
});

test('a message without a way out shows no button', async () => {
	const reportPage = createReportPage();
	const button = addMessageElements(reportPage);
	const { debug } = await createDebug(reportPage);
	assert.throws(() => debug.finishAndShowMessage('J0217'));
	await new Promise(resolve => setImmediate(resolve));
	assert.equal(button.hidden, true);
});
