// Both the original author and the current maintainer are credited.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { read, readJson } from './harness.mjs';

const ORIGINAL = 'Alexander Choporov (CoolCmd)';
const MAINTAINER = 'Salim Hussaini (SummaDiaboli)';

test('the manifest names the original author and the current maintainer', () => {
	assert.equal(readJson('manifest.json').author, `${ORIGINAL}, ${MAINTAINER}`);
});

test('the license keeps the original copyright and adds the maintainer\'s', () => {
	const license = read('LICENSE');
	assert.match(license, /^Copyright 2016-2023 Alexander Choporov \(CoolCmd\)\r?\nCopyright 2025-2027 Salim Hussaini \(SummaDiaboli\)$/m);
});

test('the readme credits both', () => {
	const credits = /## Credits\r?\n([\s\S]*?)\r?\n## /.exec(read('README.md'));
	assert.ok(credits, 'a Credits section');
	assert.ok(credits[1].includes(ORIGINAL) && credits[1].includes(MAINTAINER));
});
