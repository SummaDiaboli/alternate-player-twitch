// The GQL token script in the Twitch page, and how the player retries with a fresh token.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { GQLTOKEN_ENTRY_JS } from './contracts.mjs';
import { read } from './harness.mjs';
import { manifest, playerCode } from './kit/sources.mjs';

function runGqlTokenScript({ cookie = '', search = '', buildId = 'build-id', sessionId = 'session-id', frameName = '' } = {}) {
	const calls = [];
	const timers = [];
	const cookieStore = new Map();
	for (const part of cookie.split(';')) {
		const separator = part.indexOf('=');
		if (separator !== -1) {
			cookieStore.set(part.slice(0, separator).trim(), part.slice(separator + 1));
		}
	}
	const metadata = { buildId, sessionId };
	const windowObject = {
		name: frameName,
		get __twilightBuildID() {
			return metadata.buildId;
		},
		location: { search },
		localStorage: {
			getItem(name) {
				return name === 'local_storage_app_session_id' && metadata.sessionId !== '' ? JSON.stringify(metadata.sessionId) : null;
			}
		},
		fetch(input, init) {
			calls.push({ input, init });
			return Promise.resolve({
				ok: true,
				status: 200,
				clone() {
					return {
						json: () => Promise.resolve({ token: 'site-token', expiration: Date.now() + 4 * 60 * 60 * 1e3 })
					};
				}
			});
		}
	};
	const documentObject = {
		get cookie() {
			return [...cookieStore].map(([name, value]) => `${name}=${value}`).join('; ');
		},
		set cookie(value) {
			const assignment = value.split(';')[0];
			const separator = assignment.indexOf('=');
			cookieStore.set(assignment.slice(0, separator).trim(), assignment.slice(separator + 1));
		}
	};
	const context = vm.createContext({
		window: windowObject,
		document: documentObject,
		URLSearchParams,
		URL,
		Date,
		JSON,
		Math,
		Number,
		Promise,
		console: { warn() {}, error() {}, log() {} },
		setTimeout(callback, delay) {
			timers.push({ callback, delay });
			return timers.length;
		},
		decodeURIComponent,
		encodeURIComponent,
		String
	});
	vm.runInContext(read(GQLTOKEN_ENTRY_JS), context);
	return { calls, cookieStore, windowObject, metadata, timers };
}

async function flushPromises() {
	await new Promise(resolve => setImmediate(resolve));
}

test('GQL token interceptor runs in the Twitch page world', () => {
	const entry = manifest.content_scripts.find(scriptEntry => scriptEntry.js.includes(GQLTOKEN_ENTRY_JS));
	assert.ok(entry, 'GQL token entry not found');
	assert.equal(entry.world, 'MAIN');
	assert.equal(entry.run_at, 'document_start');
	assert.equal(entry.all_frames, true);
	assert.ok(playerCode.includes('https://www.twitch.tv/popout/?tw5gqltoken=1'));
	assert.ok(playerCode.includes("frame.name = `tw5~${JSON.stringify({ authToken: _viewerToken, deviceId: _deviceId })}`"));
	assert.ok(read(GQLTOKEN_ENTRY_JS).includes('https://k.twitchcdn.net/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/p.js'));
	assert.ok(read(GQLTOKEN_ENTRY_JS).includes("document.addEventListener('kpsdk-ready'"));
	for (const expected of ["protocol: 'https'", "method: 'POST'", "domain: 'gql.twitch.tv'", "path: '/integrity'"]) {
		assert.ok(read(GQLTOKEN_ENTRY_JS).includes(expected), `${expected} missing from KPSDK endpoint`);
	}
});

test('GQL token frame requests and stores an integrity token', async () => {
	const authCookie = encodeURIComponent(JSON.stringify({ authToken: 'oauth-token' }));
	const { calls, cookieStore } = runGqlTokenScript({
		cookie: `twilight-user=${authCookie}; unique_id=device-id`,
		search: '?tw5gqltoken=1'
	});
	await flushPromises();
	assert.equal(calls.length, 1);
	assert.equal(calls[0].input, 'https://gql.twitch.tv/integrity');
	assert.equal(calls[0].init.method, 'POST');
	assert.equal(calls[0].init.headers.Authorization, 'OAuth oauth-token');
	assert.equal(calls[0].init.headers['X-Device-Id'], 'device-id');
	assert.equal(calls[0].init.headers['Client-Session-Id'], 'session-id');
	assert.equal(calls[0].init.headers['Client-Version'], 'build-id');
	const stored = JSON.parse(decodeURIComponent(cookieStore.get('tw5~gqltoken')));
	assert.equal(stored.token, 'site-token');
	assert.ok(stored.expiresAfterMs > Date.now());
});

test('GQL token frame uses credentials supplied by the player', async () => {
	const { calls } = runGqlTokenScript({
		search: '?tw5gqltoken=1',
		frameName: `tw5~${JSON.stringify({ authToken: 'frame-token', deviceId: 'frame-device' })}`
	});
	await flushPromises();
	assert.equal(calls.length, 1);
	assert.equal(calls[0].init.headers.Authorization, 'OAuth frame-token');
	assert.equal(calls[0].init.headers['X-Device-Id'], 'frame-device');
});

test('GQL token script captures Twitch-initiated integrity responses', async () => {
	const authCookie = encodeURIComponent(JSON.stringify({ authToken: 'oauth-token' }));
	const { windowObject, cookieStore } = runGqlTokenScript({ cookie: `twilight-user=${authCookie}` });
	await windowObject.fetch('https://gql.twitch.tv/integrity', {
		method: 'POST',
		headers: { Authorization: 'OAuth oauth-token' }
	});
	await flushPromises();
	assert.ok(cookieStore.has('tw5~gqltoken'));
});

test('GQL token frame waits for Twitch build and session metadata', async () => {
	const authCookie = encodeURIComponent(JSON.stringify({ authToken: 'oauth-token' }));
	const { calls, metadata, timers } = runGqlTokenScript({
		cookie: `twilight-user=${authCookie}; unique_id=device-id`,
		search: '?tw5gqltoken=1',
		buildId: '',
		sessionId: ''
	});
	assert.equal(calls.length, 0);
	assert.equal(timers.length, 1);
	metadata.buildId = 'late-build-id';
	metadata.sessionId = 'late-session-id';
	timers.shift().callback();
	await flushPromises();
	assert.equal(calls.length, 1);
	assert.equal(calls[0].init.headers['Client-Version'], 'late-build-id');
	assert.equal(calls[0].init.headers['Client-Session-Id'], 'late-session-id');
});

test('follow failures retry once with a fresh GQL token and refresh metadata', () => {
	const twitchCode = read('src/player/twitch.js');
	assert.ok(!twitchCode.includes('isFreshToken'));
	assert.ok(twitchCode.includes('if (!shouldSendGqlToken) {'));
	assert.equal((twitchCode.match(/getGqlToken\(\)\.then\(token =>/g) || []).length, 2);
	assert.equal((twitchCode.match(/updateViewerAndChannelMetadata\(\);/g) || []).length, 2);
	assert.ok(twitchCode.includes('console.error(`[Twitch] Failed to follow channel. ${reasonValue}`)'));
});
