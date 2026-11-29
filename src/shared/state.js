// @ts-check
'use strict';

const stateRoot = /** @type {any} */ (globalThis);
stateRoot.TW5 = stateRoot.TW5 || {};

let globalIsWorkFinished = false;

const raidPausePendingKey = 'tw5-raid-pause-pending';

function setRaidPausePending(isPaused) {
	const storage = stateRoot.sessionStorage;
	if (!storage) {
		return;
	}
	try {
		if (isPaused) {
			storage.setItem(raidPausePendingKey, '1');
		} else {
			storage.removeItem(raidPausePendingKey);
		}
	} catch (_) {}
}

function takeRaidPausePending() {
	const storage = stateRoot.sessionStorage;
	if (!storage) {
		return false;
	}
	try {
		const isPaused = storage.getItem(raidPausePendingKey) === '1';
		if (isPaused) {
			storage.removeItem(raidPausePendingKey);
		}
		return isPaused;
	} catch (_) {}
	return false;
}

stateRoot.TW5.state = { setRaidPausePending, takeRaidPausePending };
