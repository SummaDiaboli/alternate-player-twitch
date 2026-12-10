import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { FIRST_PARTY_JS, MODULE_JS } from './contracts.mjs';
import { read } from './harness.mjs';

for (const file of FIRST_PARTY_JS) {
	if (MODULE_JS.includes(file)) {
		test(`${file} parses as an ES module`, () => {
			assert.doesNotThrow(() => new vm.SourceTextModule(read(file), { identifier: file }));
			// Modules are always strict.
			assert.doesNotMatch(read(file), /'use strict';/);
		});
	} else {
		test(`${file} parses as JavaScript`, () => {
			const result = spawnSync(process.execPath, ['--check', file], { cwd: process.cwd(), encoding: 'utf8' });
			assert.equal(result.status, 0, result.stderr);
			assert.match(read(file), /'use strict';/);
		});
	}
}
