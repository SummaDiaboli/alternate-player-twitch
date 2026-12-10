// The channel details shown on the player's panel, read from Twitch's answer.
import { assert, isNonEmptyString } from '../../shared/helpers.js';
import { subscriptionDoNotNotify, subscriptionNotSubscribed, subscriptionNotify, subscriptionUnavailable } from '../constants.js';
import { chain } from '../utils.js';

function getTeamUrl(commandName) {
	assert(isNonEmptyString(commandName));
	return `https://www.twitch.tv/team/${encodeURIComponent(commandName)}`;
}

/**
 * The panel's channel details, and whether the viewer follows the channel, from Twitch's answer about the channel.
 * @param {any} user The `user` of the channel metadata query.
 * @param {string} channelCode The channel's login, the name to show when Twitch has no display name.
 */
export function readChannelMetadata(user, channelCode) {
	const languageCode = chain(user.broadcastSettings, 'language');
	const commandsMap = [];
	if (user.primaryTeam) {
		commandsMap.push({
			address: getTeamUrl(user.primaryTeam.name),
			name: user.primaryTeam.displayName || user.primaryTeam.name
		});
	}
	const subscriptionCount = !chain(user.self, 'canFollow') ? subscriptionUnavailable : !user.self.follower ? subscriptionNotSubscribed : user.self.follower.disableNotifications ? subscriptionDoNotNotify : subscriptionNotify;
	return {
		channel: {
			name: user.displayName || channelCode,
			avatarUrl: user.profileImageURL || 'player.svg#svg-missingavatar',
			descriptionText: user.description,
			languageCode: languageCode && languageCode !== 'OTHER' ? languageCode : null,
			subscriberCount: chain(user.followers, 'totalCount'),
			channelCreatedAt: Date.parse(user.createdAt),
			commandsMap
		},
		subscriptionCount
	};
}
