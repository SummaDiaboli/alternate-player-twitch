// The viewer's drops progress, read from Twitch's answer. Only shown: claiming stays on Twitch.
import { isObject } from '../../shared/helpers.js';
import { chain } from '../utils.js';

export const DROPS_PROGRESS_QUERY = `query {
	currentUser {
		inventory {
			dropCampaignsInProgress {
				id
				name
				endAt
				game {
					displayName
				}
				timeBasedDrops {
					id
					name
					requiredMinutesWatched
					benefitEdges {
						benefit {
							name
							imageAssetURL
						}
					}
					self {
						currentMinutesWatched
						isClaimed
					}
				}
			}
		}
	}
}`;

/**
 * @typedef {object} DropProgress
 * @property {string} name
 * @property {string} imageUrl
 * @property {number} minutesWatched
 * @property {number} minutesRequired
 * @property {boolean} isClaimed
 * @property {boolean} isReady Watched long enough, not claimed yet.
 */
/**
 * @typedef {object} DropCampaign
 * @property {string} name
 * @property {string} gameName
 * @property {number} endsAt In ms.
 * @property {DropProgress[]} drops Not claimed yet, the closest to done first.
 */

/** @param {DropProgress} drop How much of it is watched, from 0 to 1. */
function getDone(drop) {
	return drop.minutesRequired > 0 ? Math.min(drop.minutesWatched / drop.minutesRequired, 1) : 1;
}

/**
 * Campaigns still running with a drop left to claim, the soonest ending first.
 * @param {any} currentUser The `currentUser` of Twitch's answer.
 * @param {number} nowMs
 * @returns {DropCampaign[]}
 */
export function readDropsProgress(currentUser, nowMs) {
	const campaigns = chain(currentUser, 'inventory', 'dropCampaignsInProgress');
	if (!Array.isArray(campaigns)) {
		throw 'No drops in server response';
	}
	const result = [];
	for (const campaign of campaigns) {
		const endsAt = Date.parse(chain(campaign, 'endAt') || '');
		if (!isObject(campaign) || !(endsAt > nowMs) || !Array.isArray(campaign.timeBasedDrops)) {
			continue;
		}
		const drops = campaign.timeBasedDrops.filter(isObject).map(drop => {
			const minutesWatched = Number(chain(drop, 'self', 'currentMinutesWatched')) || 0;
			const minutesRequired = Number(drop.requiredMinutesWatched) || 0;
			const isClaimed = chain(drop, 'self', 'isClaimed') === true;
			return {
				name: String(drop.name || '').trim(),
				imageUrl: chain(drop, 'benefitEdges', '0', 'benefit', 'imageAssetURL') || '',
				minutesWatched,
				minutesRequired,
				isClaimed,
				isReady: !isClaimed && minutesWatched >= minutesRequired
			};
		}).filter(drop => !drop.isClaimed).sort((first, second) => getDone(second) - getDone(first) || first.minutesRequired - first.minutesWatched - (second.minutesRequired - second.minutesWatched));
		if (drops.length === 0) {
			continue;
		}
		result.push({
			name: campaign.name || '',
			gameName: chain(campaign, 'game', 'displayName') || '',
			endsAt,
			drops
		});
	}
	return result.sort((first, second) => first.endsAt - second.endsAt);
}
