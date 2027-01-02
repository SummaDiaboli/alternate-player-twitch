// The player type the ad-time backup playlist asks Twitch for first: the last one that worked, as
// long as it serves the full quality ladder.
import { assert } from '../../shared/helpers.js';
import { readStorageItem, writeStorageItem } from '../../shared/storage.js';

export const BACKUP_PLAYER_TYPES = [ 'popout', 'frontpage', 'autoplay', 'picture-by-picture' ];
// autoplay and picture-by-picture serve at most 360p, so they are only tried after these.
const FULL_QUALITY_TYPES = new Set([ 'popout', 'frontpage' ]);
// The last winner is remembered between page loads, in the player page's own storage.
const BACKUP_TYPE_STORAGE_KEY = 'tw5~backupPlayerType';
let _backupTypeIndex = Math.max(BACKUP_PLAYER_TYPES.indexOf(readStoredBackupType()), 0);
function readStoredBackupType() {
	return readStorageItem(globalThis.localStorage, BACKUP_TYPE_STORAGE_KEY);
}
export function getBackupPlayerType() {
	return getBackupPlayerTypes()[0];
}
// The type tried first for new backup sessions: the last one that won.
export function setBackupPlayerType(playerType) {
	const index = BACKUP_PLAYER_TYPES.indexOf(playerType);
	assert(index !== -1);
	_backupTypeIndex = index;
	writeStorageItem(globalThis.localStorage, BACKUP_TYPE_STORAGE_KEY, playerType);
}
// All backup types in the order to try them: the full-quality types first, then the 360p ones. In
// each group the last winner goes first.
export function getBackupPlayerTypes() {
	const preferredType = BACKUP_PLAYER_TYPES[_backupTypeIndex];
	const inGroup = isFullQuality => {
		const types = BACKUP_PLAYER_TYPES.filter(playerType => FULL_QUALITY_TYPES.has(playerType) === isFullQuality);
		return types.includes(preferredType) ? [ preferredType, ...types.filter(playerType => playerType !== preferredType) ] : types;
	};
	return [ ...inGroup(true), ...inGroup(false) ];
}
