// The viewer's followed channels that are live, read from Twitch's answer.
import { isObject } from '../../shared/helpers.js';
import { chain } from '../utils.js';

// Twitch's own saved request for its "Following" page. Typed queries for this list now fail with
// "service error", so the saved one is sent by its ID. If Twitch replaces it, the list fails to load.
export const FOLLOWED_LIVE_REQUEST = JSON.stringify({
	operationName: 'FollowingLive_CurrentUser',
	variables: { imageWidth: 70, limit: 50, includeCostreaming: true },
	extensions: { persistedQuery: { version: 1, sha256Hash: 'bbfa83064e90280dce3eaa9de3a18eb6647505546336313241afdf569b6b34b6' } }
});

/**
 * @typedef {object} FollowedChannel
 * @property {string} login
 * @property {string} name
 * @property {string} avatarUrl
 * @property {string} title
 * @property {string} gameName Empty when the stream has no category.
 * @property {number} viewerCount
 * @property {boolean} isCurrent Whether the player shows this channel now.
 */

/**
 * Live channels, most watched first.
 * @param {any} currentUser The `currentUser` of Twitch's answer.
 * @param {string} channelCode The channel the player shows.
 * @returns {{ channels: FollowedChannel[], hasMore: boolean }}
 */
export function readFollowedLive(currentUser, channelCode) {
	const list = chain(currentUser, 'followedLiveUsers');
	if (!isObject(list) || !Array.isArray(list.edges)) {
		throw 'No followed channels in server response';
	}
	const channels = [];
	for (const edge of list.edges) {
		const user = chain(edge, 'node');
		if (!isObject(user) || !isObject(user.stream) || typeof user.login !== 'string') {
			continue;
		}
		channels.push({
			login: user.login,
			name: user.displayName || user.login,
			avatarUrl: user.profileImageURL || 'player.svg#svg-missingavatar',
			title: user.stream.title || '',
			gameName: chain(user.stream, 'game', 'displayName') || '',
			viewerCount: Number(user.stream.viewersCount) || 0,
			isCurrent: user.login === channelCode
		});
	}
	channels.sort((first, second) => second.viewerCount - first.viewerCount);
	return { channels, hasMore: chain(list, 'pageInfo', 'hasNextPage') === true };
}
