import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SHARED_RUNTIME_JS } from './contracts.mjs';
import { loadModule } from './kit/modules.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function read(relativePath) {
	return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

export function readJson(relativePath) {
	return JSON.parse(read(relativePath));
}

// Like Chrome's extension APIs: the result goes to the callback when there is one, else to the returned promise.
function answer(value, callback) {
	if (callback) {
		callback(value);
		return void 0;
	}
	return Promise.resolve(value);
}

function makeChrome(messages, storageData, calls) {
	return {
		i18n: {
			getMessage(name, substitution) {
				const entry = messages[name];
				if (!entry || !entry.message) {
					return '';
				}
				let text = entry.message;
				if (substitution !== void 0) {
					const substitutions = typeof substitution === 'string' ? [ substitution ] : substitution;
					text = text.replace(/\$(\d+)/g, (_, index) => substitutions[Number(index) - 1] ?? '');
				}
				return text;
			}
		},
		runtime: {
			lastError: void 0,
			getManifest() {
				return readJson('manifest.json');
			},
			getURL(resource) {
				return 'chrome-extension://test/' + resource;
			}
		},
		storage: {
			local: {
				get(_keys, callback) {
					return answer({ ...storageData }, callback);
				},
				set(values, callback) {
					calls.writes.push({ type: 'set', values: { ...values } });
					Object.assign(storageData, values);
					return answer(void 0, callback);
				},
				remove(keys, callback) {
					const names = Array.isArray(keys) ? keys : [keys];
					calls.writes.push({ type: 'remove', keys: [...names] });
					for (const key of names) delete storageData[key];
					return answer(void 0, callback);
				},
				clear(callback) {
					calls.writes.push({ type: 'clear' });
					for (const key of Object.keys(storageData)) {
						delete storageData[key];
					}
					return answer(void 0, callback);
				}
			},
			// Tests fire changes saved by another page through calls.storageListeners.
			onChanged: {
				addListener(listener) {
					calls.storageListeners.push(listener);
				}
			}
		}
	};
}

// Loads the shared modules in a VM with browser APIs stubbed, and returns their exports.
export async function loadCommon({ locale = 'en', storage = {} } = {}) {
	const messages = readJson(`_locales/${locale}/messages.json`);
	const storageData = { ...storage };
	const sessionData = {};
	const calls = { writes: [], logs: [], timers: [], storageListeners: [] };
	let nextTimer = 1;

	const context = {
		console: {
			log: (...args) => calls.logs.push(['log', ...args]),
			warn: (...args) => calls.logs.push(['warn', ...args]),
			error: (...args) => calls.logs.push(['error', ...args])
		},
		setTimeout(fn, delay) {
			const id = nextTimer++;
			calls.timers.push({ id, fn, delay });
			return id;
		},
		clearTimeout(id) {
			calls.timers = calls.timers.filter(timer => timer.id !== id);
		},
		performance: { now: () => 0 },
		fetch(resource) {
			const match = /_locales\/([a-z]+)\/messages\.json$/.exec(String(resource));
			const data = match ? readJson(`_locales/${match[1]}/messages.json`) : null;
			return Promise.resolve({
				ok: data !== null,
				status: data === null ? 404 : 200,
				json: () => Promise.resolve(data)
			});
		},
		navigator: {
			userAgent: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
			userAgentData: {
				brands: [{ brand: 'Chromium', version: '120' }],
				mobile: false
			}
		},
		sessionStorage: {
			getItem(key) {
				return Object.prototype.hasOwnProperty.call(sessionData, key) ? sessionData[key] : null;
			},
			setItem(key, value) {
				sessionData[key] = String(value);
			},
			removeItem(key) {
				delete sessionData[key];
			}
		},
		NodeList: class NodeList {},
		HTMLCollection: class HTMLCollection {},
		window: {
			PointerEvent: class PointerEvent {},
			addEventListener() {},
			location: { reload() {} }
		},
		document: {
			currentScript: void 0,
			getElementById() { return null; },
			querySelectorAll() { return []; },
			createElement() { return { parentNode: { appendChild() {} } }; }
		},
		chrome: makeChrome(messages, storageData, calls)
	};
	context.globalThis = context;

	vm.createContext(context);
	// Every shared module's exports, by name.
	const api = {};
	for (const file of SHARED_RUNTIME_JS) {
		Object.assign(api, await loadModule(context, file));
	}

	return { ...api, calls, storageData, sessionData, messages, context };
}
