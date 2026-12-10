// Reads Twitch's cookies.
import { assert, isNonEmptyString, isObject } from '../../shared/helpers.js';
import { log } from '../../shared/log.js';

// Twitch's login cookie: the viewer, or nobody.
export function parseAuthCookie(cookieString) {
	if (cookieString) {
		try {
			const objectRef = JSON.parse(decodeURIComponent(cookieString));
			assert(isObject(objectRef) && isNonEmptyString(objectRef.id) && isNonEmptyString(objectRef.login) && isNonEmptyString(objectRef.authToken));
			return objectRef;
		} catch (_) {}
		log.logError(`[Twitch] Failed to parse auth cookie: ${cookieString}`);
	}
	return {
		id: '',
		login: '',
		authToken: '',
		displayName: ''
	};
}
// The GQL integrity token that gqltoken.js saves from Twitch's page, with when it expires.
export function parseGqlTokenCookie(cookieString) {
	if (cookieString) {
		try {
			const objectRef = JSON.parse(decodeURIComponent(cookieString));
			assert(isNonEmptyString(objectRef.token) && Number.isSafeInteger(objectRef.expiresAfterMs));
			return [ objectRef.token, objectRef.expiresAfterMs ];
		} catch (_) {
			log.logError(`[Twitch] Failed to parse GQL token cookie: ${cookieString}`);
		}
	}
	return [ '', 0 ];
}
