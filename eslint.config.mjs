// Lint rules for first-party code. Vendor files and generated output are not ours to restyle.
// The overrides at the bottom list code not cleaned up yet: remove each one as its cleanup lands.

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
