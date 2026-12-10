import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { FIRST_PARTY_JS } from './contracts.mjs';

const textExtensions = /\.(?:js|mjs|json|html|css|svg|md|wat)$/;
const trackedTextFiles = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
	.split('\n')
	.filter(file => textExtensions.test(file) && !file.startsWith('vendor/'));

test('text files have no byte order mark', () => {
	const withBom = trackedTextFiles.filter(file => readFileSync(file).subarray(0, 3).equals(Buffer.from([ 0xef, 0xbb, 0xbf ])));
	assert.deepEqual(withBom, []);
});

test('every first-party script is type checked by a tsconfig', () => {
	const checked = new Set();
	const patterns = [];
	for (const config of [ 'tsconfig.player.json', 'tsconfig.content.json', 'tsconfig.background.json' ]) {
		const { files = [], include = [] } = JSON.parse(readFileSync(config, 'utf8'));
		for (const file of files) {
			checked.add(file);
		}
		// include holds paths with * for any file name in one folder.
		patterns.push(...include.map(glob => new RegExp(`^${glob.replace(/[.]/g, '\\.').replace(/\*/g, '[^/]*')}$`)));
	}
	const unchecked = FIRST_PARTY_JS.filter(file => !checked.has(file) && !patterns.some(pattern => pattern.test(file)));
	assert.deepEqual(unchecked, []);
});

test('no first-party script turns type checking off', () => {
	const unchecked = FIRST_PARTY_JS.filter(file => /@ts-nocheck/.test(readFileSync(file, 'utf8')));
	assert.deepEqual(unchecked, []);
});

test('first-party scripts indent with tabs', () => {
	const spaceIndented = FIRST_PARTY_JS.filter(file => /^ {2,}\S/m.test(readFileSync(file, 'utf8')));
	assert.deepEqual(spaceIndented, []);
});

test('Chrome\'s generated rule index is not tracked', () => {
	const tracked = execFileSync('git', ['ls-files', '_metadata'], { encoding: 'utf8' }).trim();
	assert.equal(tracked, '');
});

// Russian names left by the original author. Stored settings keys (their migration), language names and the
// worker's fields (renamed with the worker) stay.
const CYRILLIC_ALLOWED = new Set([ 'src/shared/settings.js', 'src/shared/i18n.js', 'src/player/stats.js', 'src/player/workerAdapter.js' ]);

test('first-party code has no Russian names or messages', () => {
	for (const file of FIRST_PARTY_JS) {
		if (!CYRILLIC_ALLOWED.has(file)) {
			assert.doesNotMatch(readFileSync(file, 'utf8'), /[Ѐ-ӿ]/, file);
		}
	}
});

test('names have no Hungarian type prefixes (oObject, nNumber)', () => {
	for (const file of FIRST_PARTY_JS) {
		// The worker's stats fields (data.nAudioObjectType) are renamed with the worker.
		const source = readFileSync(file, 'utf8').replace(/\bdata\.n[A-Z]\w*/g, '');
		assert.doesNotMatch(source, /\b_?[on][A-Z][a-z]\w*/, file);
	}
});

test('names do not end in a 2 to tell them apart from another name', () => {
	// Stored settings keys, HTTP/2, the numbered clip IDs of an ad, and MessageChannel's second port.
	const allowed = new Set([ 'volume2', 'replayDuration2', 'isHTTP2', 'clipId2', 'port2' ]);
	for (const file of FIRST_PARTY_JS) {
		const found = [ ...readFileSync(file, 'utf8').matchAll(/(?<!#)\b[A-Za-z_$][\w$]*[a-z_]2\b/g) ].map(match => match[0]).filter(name => !allowed.has(name));
		assert.deepEqual([ ...new Set(found) ], [], file);
	}
});
