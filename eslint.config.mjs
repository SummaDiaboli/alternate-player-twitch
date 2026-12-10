// Lint rules for first-party code. Vendor files and generated output are not ours to restyle.
// The overrides at the bottom list code not cleaned up yet: remove each one as its cleanup lands.

import globals from 'globals';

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
		// First-party code is ES modules. A module sees only its imports and the browser.
		files: ['src/**/*.js', 'worker/**/*.js'],
		languageOptions: {
			ecmaVersion: 2022,
			sourceType: 'module',
			globals: { ...globals.browser, chrome: 'readonly' },
		},
		rules: { ...baseRules, 'no-undef': 'error' },
	},
	{
		// Chrome runs these only as classic scripts: content scripts, and gqltoken.js in Twitch's own page.
		files: ['src/entries/content.js', 'src/entries/autoclaim.js', 'src/entries/gqltoken.js'],
		languageOptions: { sourceType: 'script' },
	},
	{
		// The background service worker.
		files: ['src/entries/background.js'],
		languageOptions: { globals: { ...globals.serviceworker, chrome: 'readonly' } },
	},
	{
		// The worker is a classic worker script until its own pass.
		files: ['worker/**/*.js'],
		languageOptions: { sourceType: 'script', globals: { ...globals.worker } },
		rules: { 'no-undef': 'off' },
	},
	{
		files: ['tests/**/*.mjs', '*.mjs'],
		languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
		rules: baseRules,
	},

	// Not cleaned up yet.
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
