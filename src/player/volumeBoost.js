import { maxVolume } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { settings } from '../shared/settings.js';
import { splitAudio } from './split.js';
import { getVolume } from './utils.js';

export function createVolumeBoost() {
	let _mediaElement = null;
	let _audioContext = null;
	let _boostObject = null;
	function resume() {
		if (_audioContext && _audioContext.state === 'suspended') {
			_audioContext.resume().catch(reasonValue => log.logError(`[VolumeBoost] Failed to resume audio: ${reasonValue}`));
		}
	}
	function create() {
		if (_audioContext) {
			return true;
		}
		try {
			const context = new AudioContext();
			const source = context.createMediaElementSource(_mediaElement);
			const amplifier = context.createGain();
			source.connect(amplifier);
			amplifier.connect(context.destination);
			_audioContext = context;
			_boostObject = amplifier;
			selectDevice(_mediaElement.sinkId);
			log.logInfo('[VolumeBoost] Audio boost enabled');
			return true;
		} catch (exception) {
			log.logError(`[VolumeBoost] Failed to enable boost: ${exception}`);
			return false;
		}
	}
	function apply(mediaElement) {
		_mediaElement = mediaElement;
		const volume = getVolume();
		const isMuted = splitAudio.isChild ? splitAudio.isMuted : settings.get('isMuted');
		const shouldAmplify = settings.get('volumeBoostEnabled') && volume > maxVolume;
		if (shouldAmplify) {
			create();
		}
		if (_boostObject) {
			// After connecting to Web Audio, gain is controlled by the amplifier.
			mediaElement.volume = 1;
			mediaElement.muted = false;
			_boostObject.gain.value = isMuted ? 0 : volume / maxVolume;
			resume();
			return;
		}
		mediaElement.volume = volume / maxVolume;
		mediaElement.muted = isMuted;
	}
	function selectDevice(idString) {
		if (!_audioContext || typeof idString !== 'string' || typeof _audioContext.setSinkId !== 'function') {
			return;
		}
		_audioContext.setSinkId(idString).catch(reasonValue => log.logError(`[VolumeBoost] Failed to select device: ${reasonValue}`));
	}
	function startInternal() {
		for (const eventName of [ 'pointerdown', 'keydown' ]) {
			document.addEventListener(eventName, resume, {
				capture: true,
				passive: true
			});
		}
	}
	return {
		apply,
		resume,
		selectDevice,
		startInternal
	};
}
