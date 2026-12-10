// Types shared across scripts. Nothing loads this file at run time: JSDoc imports its typedefs.

/**
 * A message between the content script, the player page and the background service worker.
 * @typedef {object} RuntimeMessage
 * @property {'Raid' | 'ChatChannel' | 'ThisChannelIsAlreadyOpen' | 'InsertThirdPartyExtensions'} type
 * @property {string} [channelCode] The channel to go to, for Raid and ChatChannel.
 * @property {string} [channelName] The channel being opened, for ThisChannelIsAlreadyOpen.
 * @property {string} [thirdPartyExtensions] The reply to InsertThirdPartyExtensions.
 */

export {};
