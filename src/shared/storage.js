// Page storage (localStorage, sessionStorage) can be missing or blocked by the browser's settings.
// These never throw: a value that cannot be read is null, and a failed write returns false.

/**
 * @param {Storage | undefined} storage
 * @param {string} key
 * @returns {string | null}
 */
export function readStorageItem(storage, key) {
	try {
		return storage ? storage.getItem(key) : null;
	} catch (_) {
		return null;
	}
}

/**
 * @param {Storage | undefined} storage
 * @param {string} key
 * @param {string | null} value Null removes the item.
 * @returns {boolean} Whether it was saved.
 */
export function writeStorageItem(storage, key, value) {
	try {
		if (!storage) {
			return false;
		}
		if (value === null) {
			storage.removeItem(key);
		} else {
			storage.setItem(key, value);
		}
		return true;
	} catch (_) {
		return false;
	}
}
