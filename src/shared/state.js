// @ts-check
// State shared by every part of a page: whether its work has stopped, where errors go, and the raid pause handoff.
import { readStorageItem, writeStorageItem } from './storage.js';

/** Set once the page stops working after an error or on close; later callbacks then do nothing. */
export let globalIsWorkFinished = false;

export function setWorkFinished() {
	globalIsWorkFinished = true;
}

// Where shared code reports errors: the player's debug module, or the content script's handler.
/** @typedef {{ exceptionCaught: (exception: unknown) => void, finishAndShowMessage: (messageCode: string) => void }} ErrorReporter */
/** @type {ErrorReporter} */
export let errorReporter = {
	exceptionCaught(exception) {
		throw exception;
	},
	finishAndShowMessage(messageCode) {
		throw new Error(messageCode);
	}
};

/** @param {ErrorReporter} reporter */
export function setErrorReporter(reporter) {
	errorReporter = reporter;
}

const raidPausePendingKey = 'tw5-raid-pause-pending';

/** @param {boolean} isPaused */
export function setRaidPausePending(isPaused) {
	writeStorageItem(globalThis.sessionStorage, raidPausePendingKey, isPaused ? '1' : null);
}

/** @returns {boolean} */
export function takeRaidPausePending() {
	const isPaused = readStorageItem(globalThis.sessionStorage, raidPausePendingKey) === '1';
	if (isPaused) {
		writeStorageItem(globalThis.sessionStorage, raidPausePendingKey, null);
	}
	return isPaused;
}
