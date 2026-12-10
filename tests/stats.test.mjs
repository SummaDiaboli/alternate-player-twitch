// The stats window's stream format: fMP4 streams describe it from the playlist, since they skip the worker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCommon, read } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';

async function loadCodecs() {
	const { context } = await loadCommon();
	return loadModule(context, 'src/player/codecs.js');
}

test('video codec strings are described in words', async () => {
	const { describeVideoCodec } = await loadCodecs();
	assert.equal(describeVideoCodec('avc1.4D401F'), 'H.264 Main L3.1');
	assert.equal(describeVideoCodec('avc1.64002A'), 'H.264 High L4.2');
	assert.equal(describeVideoCodec('avc1.42E01E'), 'H.264 Constrained Baseline L3.0');
	assert.equal(describeVideoCodec('hvc1.2.4.L153.B0'), 'HEVC Main 10 L5.1');
	assert.equal(describeVideoCodec('hev1.1.6.L120.90'), 'HEVC Main L4.0');
	assert.equal(describeVideoCodec('av01.0.08M.08'), 'AV1 Main L4.0');
	assert.equal(describeVideoCodec('av01.0.12M.10'), 'AV1 Main L5.0 10-bit');
	assert.equal(describeVideoCodec('vp09.00.10.08'), 'VP9');
	assert.equal(describeVideoCodec('xyz1.2'), 'xyz1.2', 'an unknown codec is shown as it is');
});

test('audio codec strings are described in words', async () => {
	const { describeAudioCodec } = await loadCodecs();
	assert.equal(describeAudioCodec('mp4a.40.2'), 'AAC-LC');
	assert.equal(describeAudioCodec('mp4a.40.5'), 'HE-AAC');
	assert.equal(describeAudioCodec('mp4a.40.29'), 'HE-AAC v2');
	assert.equal(describeAudioCodec('opus'), 'Opus');
	assert.equal(describeAudioCodec('ec-3'), 'E-AC-3');
	assert.equal(describeAudioCodec('abc'), 'abc');
});

test('a codecs attribute splits into its video and audio codec', async () => {
	const { splitCodecs } = await loadCodecs();
	assert.deepEqual({ ...splitCodecs('avc1.64002A,mp4a.40.2') }, { video: 'avc1.64002A', audio: 'mp4a.40.2' });
	assert.deepEqual({ ...splitCodecs('mp4a.40.2') }, { video: '', audio: 'mp4a.40.2' });
	assert.deepEqual({ ...splitCodecs('av01.0.08M.08') }, { video: 'av01.0.08M.08', audio: '' });
});

async function createStatsWithElements() {
	const { context } = await loadCommon();
	const elements = {};
	context.document.getElementById = id => elements[id] ??= { nodeType: 1, textContent: '' };
	context.events = { addHandler() {} };
	const { createStats } = await loadModule(context, 'src/player/stats.js');
	return { stats: createStats(), elements };
}

test('an fMP4 stream shows its resolution, video and audio format in the stats', async () => {
	const { stats, elements } = await createStatsWithElements();
	stats.fmp4FormatReceived({ codecString: 'video/mp4;codecs="avc1.64002A,mp4a.40.2"', resolution: '1920x1080', frameRate: 60, hasVideo: true, hasAudio: true });
	assert.equal(elements['stats-video-resolution'].textContent, '1920x1080');
	assert.match(elements['stats-video-compression'].textContent, /^H\.264 High L4\.2 60\.00 \S+$/);
	assert.equal(elements['stats-audio-compression'].textContent, 'AAC-LC');
	assert.equal(elements['stats-frame-rate'].textContent, '');
	assert.equal(elements['stats-audio-bitrate'].textContent, '');
});

test('an fMP4 stream without video or a known frame rate shows what it has', async () => {
	const { stats, elements } = await createStatsWithElements();
	stats.fmp4FormatReceived({ codecString: 'video/mp4;codecs="mp4a.40.2"', resolution: '', frameRate: 0, hasVideo: false, hasAudio: true });
	assert.equal(elements['stats-video-resolution'].textContent, '—');
	assert.equal(elements['stats-video-compression'].textContent, '—');
	assert.equal(elements['stats-audio-compression'].textContent, 'AAC-LC');
	stats.fmp4FormatReceived({ codecString: 'video/mp4;codecs="hvc1.2.4.L153.B0"', resolution: '2560x1440', frameRate: 0, hasVideo: true, hasAudio: false });
	assert.equal(elements['stats-video-compression'].textContent, 'HEVC Main 10 L5.1');
	assert.equal(elements['stats-audio-compression'].textContent, '—');
});

test('the converter reports each new fMP4 format to the stats', () => {
	const converter = read('src/player/converter.js');
	assert.match(converter, /if \(needsInit\) \{[^}]*stats\.fmp4FormatReceived\(fmp4\);/);
});

test('variants the browser cannot play are left out, and variants without codecs are kept', async () => {
	const { removeUnplayableVariants } = await loadCodecs();
	const options = [
		{ identifier: 'chunked', codecString: 'hev1.1.6.L150.90,mp4a.40.2' },
		{ identifier: '1080p60', codecString: 'avc1.64002A,mp4a.40.2' },
		{ identifier: 'audio_only', codecString: 'mp4a.40.2' },
		{ identifier: 'old', codecString: '' }
	];
	const asked = [];
	const playable = removeUnplayableVariants(options, type => {
		asked.push(type);
		return !type.includes('hev1');
	});
	assert.deepEqual(playable.map(option => option.identifier), [ '1080p60', 'audio_only', 'old' ]);
	assert.equal(asked[0], 'video/mp4;codecs="hev1.1.6.L150.90,mp4a.40.2"');
});
