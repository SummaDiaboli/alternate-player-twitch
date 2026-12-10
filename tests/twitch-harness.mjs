// Loads the real src/player/twitch.js with a fake GQL server, cookies and extension storage.
import vm from 'node:vm';
import { helperConstantsSource, read } from './harness.mjs';

export function createTwitch(tokenFor = () => ({}), options = {}) {
	const storedValues = { ...options.storedValues };
	const storageListeners = [];
	const cookieListeners = [];
	const shownMessages = [];
	const sentEvents = [];
	const sentRequests = [];
	const isObject = value => value !== null && typeof value === 'object';
	const context = {
		URL, Map, Set, Promise, JSON, Math, Date, Error, Number, String, Object, Array,
		console,
		setTimeout: () => 0,
		performance: { now: () => 0 },
		TW5: { player: {}, state: {}, messages: { getMessageText: () => '' } },
		localStorage: { getItem: () => null, setItem() {} },
		document: { addEventListener() {} },
		chrome: {
			runtime: { onMessage: { addListener() {} } },
			cookies: { onChanged: { addListener(listener) { cookieListeners.push(listener); } } },
			storage: {
				local: {
					get(key, callback) {
						const values = key in storedValues ? { [key]: storedValues[key] } : {};
						setImmediate(() => callback(values));
					}
				},
				onChanged: { addListener(listener) { storageListeners.push(listener); } }
			}
		},
		assert(condition) { if (!condition) throw new Error('assertion failed'); },
		isObject,
		isNonEmptyString: value => typeof value === 'string' && value !== '',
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
		getAllCookies: () => Promise.resolve(options.cookies || []),
		settings: { get: () => .5 },
		log: { logInfo() {}, logOk() {}, logError() {}, F0: String },
		events: { sendEvent: name => sentEvents.push(name) },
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
	// The real getChatUrl; the rest of helpers.js needs a browser to load.
	const chatUrlSource = /^function getChatUrl\([\s\S]*?^\}$/m.exec(read('src/shared/helpers.js').replace(/\r\n/g, '\n'));
	vm.runInContext(chatUrlSource[0], context, { filename: 'src/shared/helpers.js' });
	vm.runInContext(helperConstantsSource('twitchClientId', 'chatThemeStorageKey'), context);
	vm.runInContext(read('src/player/twitch.js'), context, { filename: 'src/player/twitch.js' });
	const twitch = vm.runInContext('TW5.player.twitch.create()', context);
	const changeStoredValue = (key, value) => {
		storedValues[key] = value;
		for (const listener of storageListeners) listener({ [key]: { newValue: value } }, 'local');
	};
	const changeCookie = cookie => {
		for (const listener of cookieListeners) listener({ removed: false, cause: 'explicit', cookie });
	};
	return { twitch, shownMessages, sentRequests, sentEvents, changeStoredValue, changeCookie };
}
