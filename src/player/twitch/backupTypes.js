// The player type the ad-time backup playlist asks Twitch for first: the last one that worked.
import { assert } from '../../shared/helpers.js';
import { readStorageItem, writeStorageItem } from '../../shared/storage.js';

export const BACKUP_PLAYER_TYPES = [ 'autoplay', 'picture-by-picture', 'popout', 'frontpage' ];
// The last winner is remembered between page loads, in the player page's own storage.
const BACKUP_TYPE_STORAGE_KEY = 'tw5~backupPlayerType';
let _backupTypeIndex = Math.max(BACKUP_PLAYER_TYPES.indexOf(readStoredBackupType()), 0);
function readStoredBackupType() {
	return readStorageItem(globalThis.localStorage, BACKUP_TYPE_STORAGE_KEY);
}
export function getBackupPlayerType() {
	return BACKUP_PLAYER_TYPES[_backupTypeIndex];
}
// The type tried first for new backup sessions: the last one that won.
export function setBackupPlayerType(playerType) {
	const index = BACKUP_PLAYER_TYPES.indexOf(playerType);
	assert(index !== -1);
	_backupTypeIndex = index;
	writeStorageItem(globalThis.localStorage, BACKUP_TYPE_STORAGE_KEY, playerType);
}
// All backup types in the order to try them: the last winner first.
export function getBackupPlayerTypes() {
	const preferredType = getBackupPlayerType();
	return [ preferredType, ...BACKUP_PLAYER_TYPES.filter(playerType => playerType !== preferredType) ];
}
