// Readable names for codecs, from the CODECS attribute of a playlist (RFC 6381 strings) or from the worker's
// analysis of TS video.
import { log } from '../shared/log.js';

const videoCodecPattern = /^(?:avc[13]|hvc1|hev1|av01|vp09)\b/i;

/**
 * Splits a CODECS attribute into its video and its audio codec.
 * @param {string} codecs For example 'avc1.64002A,mp4a.40.2'.
 * @returns {{ video: string, audio: string }} An empty string for a missing one.
 */
export function splitCodecs(codecs) {
	const result = { video: '', audio: '' };
	for (const codec of codecs.split(',').map(part => part.trim()).filter(Boolean)) {
		result[videoCodecPattern.test(codec) ? 'video' : 'audio'] ||= codec;
	}
	return result;
}

/**
 * @param {number} profileIndication profile_idc from the SPS.
 * @param {number} constraintSetFlags The constraint_set flags byte from the SPS.
 */
export function getH264ProfileName(profileIndication, constraintSetFlags) {
	switch (profileIndication) {
	  case 66:
		return (constraintSetFlags & 64) === 0 ? 'Baseline' : 'Constrained Baseline';

	  case 77:
		return 'Main';

	  case 88:
		return 'Extended';

	  case 100:
		switch (constraintSetFlags & 12) {
		  case 8:
			return 'Progressive High';

		  case 12:
			return 'Constrained High';
		}
		return 'High';

	  case 110:
		return (constraintSetFlags & 16) === 0 ? 'High 10' : 'High 10 Intra';

	  case 122:
		return (constraintSetFlags & 16) === 0 ? 'High 4:2:2' : 'High 4:2:2 Intra';

	  case 244:
		return (constraintSetFlags & 16) === 0 ? 'High 4:4:4 Predictive' : 'High 4:4:4 Intra';

	  case 44:
		return 'CAVLC 4:4:4 Intra';
	}
	log.logError(`[Stats] Unknown H.264 profile ProfileIndication=${profileIndication} ConstraintSetFlag=${constraintSetFlags}`);
	return `P${profileIndication}C${constraintSetFlags}`;
}

const hevcProfileNames = [ '', 'Main', 'Main 10', 'Main Still Picture', 'Range Extensions' ];
const av1ProfileNames = [ 'Main', 'High', 'Professional' ];

/**
 * @param {string} codec One video codec, for example 'avc1.64002A'.
 * @returns {string} For example 'H.264 High L4.2'; an unknown codec as it is.
 */
export function describeVideoCodec(codec) {
	let match;
	// avc1.PPCCLL: profile, constraint flags and level, in hex.
	if ((match = /^avc[13]\.([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(codec))) {
		const [ profile, constraints, level ] = match.slice(1).map(hex => Number.parseInt(hex, 16));
		return `H.264 ${getH264ProfileName(profile, constraints)} L${(level / 10).toFixed(1)}`;
	}
	// hvc1.[space]profile.compatibility.[L|H]level.constraints, the level times 30.
	if ((match = /^(?:hvc1|hev1)\.[A-C]?(\d+)\.[0-9a-f]+\.[LH](\d+)/i.exec(codec))) {
		const profile = hevcProfileNames[Number(match[1])] || `P${match[1]}`;
		return `HEVC ${profile} L${(Number(match[2]) / 30).toFixed(1)}`;
	}
	// av01.profile.levelTier.bitDepth, where level index 4n+m is level (2+n).m.
	if ((match = /^av01\.(\d)\.(\d{2})[MH]\.(\d{2})/i.exec(codec))) {
		const levelIndex = Number(match[2]);
		const bitDepth = Number(match[3]);
		return `AV1 ${av1ProfileNames[Number(match[1])] || `P${match[1]}`} L${2 + (levelIndex >> 2)}.${levelIndex & 3}${bitDepth === 8 ? '' : ` ${bitDepth}-bit`}`;
	}
	if (/^vp09\b/i.test(codec)) {
		return 'VP9';
	}
	return codec;
}

const aacNames = new Map([ [ 1, 'AAC-Main' ], [ 2, 'AAC-LC' ], [ 3, 'AAC-SSR' ], [ 4, 'AAC-LTP' ], [ 5, 'HE-AAC' ], [ 29, 'HE-AAC v2' ] ]);
const audioNames = new Map([ [ 'opus', 'Opus' ], [ 'flac', 'FLAC' ], [ 'ac-3', 'AC-3' ], [ 'ec-3', 'E-AC-3' ] ]);

/**
 * @param {string} codec One audio codec, for example 'mp4a.40.2'.
 * @returns {string} For example 'AAC-LC'; an unknown codec as it is.
 */
export function describeAudioCodec(codec) {
	const match = /^mp4a\.40\.(\d+)$/i.exec(codec);
	if (match) {
		return aacNames.get(Number(match[1])) || codec;
	}
	return audioNames.get(codec.toLowerCase()) || codec;
}

/**
 * The variants the browser can play. Twitch also offers HEVC and AV1 variants, and Chrome plays HEVC only
 * with a hardware decoder (none when hardware acceleration is off). A variant without codecs is kept.
 * @template {{ codecString: string }} T
 * @param {T[]} options
 * @param {(type: string) => boolean} canPlayType Such as MediaSource.isTypeSupported.
 * @returns {T[]}
 */
export function removeUnplayableVariants(options, canPlayType) {
	return options.filter(({ codecString }) => !codecString || canPlayType(`video/mp4;codecs="${codecString}"`));
}
