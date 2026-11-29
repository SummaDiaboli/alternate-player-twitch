// @ts-check
'use strict';

{
	const INTEGRITY_URL = 'https://gql.twitch.tv/integrity';
	const CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
	const TOKEN_COOKIE = 'tw5~gqltoken';
	const TOKEN_PATH = '/tw5~storage/';
	const TOKEN_REQUEST_PARAM = 'tw5gqltoken';
	const METADATA_POLL_DELAY = 100;
	const METADATA_POLL_ATTEMPTS = 50;
	const CREDENTIALS_PREFIX = 'tw5~';

	const frameCredentials = (() => {
		try {
			const frameName = String(window.name || '');
			if (!frameName.startsWith(CREDENTIALS_PREFIX)) {
				return { authToken: '', deviceId: '' };
			}
			const parsed = JSON.parse(frameName.slice(CREDENTIALS_PREFIX.length));
			return {
				authToken: typeof parsed.authToken == 'string' ? parsed.authToken : '',
				deviceId: typeof parsed.deviceId == 'string' ? parsed.deviceId : ''
			};
		} catch (_) {
			return { authToken: '', deviceId: '' };
		}
	})();

	/** @param {string} name */
	function readCookie(name) {
		const prefix = `${name}=`;
		for (const part of document.cookie.split(';')) {
			const cookie = part.trim();
			if (cookie.startsWith(prefix)) {
				return decodeURIComponent(cookie.slice(prefix.length));
			}
		}
		return '';
	}

	function readAuthToken() {
		if (frameCredentials.authToken !== '') {
			return frameCredentials.authToken;
		}
		try {
			const user = JSON.parse(readCookie('twilight-user'));
			if (user && typeof user.authToken == 'string' && user.authToken !== '') {
				return user.authToken;
			}
		} catch (_) {}
		return '';
	}

	function readStorageValue(name) {
		try {
			const stored = window.localStorage.getItem(name);
			if (stored === null) {
				return '';
			}
			const value = JSON.parse(stored);
			return typeof value == 'string' ? value : '';
		} catch (_) {
			return '';
		}
	}

	function readBuildId() {
		const page = /** @type {{ __twilightBuildID?: unknown }} */ (window);
		return typeof page.__twilightBuildID == 'string' ? page.__twilightBuildID : '';
	}

	/** @param {number} lengthCount */
	function createId(lengthCount) {
		const allowedChars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
		let resultText = '';
		while (resultText.length !== lengthCount) {
			resultText += allowedChars.charAt(Math.floor(Math.random() * allowedChars.length));
		}
		return resultText;
	}

	/** @param {unknown} headersValue @param {string} name */
	function readHeader(headersValue, name) {
		if (!headersValue) {
			return '';
		}
		const headers = /** @type {{ get?: (name: string) => unknown, [key: string]: unknown }} */ (headersValue);
		if (typeof headers.get == 'function') {
			return String(headers.get(name) || '');
		}
		return String(headers[name] || headers[name.toLowerCase()] || '');
	}

	/** @param {unknown} input */
	function getRequestUrl(input) {
		if (typeof input == 'string') {
			return input;
		}
		if (input instanceof URL) {
			return input.href;
		}
		const request = /** @type {{ url?: unknown }} */ (input);
		return typeof request.url == 'string' ? request.url : '';
	}

	/** @param {Response} response */
	function storeIntegrityToken(response) {
		if (!response.ok || response.status !== 200) {
			console.warn(`[TW5] Integrity token request failed: HTTP ${response.status}`);
			return;
		}
		response.clone().json().then(result => {
			const token = result && result.token;
			const expiration = result && result.expiration;
			if (typeof token != 'string' || token === '' || !Number.isSafeInteger(expiration)) {
				return;
			}
			const currentTime = Date.now();
			const expiresAfterMs = Math.min(Math.max(expiration - 3 * 60 * 1e3, currentTime + 60 * 60 * 1e3), currentTime + 24 * 60 * 60 * 1e3);
			document.cookie = `${TOKEN_COOKIE}=${encodeURIComponent(JSON.stringify({ token, expiresAfterMs }))}; path=${TOKEN_PATH}; samesite=none; secure; max-age=86400`;
		}).catch(() => {});
	}

	/** @type {typeof fetch} */
	let wrappedFetch = window.fetch;

	function interceptFunction() {
		const originalFetch = window.fetch;
		wrappedFetch = function (input, init) {
			const promise = originalFetch(input, init);
			const requestInit = /** @type {RequestInit | undefined} */ (init);
			const method = requestInit && typeof requestInit.method == 'string' ? requestInit.method.toUpperCase() : '';
			const authorization = readHeader(requestInit && requestInit.headers, 'Authorization');
			if (getRequestUrl(input) === INTEGRITY_URL && method === 'POST' && authorization !== '') {
				promise.then(storeIntegrityToken).catch(() => {});
			}
			return promise;
		};
		window.fetch = wrappedFetch;
	}

	/** @param {string} buildId @param {string} sessionId */
	function requestIntegrityToken(buildId, sessionId) {
		const authToken = readAuthToken();
		if (authToken === '') {
			console.warn('[TW5] Integrity token request skipped: no auth token');
			return;
		}
		const headers = {
			'Authorization': `OAuth ${authToken}`,
			'Client-Id': CLIENT_ID,
			'Client-Request-Id': createId(32),
			'Client-Session-Id': sessionId || createId(16),
			'Client-Version': buildId || readCookie('tw5~clientversion'),
			'X-Device-Id': frameCredentials.deviceId || readCookie('unique_id') || createId(16)
		};
		wrappedFetch(INTEGRITY_URL, { method: 'POST', headers }).catch(() => {});
	}

	/** @param {number} [attemptCount] */
	function requestIntegrityTokenWhenReady(attemptCount = 0) {
		const buildId = readBuildId();
		const sessionId = readStorageValue('local_storage_app_session_id');
		if ((buildId !== '' && sessionId !== '') || attemptCount >= METADATA_POLL_ATTEMPTS) {
			requestIntegrityToken(buildId, sessionId);
			return;
		}
		setTimeout(() => requestIntegrityTokenWhenReady(attemptCount + 1), METADATA_POLL_DELAY);
	}

	interceptFunction();
	if (new URLSearchParams(window.location.search).has(TOKEN_REQUEST_PARAM)) {
		if (document.readyState === 'loading' && typeof document.addEventListener == 'function') {
			document.addEventListener('DOMContentLoaded', () => requestIntegrityTokenWhenReady(), { once: true });
		} else {
			requestIntegrityTokenWhenReady();
		}
	}
}
