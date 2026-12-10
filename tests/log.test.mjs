// The log's value formatters, used inside log lines.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { loadCommon } from './harness.mjs';
import { FIRST_PARTY_JS } from './contracts.mjs';

test('numbers are written with a fixed number of decimals, and anything else as NaN', async () => {
	const { log } = await loadCommon();
	assert.equal(log.fixed(1.25, 0), '1');
	assert.equal(log.fixed(1.25, 1), '1.3');
	assert.equal(log.fixed(1, 3), '1.000');
	assert.equal(log.fixed(undefined, 1), 'NaN');
});

test('values are described: objects as JSON, functions by name', async () => {
	const { log } = await loadCommon();
	assert.equal(log.describe({ a: 1 }), '{"a":1}');
	assert.equal(log.describe(function handler() {}), '[function handler]');
	assert.equal(log.describe(Symbol('x')), '[symbol]');
	assert.equal(log.describe(3), '3');
	assert.equal(log.describe(null), 'null');
});

test('the old one-letter formatter names are gone', () => {
	for (const file of FIRST_PARTY_JS) {
		assert.doesNotMatch(readFileSync(file, 'utf8'), /\blog\.(?:O|F[0-3])\b/, file);
	}
});
