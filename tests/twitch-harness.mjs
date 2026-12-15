// Loads the real src/player/twitch.js with a fake GQL server, cookies and extension storage.
import vm from 'node:vm';
import { loadModule } from './kit/modules.mjs';

export async function createTwitch(tokenFor = () => ({}), options = {}) {
	const storedValues = { ...options.storedValues };
	const storageListeners = [];
	const cookieListeners = [];
	const shownMessages = [];
	const sentEvents = [];
	const sentRequests = [];
	const messageListeners = [];
	const isObject = value => value !== null && typeof value === 'object';
	const context = {
		URL, Map, Set, Promise, JSON, Math, Date, Error, Number, String, Object, Array,
		console,
		setTimeout: () => 0,
		performance: { now: () => 0 },
		navigator: { userAgent: 'Chrome/120', userAgentData: { mobile: false } },
		getMessageText: () => '',
		localStorage: { getItem: () => null, setItem() {} },
		document: { addEventListener() {} },
		chrome: {
			runtime: { onMessage: { addListener(listener) { messageListeners.push(listener); } }, getManifest: () => ({ version: '1' }) },
			tabs: { TAB_ID_NONE: -1 },
			cookies: { onChanged: { addListener(listener) { cookieListeners.push(listener); } } },
			storage: {
				local: {
					get(key) {
						const values = key in storedValues ? { [key]: storedValues[key] } : {};
						return new Promise(resolve => setImmediate(() => resolve(values)));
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
		settings: options.settings || { get: () => .5 },
		getCurrentTabId: () => 7,
		log: { logInfo() {}, logOk() {}, logError() {}, fixed: String, describe: String },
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
				const parsedBody = JSON.parse(body);
				sentRequests.push({ headers, body: parsedBody });
				// options.answer(body) can answer other requests (followed channels, drops) itself.
				const answer = options.answer && options.answer(parsedBody);
				if (answer) {
					return Promise.resolve(answer);
				}
				const query = parsedBody.query || '';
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
	const twitch = (await loadModule(context, 'src/player/twitch.js')).createTwitch();
	const changeStoredValue = (key, value) => {
		storedValues[key] = value;
		for (const listener of storageListeners) listener({ [key]: { newValue: value } }, 'local');
	};
	const changeCookie = cookie => {
		for (const listener of cookieListeners) listener({ removed: false, cause: 'explicit', cookie });
	};
	// A message from a content script in this tab, such as the chat saying which channel it shows.
	const sendRuntimeMessage = message => messageListeners.map(listener => listener(message, { tab: { id: 7 } }, () => {}));
	return { twitch, shownMessages, sentRequests, sentEvents, changeStoredValue, changeCookie, sendRuntimeMessage };
}
