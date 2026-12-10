// Values shared by the player modules.

export const extensionVersion = chrome.runtime.getManifest().version;

export const metadataLoadMaxDuration = 15e3;

export const VARIANT_LIST_LOAD_TIMEOUT = 15e3;

export const SEGMENT_LIST_LOAD_TIMEOUT = 6e3;

export const processingAwaitingLoad = 1;

export const processingLoading = 2;

export const processingLoaded = 3;

export const processingTransformed = 4;

export const launchState = 1;

export const streamStartState = 2;

export const streamEndState = 3;

export const loadingState = 4;

export const playbackStartState = 5;

export const playbackState = 6;

export const stoppedState = 7;

export const repeatState = 8;

export const variantChangeState = 9;

export const SUBSCRIPTION_UPDATING = -1;

export const subscriptionUnavailable = 0;

export const subscriptionNotSubscribed = 1;

export const subscriptionDoNotNotify = 2;

export const subscriptionNotify = 3;

export const responseCode = 'Server returned code ';
// Thrown (as strings, like the player's other expected failures) when Twitch refuses the viewer
// access, and when a stream's segment list has ended.
export const ACCESS_DENIED = 'Access denied';
export const LIST_ENDED = 'Segment list ended';
