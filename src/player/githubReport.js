// @ts-check
'use strict';

// Turns an error report or feedback into a new GitHub issue. Nothing is sent from here: the player opens
// the prefilled issue page and copies the debug data, and the user decides what to post.
(function () {
	const issuesUrl = 'https://github.com/SummaDiaboli/alternate-player-twitch/issues/new';
	// Browsers and GitHub accept long links, but past about 8000 characters some proxies refuse them.
	const maxIssueUrlLength = 7500;
	// GitHub refuses an issue body longer than 65536 characters; leave room for the user's own text.
	const maxDebugDataLength = 60000;
	const ellipsis = '…';
	// Report fields that hold Twitch's playback tokens, which carry the viewer's IP address.
	const privateFields = [ 'streamToken2', 'adFreeStreamToken' ];

	/**
	 * @param {string} text
	 * @param {number} length
	 */
	function shorten(text, length) {
		if (text.length <= length) {
			return text;
		}
		return length < 2 ? '' : text.slice(0, length - 1).trimEnd() + ellipsis;
	}

	/**
	 * Hides what should not appear in a public issue: signed link parameters and IP addresses.
	 * @param {string} text
	 */
	function redact(text) {
		return text
			.replace(/([?&](?:sig|token|p|play_session_id)=)[^&\s"'\\]*/g, `$1${ellipsis}`)
			.replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, 'x.x.x.x');
	}

	/**
	 * The debug data as a JSON code block to paste into the issue, at most `maxLength` characters.
	 * When it is too long, the segment lists go first, then the variant list, then the oldest log lines.
	 * @param {Record<string, any>} report
	 * @param {number} [maxLength]
	 */
	function formatDebugData(report, maxLength = maxDebugDataLength) {
		const data = { ...report };
		for (const field of privateFields) {
			delete data[field];
		}
		const format = () => '```json\n' + redact(JSON.stringify(data, null, 1)) + '\n```';
		let text = format();
		for (const field of [ 'segmentLists', 'variantList' ]) {
			if (text.length > maxLength && field in data) {
				delete data[field];
				text = format();
			}
		}
		if (text.length > maxLength && typeof data.logReport === 'string') {
			const excess = text.length - maxLength;
			data.logReport = ellipsis + data.logReport.slice(Math.min(data.logReport.length, excess + 1));
			text = format();
		}
		return text.length > maxLength ? shorten(text, maxLength - 4) + '\n```' : text;
	}

	/**
	 * @param {{ isFeedback: boolean, reason: string, message: string, version: string, userAgent: string }} details
	 */
	function buildIssueUrl({ isFeedback, reason, message, version, userAgent }) {
		const trimmedMessage = message.trim();
		const title = isFeedback
			? (trimmedMessage ? `Feedback: ${shorten(trimmedMessage.split('\n')[0], 70)}` : 'Feedback')
			: `Error: ${shorten(reason.split('\n')[0], 100)}`;
		const write = (description, errorText) => [
			'### What happened',
			description || '_Describe what you were doing and what went wrong._',
			...(isFeedback ? [] : [ '', '### Error', '```', errorText, '```' ]),
			'',
			'### Setup',
			`- Extension version: ${version}`,
			`- Browser: ${userAgent}`,
			'',
			'### Debug data',
			'<!-- The debug data was copied to your clipboard. Paste it below (Ctrl+V), look it over, then submit. -->',
			''
		].join('\n');
		const link = body => `${issuesUrl}?${new URLSearchParams({ title, body })}`;
		let description = trimmedMessage;
		let errorText = redact(shorten(reason, 1000));
		let url = link(write(description, errorText));
		// The user's text gives way first, then the error.
		while (url.length > maxIssueUrlLength && (description.length > 0 || errorText.length > 0)) {
			// Each character can take up to 9 characters of the link once encoded: cut in proportion.
			const excess = Math.ceil((url.length - maxIssueUrlLength) / 9) + 1;
			if (description.length > 0) {
				description = shorten(description, Math.max(0, description.length - excess));
			} else {
				errorText = shorten(errorText, Math.max(0, errorText.length - excess));
			}
			url = link(write(description, errorText));
		}
		return url;
	}

	const root = /** @type {any} */ (globalThis);
	root.TW5.player.githubReport = { maxIssueUrlLength, buildIssueUrl, formatDebugData, redact };
})();
