// The conversion worker and the adapter that translates its messages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKGROUND_ENTRY_JS, LEGACY_WORKER_LOG_PROTOCOL, WORKER_DATA_FIELDS, WORKER_LOG_PROTOCOL, WORKER_SEGMENT_FIELDS } from './contracts.mjs';
import { loadCommon, read } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';
import { player, workerAdapter, playerCode } from './kit/sources.mjs';

test('log severity names resolve to exported log methods', () => {
	const logSource = read('src/shared/log.js');
	const exported = new Set([...logSource.matchAll(/^\t\t(log[A-Za-z]+),$/gm)].map(match => match[1]));
	assert.deepEqual([...exported].sort(), Object.values(WORKER_LOG_PROTOCOL).sort());
	assert.doesNotMatch(playerCode, /showState\(\s*'(?:Вот|Окак|Ой)'/);
	for (const match of playerCode.matchAll(/showState\(\s*'(log[A-Za-z]+)'/g)) {
		assert.ok(exported.has(match[1]), `unknown log severity ${match[1]}`);
	}
});

test('vendored scripts and workers resolve from their grouped folders', () => {
	const workerSource = read('worker/worker.js');
	assert.match(read(BACKGROUND_ENTRY_JS), /files: \[chatExtension === 'bttv' \? 'vendor\/betterttv\.js' : 'vendor\/avalon\.js'\]/);
	assert.match(playerCode, /new Worker\('\/worker\/worker\.js'\)/);
	assert.match(workerSource, /fetch\('wasm\.wasm'\)/);
});

test('worker log severities map legacy wire values to English log methods', () => {
	const worker = read('worker/worker.js');
	const pairs = [
		[ LEGACY_WORKER_LOG_PROTOCOL.info, WORKER_LOG_PROTOCOL.info ],
		[ LEGACY_WORKER_LOG_PROTOCOL.ok, WORKER_LOG_PROTOCOL.ok ],
		[ LEGACY_WORKER_LOG_PROTOCOL.error, WORKER_LOG_PROTOCOL.error ]
	];
	for (const [legacy, english] of pairs) {
		assert.match(worker, new RegExp(`Добавить\\('${legacy}',`));
		assert.match(workerAdapter, new RegExp(`\\[\\s*'${legacy}',\\s*'${english}'\\s*\\]`));
	}
	assert.match(playerCode, /getWorkerLogSeverityName\(importance\[yMarker\]\)/);
});

test('worker segment fields are translated at the player boundary', () => {
	const worker = read('worker/worker.js');
	for (const [playerName, workerName] of Object.entries(WORKER_SEGMENT_FIELDS)) {
		assert.ok(worker.includes(workerName), `worker/worker.js does not use ${workerName}`);
		assert.match(workerAdapter, new RegExp(`\\[\\s*'${playerName}',\\s*'${workerName}'\\s*\\]`));
	}
	for (const [workerName, playerName] of Object.entries(WORKER_DATA_FIELDS)) {
		assert.ok(worker.includes(workerName), `worker/worker.js does not emit ${workerName}`);
		assert.match(workerAdapter, new RegExp(`\\[\\s*'${workerName}',\\s*'${playerName}'\\s*\\]`));
	}
	assert.match(playerCode, /_worker\.postMessage\(toWorkerSegment\(segment\)/);
	assert.doesNotMatch(playerCode, /_worker\.postMessage\(segment\b/);
	assert.match(playerCode, /fromWorkerSegment\(dataModule\[1\]\)/);
	assert.match(playerCode, /fromWorkerData\(workerSegment\.dataValue\)/);
	assert.doesNotMatch(playerCode, /hasOwnProperty\('мбМедиасегмент'\)/);
	assert.match(read('src/player/converter.js'), /^import \{ [^}]*toWorkerSegment[^}]* \} from '\.\/workerAdapter\.js';$/m);
	assert.doesNotMatch(player, /const workerSegmentFields/);
});

test('worker adapter translates segment and result fields at runtime', async () => {
	const { context } = await loadCommon();
	const api = await loadModule(context, 'src/player/workerAdapter.js');
	const buffer = new ArrayBuffer(8);
	const outbound = api.toWorkerSegment({ dataValue: buffer, isGap: true, number: 7, duration: 2 });
	assert.equal(outbound.пДанные, buffer);
	assert.equal(outbound.лРазрыв, true);
	assert.equal(outbound.чНомер, 7);
	assert.equal(outbound.чДлительность, 2);
	const mediaSegmentData = new Uint8Array(4);
	const initSegment = new Uint8Array(2);
	const inbound = {
		пДанные: {
			чПреобразованЗа: 12,
			лЗабраковано: false,
			лПотериВидео: true,
			мбМедиасегмент: mediaSegmentData,
			мбСегментИнициализации: initSegment,
			сКодеки: 'video/mp4;codecs="avc1.4D401F"',
			чЧастотаКадров: 30,
			nProfileIndication: 100
		},
		лРазрыв: false,
		чНомер: 7,
		чДлительность: 2
	};
	const workerSegment = api.fromWorkerSegment(inbound);
	assert.equal(workerSegment.dataValue, inbound.пДанные);
	assert.equal(workerSegment.isGap, false);
	assert.equal(workerSegment.number, 7);
	assert.equal(workerSegment.duration, 2);
	const data = api.fromWorkerData(workerSegment.dataValue);
	assert.equal(data.conversionTime, 12);
	assert.equal(data.isRejected, false);
	assert.equal(data.hasVideoLoss, true);
	assert.equal(data.mediaSegmentData, mediaSegmentData);
	assert.equal(data.isInitSegment, initSegment);
	assert.equal(data.codecString, inbound.пДанные.сКодеки);
	assert.equal(data.frameRate, 30);
	assert.equal(data.nProfileIndication, 100);
	assert.equal(api.fromWorkerData(9), 9);
});
