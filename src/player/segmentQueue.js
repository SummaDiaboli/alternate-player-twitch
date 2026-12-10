// Segments waiting to be loaded, converted and played, and the fMP4 initialization segments they need.
import { assert, bufferOverflow, isObject, wrapErrors } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { converterModule, debug, loader, trashModule } from './app.js';
import { processingAwaitingLoad, processingLoaded, processingLoading, processingTransformed } from './constants.js';
import { cancelPromise } from './utils.js';

export class segmentItem {
	constructor(processingCount, dataValue, duration, isGap, number) {
		assert(typeof processingCount == 'number' && processingCount >= processingAwaitingLoad && processingCount <= processingTransformed);
		assert(typeof dataValue == 'number' && processingCount >= processingLoaded || typeof dataValue == 'string' && processingCount === processingAwaitingLoad || isObject(dataValue) && processingCount > processingAwaitingLoad);
		switch (arguments.length) {
		  case 2:
			duration = 0;
			isGap = true;

		  case 4:
			assert(Number.isFinite(duration) && duration >= 0);
			assert(typeof isGap == 'boolean');
			number = ++segmentItem._number;

		  case 5:
			assert(Number.isFinite(number));
			break;

		  default:
			assert(false);
		}
		if (typeof dataValue == 'number') {
			log.logOk(`[Queue] Segment added ${number} State=${dataValue} Processing=${processingCount}`);
		}
		this.processingCount = processingCount;
		this.dataValue = dataValue;
		this.duration = duration;
		this.isGap = isGap;
		this.number = number;
		// fMP4 segments only: { initAddress, codecString, hasVideo, hasAudio, needsInit }.
		this.fmp4 = null;
	}
	toString() {
		if (typeof this.dataValue == 'number') {
			return `${this.number}-${this.processingCount}-${this.dataValue}`;
		}
		if (this.isGap) {
			return `${this.number}-${this.processingCount}-G`;
		}
		return `${this.number}-${this.processingCount}`;
	}
}

segmentItem._number = 0;

/**
 * The playback queue: segments in playlist order, converted ones first.
 * @typedef {segmentItem[] & {
 * 	countConvertedSegments(): { quantity: number, duration: number },
 * 	add(segment: segmentItem): segmentItem,
 * 	remove(elementValue: segmentItem | number, quantity?: number): void,
 * 	clear(): void,
 * 	showState(): void,
 * }} SegmentQueue
 */

export const globalQueue = /** @type {SegmentQueue} */ ([]);

// Initialization segments by address. The main and backup (ad-time) playlists have different
// init segments, so more than one can be in use around an ad break.
const globalFmp4InitBuffers = new Map();
const globalFmp4InitLoads = new Map();
const FMP4_INIT_CACHE_SIZE = 4;

export function getFmp4Init(address) {
	return globalFmp4InitBuffers.get(address) || null;
}

// A new buffer gets a fresh copy (isFreshCopyNeeded): a saved one can be out of date after an ad
// break, and the browser then rejects the video that follows it.
export function loadFmp4Init(address, isFreshCopyNeeded = false) {
	if (!address || globalFmp4InitLoads.has(address)) {
		return;
	}
	if (globalFmp4InitBuffers.has(address)) {
		if (!isFreshCopyNeeded) {
			return;
		}
		globalFmp4InitBuffers.delete(address);
	}
	const cancellation = new cancelPromise();
	globalFmp4InitLoads.set(address, cancellation);
	loader.load(cancellation, 'GET', address, 15e3, null, null, 'initialization segment', false, 0).then(wrapErrors(initBuffer => {
		if (globalFmp4InitLoads.get(address) !== cancellation) {
			return;
		}
		globalFmp4InitLoads.delete(address);
		globalFmp4InitBuffers.set(address, initBuffer);
		while (globalFmp4InitBuffers.size > FMP4_INIT_CACHE_SIZE) {
			globalFmp4InitBuffers.delete(globalFmp4InitBuffers.keys().next().value);
		}
		log.logOk(`[fMP4] Loaded initialization segment ${initBuffer.byteLength} bytes …${address.slice(-60)}`);
		converterModule.convertNextSegment();
	})).catch(wrapErrors(reasonValue => {
		if (globalFmp4InitLoads.get(address) === cancellation) {
			globalFmp4InitLoads.delete(address);
		}
		if (reasonValue !== cancelPromise.reason) {
			throw reasonValue;
		}
	}));
}

export function clearFmp4Inits() {
	for (const cancellation of globalFmp4InitLoads.values()) {
		cancellation.cancel();
	}
	globalFmp4InitLoads.clear();
	globalFmp4InitBuffers.clear();
}

globalQueue.countConvertedSegments = function() {
	let quantity = 0, duration = 0;
	for (;quantity < this.length && this[quantity].processingCount === processingTransformed; ++quantity) {
		if (typeof this[quantity].dataValue != 'number') {
			duration += this[quantity].duration;
		}
	}
	return {
		quantity,
		duration
	};
};

globalQueue.add = function(segment) {
	assert(segment instanceof segmentItem);
	for (const objectRef of this) {
		assert(objectRef.number !== segment.number);
	}
	if (segment.processingCount !== processingTransformed) {
		this.push(segment);
	} else {
		const {quantity, duration} = this.countConvertedSegments();
		if (duration > bufferOverflow * 1.5) {
			debug.finishAndShowMessage('J0208');
		}
		this.splice(quantity, 0, segment);
	}
	return segment;
};

globalQueue.remove = function(elementValue, quantity = 1) {
	if (quantity === 0) {
		return;
	}
	assert(Number.isInteger(quantity) && quantity > 0);
	let index;
	if (typeof elementValue == 'number') {
		assert(Number.isInteger(elementValue) && elementValue >= 0);
		index = elementValue;
	} else if ((index = this.indexOf(elementValue)) === -1) {
		assert(elementValue instanceof segmentItem);
		return;
	}
	while (--quantity >= 0) {
		assert(index < this.length);
		switch (this[index].processingCount) {
		  case processingLoading:
			if (isObject(this[index].dataValue)) {
				log.logInfo(`[Queue] Cancelling load of ${this[index]}`);
				this[index].dataValue.cancel();
			}
			break;

		  case processingLoaded:
			trashModule.discard(this[index].dataValue);
			break;

		  case processingTransformed:
			if (isObject(this[index].dataValue)) {
				trashModule.discard(this[index].dataValue.isInitSegment);
				trashModule.discard(this[index].dataValue.mediaSegmentData);
			}
		}
		log.logInfo(`[Queue] Removing ${this[index]}`);
		this.splice(index, 1);
	}
};

globalQueue.clear = function() {
	this.remove(0, this.length);
};

globalQueue.showState = function() {
	log.logInfo(`[Queue] ${this.join(' ')}`);
};
