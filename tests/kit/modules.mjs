// Loads the player's ES modules into a test's vm context, so they run against that test's fake browser.
// Needs node --experimental-vm-modules (see the test script in package.json).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const appFile = path.join(ROOT, 'src/player/app.js');
const realSuffix = '#real';

/**
 * Loads `file` and the modules it imports into `context`, each once per context.
 *
 * The module under test runs for real. The modules it imports are real too, except that any name a test
 * already put on the context (a fake `showElement`, `globalQueue`, `extensionVersion`…) replaces the real
 * export, as it did when the player's scripts shared globals. Modules on the context under the names in
 * src/player/app.js (`player`, `control`, `events`…) are handed to app.js with provide().
 *
 * @param {object} context A context from vm.createContext.
 * @param {string} file Path from the repository root, such as 'src/player/split.js'.
 * @returns {Promise<Record<string, any>>} The module's exports.
 */
export async function loadModule(context, file) {
	const target = path.join(ROOT, file);
	const loader = loaderFor(context);
	const module = loader.get(target, target);
	if (module.status === 'unlinked') {
		await module.link((specifier, referencingModule) => loader.resolve(specifier, referencingModule, target));
	}
	if (module.status === 'linked') {
		const app = loader.loaded.get(appFile);
		if (app) {
			await app.evaluate();
			const names = app.namespace.moduleNames.filter(name => Object.prototype.hasOwnProperty.call(context, name));
			app.namespace.provide(Object.fromEntries(names.map(name => [ name, context[name] ])));
		}
		await module.evaluate();
	}
	return module.namespace;
}

const loaders = new WeakMap();

function loaderFor(context) {
	if (!loaders.has(context)) {
		const loaded = new Map();
		const get = (file, target) => {
			if (!loaded.has(file)) {
				loaded.set(file, create(context, loaded, file, target));
			}
			return loaded.get(file);
		};
		const resolve = (specifier, referencingModule, target) => {
			const from = referencingModule.identifier;
			if (specifier === realSuffix) {
				return loaded.get(`${from}${realSuffix}`);
			}
			return get(path.resolve(path.dirname(from), specifier), target);
		};
		loaders.set(context, { loaded, get, resolve });
	}
	return loaders.get(context);
}

function create(context, loaded, file, target) {
	const source = readFileSync(file, 'utf8');
	const names = exportNames(source);
	const overridden = file === target || file === appFile ? [] : names.filter(name => Object.prototype.hasOwnProperty.call(context, name));
	if (overridden.length === 0) {
		return new vm.SourceTextModule(source, { identifier: file, context });
	}
	// Re-export the real module, except the names the test supplies on its context. When the test supplies
	// every name, the real module does not run at all.
	const kept = names.filter(name => !overridden.includes(name));
	if (kept.length > 0) {
		loaded.set(`${file}${realSuffix}`, new vm.SourceTextModule(source, { identifier: file, context }));
	}
	const mixed = [
		...kept.length > 0 ? [ `export { ${kept.join(', ')} } from '${realSuffix}';` ] : [],
		...overridden.map(name => `export const ${name} = globalThis[${JSON.stringify(name)}];`)
	].join('\n');
	return new vm.SourceTextModule(mixed, { identifier: file, context });
}

function exportNames(source) {
	const names = [...source.matchAll(/^export (?:async )?(?:function\*?|class|const|let|var) (\w+)/gm)].map(match => match[1]);
	for (const match of source.matchAll(/^export \{([^}]*)\};?$/gm)) {
		names.push(...match[1].split(',').map(name => name.trim().split(/\s+as\s+/).pop()).filter(Boolean));
	}
	return names;
}
