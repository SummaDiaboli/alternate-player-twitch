// @ts-nocheck: checked after the module split.
// Small helpers shared by the player modules: numbers, volume and cancellable waits.
import { assert, isNonEmptyString, isObject, maxAmplifiedVolume, maxVolume } from '../shared/helpers.js';
import { settings } from '../shared/settings.js';

export function getMaxVolume() {
	return settings.get('volumeBoostEnabled') ? maxAmplifiedVolume : maxVolume;
}

export function getVolume() {
	return Math.min(settings.get('volume2'), getMaxVolume());
}

export function round(numericValue, precision) {
	assert(typeof numericValue == 'number' && Number.isInteger(precision) && precision >= 0 && precision <= 20);
	if (precision === 0) {
		return Math.round(numericValue);
	}
	const counter = Math.pow(10, precision);
	return Math.round(numericValue * counter) / counter;
}

export function limit(numericValue, minValue, maxValue) {
	assert(Number.isFinite(numericValue) && Number.isFinite(minValue) && Number.isFinite(maxValue) && minValue <= maxValue);
	return Math.min(Math.max(numericValue, minValue), maxValue);
}

export function chain(objectValue, ...propertyList) {
	assert(propertyList.length !== 0);
	for (const propertyName of propertyList) {
		if (!isObject(objectValue)) {
			return null;
		}
		assert(isNonEmptyString(propertyName));
		objectValue = objectValue[propertyName];
	}
	return objectValue;
}

export function ResolveRelativeUrl(sRelativeUrl, sAbsoluteBaseUrl) {
	return new URL(sRelativeUrl, sAbsoluteBaseUrl).href;
}

export class cancelPromise {
	constructor() {
		this.isCancelled = false;
		this._handler = null;
	}
	cancel() {
		this.isCancelled = true;
		if (this._handler) {
			this._handler();
			this._handler = null;
		}
	}
	replaceHandler(handler) {
		assert(!this.isCancelled);
		assert(typeof handler == 'function' || handler === null);
		this._handler = handler;
	}
}

cancelPromise.reason = new Error('PROMISE_CANCELED');

export function wait(promiseCancellation, milliseconds) {
	if (promiseCancellation && promiseCancellation.isCancelled) {
		return Promise.reject(cancelPromise.reason);
	}
	if (milliseconds === -Infinity) {
		let promise = Promise.resolve();
		if (promiseCancellation) {
			promise = promise.then(() => {
				if (promiseCancellation.isCancelled) {
					throw cancelPromise.reason;
				}
			});
		}
		return promise;
	}
	assert(Number.isFinite(milliseconds));
	milliseconds = Math.round(milliseconds);
	assert(milliseconds >= 0 && milliseconds <= 2147483647);
	if (promiseCancellation) {
		return new Promise((execute, reject) => {
			const timerId = setTimeout(() => {
				promiseCancellation.replaceHandler(null);
				execute();
			}, milliseconds);
			promiseCancellation.replaceHandler(() => {
				clearTimeout(timerId);
				reject(cancelPromise.reason);
			});
		});
	}
	return new Promise(execute => {
		setTimeout(execute, milliseconds);
	});
}
