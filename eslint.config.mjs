// Lint rules for first-party code. Vendor files and generated output are not ours to restyle.
// The overrides at the bottom list code not cleaned up yet: remove each one as its cleanup lands.

import { readFileSync, readdirSync } from 'node:fs';
import globals from 'globals';

// The top-level names declared by the classic scripts in src/shared.
function sharedScriptGlobals() {
	const names = {};
	for (const file of readdirSync('src/shared')) {
		const source = readFileSync(`src/shared/${file}`, 'utf8');
		for (const match of source.matchAll(/^(?:const|let|function|class) (\w+)/gm)) {
			names[match[1]] = 'writable';
		}
	}
	return names;
}

const baseRules = {
	'no-var': 'error',
	'eqeqeq': ['error', 'always', { null: 'ignore' }],
	'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
	'prefer-const': 'error',
	'no-trailing-spaces': 'error',
};

export default [
	{
		ignores: ['vendor/**', 'node_modules/**', '.cache/**', '_metadata/**', 'docs/**'],
	},
	{
		files: ['src/**/*.js', 'worker/**/*.js'],
		languageOptions: { ecmaVersion: 2022, sourceType: 'script' },
		rules: {
			...baseRules,
			// Classic scripts share their top-level names with the other scripts on the page.
			'no-unused-vars': ['error', { vars: 'local', args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
		},
	},
	{
		// The player page loads its own scripts as ES modules. A module sees only its imports, the browser,
		// and the top-level names of the classic scripts in src/shared that player.html loads first.
		files: ['src/player/**/*.js', 'src/entries/player.js'],
		languageOptions: {
			sourceType: 'module',
			globals: { ...globals.browser, chrome: 'readonly', TW5: 'readonly', ...sharedScriptGlobals() },
		},
		rules: {
			'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
			'no-undef': 'error',
		},
	},
	{
		files: ['tests/**/*.mjs', '*.mjs'],
		languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
		rules: baseRules,
	},

	// Not cleaned up yet.
	{
		// Other scripts reassign these files' top-level globals, which this file alone can't see.
		files: ['src/entries/content.js', 'src/entries/player.js', 'src/shared/state.js'],
		rules: { 'prefer-const': 'off' },
	},
	{
		// Loose equality is replaced by strict equality in the naming and consistency pass.
		files: ['src/**/*.js', 'worker/**/*.js'],
		rules: { 'eqeqeq': 'off' },
	},
	{
		// The worker is rewritten in its own pass.
		files: ['worker/**/*.js'],
		rules: { 'no-var': 'off' },
	},
];
