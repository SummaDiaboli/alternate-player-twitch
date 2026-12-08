// Loads the real src/player/twitch.js with a fake GQL server, to check backup stream tokens.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { read } from './harness.mjs';

function createTwitch(tokenFor) {
	const shownMessages = [];
	const sentRequests = [];
	const isObject = value => value !== null && typeof value == 'object';
	const context = {
		URL, Map, Set, Promise, JSON, Math, Date, Error, Number, String, Object, Array,
		console,
		setTimeout: () => 0,
		performance: { now: () => 0 },
		TW5: { player: {}, state: {}, messages: { getMessageText: () => '' } },
		localStorage: { getItem: () => null, setItem() {} },
		document: { addEventListener() {} },
		chrome: { runtime: { onMessage: { addListener() {} } }, cookies: { onChanged: { addListener() {} } } },
		assert(condition) { if (!condition) throw new Error('assertion failed'); },
		isObject,
		isNonEmptyString: value => typeof value == 'string' && value !== '',
		wrapErrors: callback => callback,
		chain(value, ...names) {
			for (const name of names) {
				if (!isObject(value)) return null;
				value = value[name];
			}
			return value;
		},
		createGqlRequestBody: (text, variables) => JSON.stringify({ query: text, variables }),
		metadataLoadMaxDuration: 15e3,
		getAllCookies: () => Promise.resolve([]),
		settings: { get: () => .5 },
		log: { logInfo() {}, logOk() {}, logError() {}, F0: String },
		debug: {
			saveStreamToken() {},
			finishAndShowMessage(code) {
				shownMessages.push(code);
				throw void 0;
			}
		},
		loader: {
			load(promiseCancellation, method, url, duration, headers, body) {
				sentRequests.push({ headers, body: JSON.parse(body) });
				const query = JSON.parse(body).query;
				const data = {};
				for (const [ , alias, playerType ] of query.matchAll(/(t\d+): streamPlaybackAccessToken\([^)]*playerType: "([^"]+)"/g)) {
					data[alias] = {
						value: JSON.stringify({ channel: 'somechannel', channel_id: 42, ...tokenFor(playerType) }),
						signature: 'signature'
					};
				}
				return Promise.resolve({ data });
			}
		}
	};
	context.globalThis = context;
	vm.createContext(context);
	vm.runInContext(read('src/player/twitch.js'), context, { filename: 'src/player/twitch.js' });
	const twitch = vm.runInContext('TW5.player.twitch.create()', context);
	return { twitch, shownMessages, sentRequests };
}

test('backup tokens for all player types come from one anonymous request', async () => {
	const { twitch, sentRequests } = createTwitch(() => ({}));
	await twitch.startInternal('somechannel');
	const types = twitch.getBackupPlayerTypes();
	const urls = await twitch.getBackupOptionListUrls(null, types);
	assert.equal(sentRequests.length, 1);
	assert.equal(sentRequests[0].headers.Authorization, undefined, 'no login sent');
	assert.deepEqual([ ...urls.keys() ], [ ...types ]);
	for (const url of urls.values()) {
		assert.match(url, /^https:\/\/usher\.ttvnw\.net\/api\/channel\/hls\/somechannel\.m3u8\?/);
	}
});

test('an encrypted backup token fails only that player type, not the player', async () => {
	const { twitch, shownMessages } = createTwitch(playerType => playerType === 'autoplay' ? { ci_gb: true } : {});
	await twitch.startInternal('somechannel');
	const urls = await twitch.getBackupOptionListUrls(null, twitch.getBackupPlayerTypes());
	assert.deepEqual(shownMessages, [], 'no error page');
	assert.doesNotMatch(urls.get('autoplay'), /^https?:/, 'autoplay marked as failed');
	assert.match(urls.get('popout'), /^https:/, 'other types still usable');
});
