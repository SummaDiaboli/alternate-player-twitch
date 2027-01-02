import { assert, createGqlRequestBody, getChatUrl, getPlayerUrl, isNonEmptyString, mergeGqlRequests, twitchClientId, urlNoRedirect, wrapErrors } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { getMessageText } from '../shared/messages.js';
import { settings } from '../shared/settings.js';
import { setRaidPausePending } from '../shared/state.js';
import { controls, debug, events, globalExactTimeMs, loader, notification, playback, split } from './app.js';
import { getAllCookies, getCurrentTabId, removeCookie } from './browser.js';
import { ACCESS_DENIED, metadataLoadMaxDuration, repeatState, stoppedState, subscriptionDoNotNotify, subscriptionNotSubscribed, subscriptionNotify, subscriptionUnavailable } from './constants.js';
import { openAddressInNewTab } from './dom.js';
import { cancelPromise, chain, wait } from './utils.js';
import { readChatTheme, watchChatTheme } from '../shared/chatThemeStore.js';
import { getBackupPlayerType, getBackupPlayerTypes, setBackupPlayerType } from './twitch/backupTypes.js';
import { readChannelMetadata } from './twitch/channelMetadata.js';
import { DROPS_PROGRESS_QUERY, readDropsProgress } from './twitch/drops.js';
import { FOLLOWED_LIVE_REQUEST, readFollowedLive } from './twitch/following.js';
import { parseAuthCookie, parseGqlTokenCookie } from './twitch/cookies.js';

/** @typedef {import('../shared/types.js').RuntimeMessage} RuntimeMessage */

export function createTwitch() {
	const streamMetadataUpdateInterval = 6e4;
	const WATCH_TRACKING_INTERVAL = 6e4;
	let _viewTrackingUrl = 'https://spade.twitch.tv/track';
	let _channelCode = '';
	let _channelId = '';
	let _streamId = '';
	let _recordUrl = '';
	let _deviceId = '';
	let _viewerId = '';
	let _viewerCode = '';
	let _viewerToken = '';
	let _viewerName = '';
	let _gqlToken = '';
	let _gqlTokenExpiresAt = 0;
	let _sPlaySessionID = '';
	let _metadataUpdateCancel = null;
	let _watchTrackingTimerId = 0;
	let _isRaidHandled = false;
	let _isSiteDarkTheme = false;
	function isPlaybackPaused() {
		const state = controls.getState();
		const mediaElement = /** @type {HTMLMediaElement} */ (document.getElementById('eye'));
		return state === stoppedState || state === repeatState && !!mediaElement && mediaElement.paused;
	}
	function goToRaidChannel(channelCode) {
		// Until the stream starts there is nothing to switch from, and the settings may not be loaded:
		// in a split view, the chat tells every stream of the tab its channel, even one still opening.
		if (_channelCode === '' || _isRaidHandled || !isNonEmptyString(channelCode) || !settings.get('followRaids') || channelCode === _channelCode) {
			return;
		}
		if (split && split.isChild()) {
			return;
		}
		if (split && split.isParent()) {
			split.handleRaid(channelCode);
			return;
		}
		_isRaidHandled = true;
		setRaidPausePending(isPlaybackPaused());
		log.logOk(`[Twitch] Raid on channel ${channelCode}, switching player`);
		location.replace(getPlayerUrl(channelCode));
	}
	document.addEventListener('tw5-raid', wrapErrors(event => {
		goToRaidChannel(chain(event.detail, 'channel'));
	}));
	function clearStreamData() {
		_streamId = _recordUrl = '';
	}
	function getChannelUrl(shouldNotRedirect) {
		return shouldNotRedirect ? `https://www.twitch.tv/${encodeURIComponent(_channelCode)}?${urlNoRedirect}` : `https://www.twitch.tv/${encodeURIComponent(_channelCode)}`;
	}
	function getChatPanelUrl() {
		return getChatUrl(_channelCode, settings.get('isFullChat'), _isSiteDarkTheme, settings.get('shouldDimChat'));
	}
	function getRecordingUrl(recordId) {
		assert(isNonEmptyString(recordId));
		return `https://www.twitch.tv/videos/${encodeURIComponent(recordId)}`;
	}
	function getCategoryUrl(categoryName) {
		assert(isNonEmptyString(categoryName));
		return `https://www.twitch.tv/directory/category/${encodeURIComponent(categoryName)}`;
	}
	function checkUrlAvailability(address) {
		// The update check reads this repo's manifest (news.js).
		if (address.startsWith('https://raw.githubusercontent.com/SummaDiaboli/alternate-player-twitch/main/')) {
			return;
		}
		if (!/^https?:\/\/(?:[^/]+\.)?(?:twitch\.tv|twitchcdn\.net|ttvnw\.net|jtvnw\.net|live-video\.net|akamaized\.net|cloudfront\.net)\//.test(address)) {
			throw new Error(`Unknown URL: ${address}`);
		}
	}
	function createUniqueId(lengthCount) {
		assert(Number.isInteger(lengthCount) && lengthCount > 0);
		const allowedChars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
		let resultText = '';
		while (resultText.length !== lengthCount) {
			resultText += allowedChars[Math.floor(Math.random() * allowedChars.length)];
		}
		return resultText;
	}
	getGqlToken._promise = null;
	getGqlToken.onGqlTokenChanged = null;
	getGqlToken._generation = 0;
	let gqlTokenFrame = null;
	function getGqlToken() {
		const WAIT_FOR_TOKEN = 3e4;
		if (getGqlToken._promise === null) {
			const generation = ++getGqlToken._generation;
			getGqlToken._promise = new Promise((resolve, reject) => {
				log.logOk('[Twitch] Inserting frame to request GQL token');
				const frame = document.createElement('iframe');
				frame.src = 'https://www.twitch.tv/popout/?tw5gqltoken=1';
				frame.id = 'gql-token';
				frame.name = `tw5~${JSON.stringify({ authToken: _viewerToken, deviceId: _deviceId })}`;
				frame.hidden = true;
				assert(!document.getElementById(frame.id));
				document.body.appendChild(frame);
				gqlTokenFrame = frame;
				const timerId = setTimeout(wrapErrors(() => {
					if (generation !== getGqlToken._generation) {
						return;
					}
					console.error('[Twitch] Timed out waiting for GQL token');
					log.logError('[Twitch] Timed out waiting for GQL token');
					frame.remove();
					gqlTokenFrame = null;
					getGqlToken._promise = getGqlToken.onGqlTokenChanged = null;
					reject(ACCESS_DENIED);
				}), WAIT_FOR_TOKEN);
				getGqlToken.onGqlTokenChanged = (() => {
					if (generation === getGqlToken._generation && _gqlToken !== '') {
						clearTimeout(timerId);
						frame.remove();
						gqlTokenFrame = null;
						getGqlToken._promise = getGqlToken.onGqlTokenChanged = null;
						resolve(_gqlToken);
					}
				});
			});
		}
		return getGqlToken._promise;
	}
	function reportIntegrityRejection(result) {
		log.logError('[Twitch] Server rejected GQL token');
		console.error(`[Twitch] GQL integrity error: ${JSON.stringify(result.errors)}`);
	}
	function sendGqlRequest(promiseCancellation, requestText, variables, shouldSendViewerToken, shouldSendGqlToken, shouldRetryRequest, downloadName, maxLoadDuration = metadataLoadMaxDuration, deviceId = _deviceId) {
		const retryRequestDelay = 5e3;
		assert(isNonEmptyString(deviceId));
		if (variables !== null) {
			requestText = createGqlRequestBody(requestText, variables);
		}
		const requestHeaders = {
			'Accept-Language': 'en-US',
			'Client-ID': twitchClientId,
			'Content-Type': 'text/plain; charset=UTF-8',
			'X-Device-ID': deviceId
		};
		if (shouldSendViewerToken && _viewerToken) {
			requestHeaders.Authorization = `OAuth ${_viewerToken}`;
		}
		let promise;
		if (shouldSendGqlToken) {
			if (_gqlToken !== '' && _gqlTokenExpiresAt > Date.now()) {
				log.logInfo(`[Twitch] GQL token expires in ${log.fixed((_gqlTokenExpiresAt - Date.now()) / 1e3, 0)}s`);
				requestHeaders['Client-Integrity'] = _gqlToken;
				promise = Promise.resolve();
			} else {
				promise = getGqlToken().then(token => {
					requestHeaders['Client-Integrity'] = token;
				});
			}
		} else {
			promise = Promise.resolve();
		}
		return promise.then(() => loader.load(promiseCancellation, 'POST', 'https://gql.twitch.tv/gql', maxLoadDuration, requestHeaders, requestText, downloadName, true, 'json')).then(result => {
			if (!result.errors) {
				return result;
			}
			let promise;
			if (result.errors.some(({message}) => message === 'failed integrity check')) {
				reportIntegrityRejection(result);
				if (requestHeaders['Client-Integrity'] === _gqlToken && _gqlToken !== '') {
					clearGqlToken();
				}
				if (!shouldSendGqlToken) {
					throw ACCESS_DENIED;
				}
				if (requestHeaders['Client-Integrity'] !== _gqlToken && _gqlToken !== '') {
					requestHeaders['Client-Integrity'] = _gqlToken;
					promise = Promise.resolve();
				} else {
					promise = getGqlToken().then(token => {
						requestHeaders['Client-Integrity'] = token;
					});
				}
			} else if (result.errors.some(({message}) => message === 'service timeout')) {
				if (!shouldRetryRequest) {
					log.logError('[Twitch] GQL server busy');
					return result;
				}
				const retryAfter = retryRequestDelay + retryRequestDelay / 2 * Math.random();
				log.logError(`[Twitch] GQL server busy. Request will be retried in ${retryAfter.toFixed()}ms`);
				promise = wait(promiseCancellation, retryAfter);
			} else {
				log.logError('[Twitch] Unknown errors in GQL response');
				return result;
			}
			return promise.then(() => loader.load(promiseCancellation, 'POST', 'https://gql.twitch.tv/gql', maxLoadDuration, requestHeaders, requestText, downloadName, true, 'json')).then(result => {
				if (result.errors) {
					if (result.errors.some(({message}) => message === 'failed integrity check')) {
						reportIntegrityRejection(result);
						if (requestHeaders['Client-Integrity'] === _gqlToken && _gqlToken !== '') {
							clearGqlToken();
						}
						throw ACCESS_DENIED;
					}
					log.logError(result.errors.some(({message}) => message === 'service timeout') ? '[Twitch] GQL server busy' : '[Twitch] Unknown errors in GQL response');
				}
				return result;
			});
		});
	}
	function throwIfGqlErrors(result) {
		if (result.errors) {
			throw `GQL errors: ${result.errors.map(({ message }) => message).join(', ')}`;
		}
		return result;
	}
	// The split view plays no stream, so its page never reads the login: read it once when asked.
	let _viewerCookiesPromise = null;
	function readViewerCookies() {
		if (_channelCode !== '') {
			return Promise.resolve();
		}
		if (_viewerCookiesPromise === null) {
			_viewerCookiesPromise = getAllCookies('https://www.twitch.tv/tw5~storage/').then(cookies => {
				for (const cookie of cookies) {
					parseCookie(1, cookie);
				}
				if (_deviceId === '') {
					_deviceId = getUniqueDeviceId();
				}
			});
		}
		return _viewerCookiesPromise;
	}
	// The viewer's followed live channels, or null when nobody is logged in.
	function getFollowedLive(promiseCancellation) {
		return readViewerCookies().then(() => _viewerToken ? sendGqlRequest(promiseCancellation, FOLLOWED_LIVE_REQUEST, null, true, false, false, 'followed channels')
			.then(result => readFollowedLive(chain(throwIfGqlErrors(result), 'data', 'currentUser'), _channelCode)) : null);
	}
	// The viewer's drops progress, or null when nobody is logged in.
	function getDropsProgress(promiseCancellation) {
		if (!_viewerToken) {
			return Promise.resolve(null);
		}
		return sendGqlRequest(promiseCancellation, DROPS_PROGRESS_QUERY, {}, true, false, false, 'drops progress')
			.then(result => readDropsProgress(chain(throwIfGqlErrors(result), 'data', 'currentUser'), Date.now()));
	}
	function changeViewerSubscriptionToChannel(subscriptionCount) {
		assert(_channelId && _viewerId && _viewerToken);
		assert(_channelId !== _viewerId);
		switch (subscriptionCount) {
		  case subscriptionNotSubscribed:
			unwatchChannel();
			break;

		  case subscriptionDoNotNotify:
		  case subscriptionNotify:
			watchChannel(subscriptionCount);
			break;

		  default:
			assert(false);
		}
	}
	function unwatchChannel() {
		sendGqlRequest(null, `mutation($input: UnfollowUserInput!) {\n\t\t\t\tunfollowUser(input: $input) {\n\t\t\t\t\t__typename\n\t\t\t\t}\n\t\t\t}`, {
			input: {
				targetID: _channelId
			}
		}, true, true, true, 'unfollow channel').then(result => {
			if (result.errors || !result.data || !result.data.unfollowUser) {
				throw 'Server could not complete the operation';
			}
			events.sendEvent('twitch-viewer-metadata-received', {
				subscriptionCount: subscriptionNotSubscribed
			});
		}).catch(reasonValue => {
			if (typeof reasonValue === 'string') {
				console.error(`[Twitch] Failed to unfollow channel. ${reasonValue}`);
				log.logError(`[Twitch] Failed to unfollow channel. ${reasonValue}`);
				notification.showButt();
				updateViewerAndChannelMetadata();
			} else {
				debug.exceptionCaught(reasonValue);
			}
		});
	}
	function watchChannel(subscriptionCount) {
		sendGqlRequest(null, `mutation($input: FollowUserInput!) {
				followUser(input: $input) {
					error {
						code
					}
					follow {
						user {
							id
						}
					}
				}
			}`, {
			input: {
				disableNotifications: subscriptionCount === subscriptionDoNotNotify,
				targetID: _channelId
			}
		}, true, true, true, 'follow channel').then(result => {
			if (result.errors || !result.data || !result.data.followUser || !result.data.followUser.follow || !result.data.followUser.follow.user || result.data.followUser.error) {
				throw 'Server could not complete the operation';
			}
			events.sendEvent('twitch-viewer-metadata-received', {
				subscriptionCount
			});
		}).catch(reasonValue => {
			if (typeof reasonValue === 'string') {
				console.error(`[Twitch] Failed to follow channel. ${reasonValue}`);
				log.logError(`[Twitch] Failed to follow channel. ${reasonValue}`);
				notification.showButt();
				updateViewerAndChannelMetadata();
			} else {
				debug.exceptionCaught(reasonValue);
			}
		});
	}
	function isAdSegment(segmentName) {
		return segmentName !== '' && segmentName !== 'live';
	}
	let _shouldSend = null;
	function sendAdTrackingData(segmentList) {
		if (_shouldSend !== null && (segmentList === null || _shouldSend.adToken !== segmentList.adToken)) {
			sendAdBlockView(_shouldSend);
			_shouldSend = null;
		}
		if (_shouldSend === null && segmentList !== null && segmentList.adType) {
			_shouldSend = segmentList;
		}
	}
	function sendAdBlockView(segmentList) {
		wait(null, 3e3).then(() => {
			return sendGqlRequest(null, mergeGqlRequests([ createAdEvent('video_ad_impression', segmentList), createAdEvent('video_ad_quartile_complete', segmentList, 1), createAdEvent('video_ad_quartile_complete', segmentList, 2), createAdEvent('video_ad_quartile_complete', segmentList, 3), createAdEvent('video_ad_quartile_complete', segmentList, 4), createAdEvent('video_ad_pod_complete', segmentList) ]), null, true, false, false, `${segmentList.adType} ${segmentList.adToken.slice(-10)}`, 3e4);
		}).then(resultsMap => {
			for (const result of resultsMap) {
				if (result.errors || !result.data || !result.data.recordAdEvent || result.data.recordAdEvent.error) {
					throw `Server could not complete the operation: ${log.describe(result)}`;
				}
			}
		}).catch(reasonValue => {
			if (typeof reasonValue === 'string') {
				log.logError(`[Twitch] Failed to send ad tracking data. ${reasonValue}`);
			} else {
				debug.exceptionCaught(reasonValue);
			}
		});
	}
	function createAdEvent(eventName, segmentList, quarterNumber) {
		const details = {
			stitched: true,
			player_mute: true,
			player_volume: .5,
			visible: true,
			roll_type: segmentList.adType.toLowerCase()
		};
		switch (eventName) {
		  case 'video_ad_quartile_complete':
			details.quartile = quarterNumber;

		  case 'video_ad_impression':
			details.total_ads = segmentList.clipCount;
			details.ad_position = segmentList.clipNumber + 1;
			details.duration = Math.round(segmentList.clipDuration);
			details.ad_id = segmentList.clipId1;
			details.creative_id = segmentList.clipId2;
			details.line_item_id = segmentList.clipId3;
			details.order_id = segmentList.clipId4;
			break;

		  case 'video_ad_pod_complete':
			details.ad_session_id = segmentList.clipId5;
			details.format_name = segmentList.clipId6;
			break;

		  default:
			assert(false);
		}
		return createGqlRequestBody(`mutation($input: RecordAdEventInput!) {
				recordAdEvent(input: $input) {
					error {
						code
					}
				}
			}`, {
			input: {
				eventName,
				eventPayload: JSON.stringify(details),
				radToken: segmentList.adToken
			}
		});
	}
	// Player types for the backup playlist that plays during ads. A new backup session tries the
	// full-quality types (popout, frontpage) first, the last winner first among them, then the
	// 360p ones (see backupTypes.js and variants.js). autoplay goes before picture-by-picture,
	// which opens every new session with its own preroll.
	// For a logged-in viewer, Twitch serves the viewer's current ad break in every player type
	// (same ad token in all of them), so the backup token is requested anonymously, with a
	// throwaway device ID. Subscriber-only streams refuse anonymous viewers: after repeated
	// failures the backup goes back to using the viewer's login.
	let _shouldBackupUseLogin = false;
	function useLoginForBackup() {
		if (!_shouldBackupUseLogin && _viewerToken) {
			_shouldBackupUseLogin = true;
			log.logError('[Twitch] Anonymous backup playlist failed, using the viewer login for it');
		}
	}
	// Stream tokens for several backup player types in a single GQL request. Resolves with a Map
	// from player type to the variant list URL, or to an error string for a type that failed.
	function getBackupOptionListUrls(promiseCancellation, playerTypes) {
		assert(playerTypes.length !== 0);
		const isAnonymous = !_shouldBackupUseLogin;
		const fields = playerTypes.map((playerType, index) => `t${index}: streamPlaybackAccessToken(
				channelName: $login
				params: {
					disableHTTPS: false
					playerType: "${playerType}"
					platform: "web"
					playerBackend: "mediaplayer"
				}
			) {
				value
				signature
			}`);
		return sendGqlRequest(promiseCancellation, `query($login: String!) {\n${fields.join('\n')}\n}`, {
			login: _channelCode
		}, !isAnonymous, false, true, `stream tokens 1 ${playerTypes.join(',')}${isAnonymous ? ' anonymous' : ''}`, metadataLoadMaxDuration, isAnonymous ? createUniqueId(32) : _deviceId).then(result => {
			const urls = new Map();
			playerTypes.forEach((playerType, index) => {
				const token = chain(result.data, `t${index}`, 'value');
				const signature = chain(result.data, `t${index}`, 'signature');
				if (!isNonEmptyString(token) || !isNonEmptyString(signature)) {
					urls.set(playerType, `No stream token for ${playerType}`);
					return;
				}
				debug.saveStreamToken(`DeviceId=${_deviceId} ViewerToken=${Boolean(_viewerToken)} PlayerType=${playerType} Anonymous=${isAnonymous}\n${token}`, true);
				try {
					urls.set(playerType, createOptionListUrl(token, signature, false, true));
				} catch (reasonValue) {
					if (typeof reasonValue !== 'string') {
						throw reasonValue;
					}
					urls.set(playerType, reasonValue);
				}
			});
			return urls;
		});
	}
	getAbsoluteOptionListUrl._expiresAt = -1;
	getAbsoluteOptionListUrl._url = '';
	function getAbsoluteOptionListUrl(promiseCancellation, isHttpsDisabled, isAdFree, backupType) {
		const TOKEN_EXPIRES_IN = 15 * 60 * 1e3;
		if (!isAdFree) {
			const expiresIn = getAbsoluteOptionListUrl._expiresAt - performance.now();
			if (expiresIn > 0) {
				log.logInfo(`[Twitch] Stream token expires in ${log.fixed(expiresIn / 1e3, 0)}s`);
				return Promise.resolve(getAbsoluteOptionListUrl._url);
			}
		}
		const playerType = isAdFree ? backupType || getBackupPlayerType() : 'site';
		const isAnonymous = isAdFree && !_shouldBackupUseLogin;
		return sendGqlRequest(promiseCancellation, `query(
				$login: String!
				$playerType: String!
				$disableHTTPS: Boolean!
			) {
				streamPlaybackAccessToken(
					channelName: $login
					params: {
						disableHTTPS: $disableHTTPS
						playerType: $playerType
						platform: "web"
						playerBackend: "mediaplayer"
					}
				) {
					value
					signature
				}
			}`, {
			login: _channelCode,
			playerType,
			disableHTTPS: isHttpsDisabled
		}, !isAnonymous, false, true, `stream token ${+isAdFree} ${playerType}${isAnonymous ? ' anonymous' : ''}`, metadataLoadMaxDuration, isAnonymous ? createUniqueId(32) : _deviceId).then(result => {
			const token = chain(result.data, 'streamPlaybackAccessToken', 'value');
			const signature = chain(result.data, 'streamPlaybackAccessToken', 'signature');
			debug.saveStreamToken(`DeviceId=${_deviceId} ViewerToken=${Boolean(_viewerToken)} PlayerType=${playerType} Anonymous=${isAnonymous}\n${token}`, isAdFree);
			if (!isNonEmptyString(token) || !isNonEmptyString(signature)) {
				if (result.errors) {
					throw 'Server could not complete the operation';
				}
				debug.finishAndShowMessage('J0203');
			}
			let address = createOptionListUrl(token, signature, isHttpsDisabled, isAdFree);
			if (!isAdFree) {
				_sPlaySessionID = createUniqueId(32);
				address += `&play_session_id=${_sPlaySessionID}`;
				getAbsoluteOptionListUrl._url = address;
				getAbsoluteOptionListUrl._expiresAt = performance.now() + TOKEN_EXPIRES_IN;
			}
			return address;
		});
	}
	// Checks a stream token and builds the variant list URL from it.
	function createOptionListUrl(token, signature, isHttpsDisabled, isAdFree) {
		const tokenData = JSON.parse(token);
		assert(tokenData.channel === _channelCode);
		if (tokenData.ci_gb) {
			if (isAdFree) {
				// Only the backup is affected: fail this player type, not the player.
				throw 'Backup stream token is for an encrypted stream';
			}
			debug.finishAndShowMessage('J0217');
		}
		if (_channelId === '') {
			assert(tokenData.channel_id);
			_channelId = String(tokenData.channel_id);
			setTimeout(wrapErrors(updateViewerAndChannelMetadata));
		} else {
			assert(_channelId === String(tokenData.channel_id));
		}
		return `${isHttpsDisabled ? 'http' : 'https'}://usher.ttvnw.net/api/channel/hls/${encodeURIComponent(_channelCode)}.m3u8` + '?allow_source=true' + '&allow_audio_only=true' + '&cdm=wv' + '&fast_bread=true' + '&platform=web' + '&player_backend=mediaplayer' + '&playlist_include_framerate=true' + '&reassignments_supported=true' + '&supported_codecs=av1,h265,h264' + '&transcode_mode=cbr_v1' + `&p=${Math.floor(Math.random() * 9999999)}` + `&token=${encodeURIComponent(token)}` + `&sig=${encodeURIComponent(signature)}`;
	}
	function clearGqlToken() {
		getGqlToken._generation++;
		getGqlToken._promise = null;
		getGqlToken.onGqlTokenChanged = null;
		if (gqlTokenFrame) {
			gqlTokenFrame.remove();
			gqlTokenFrame = null;
		}
		_gqlToken = '';
		removeCookie('tw5~gqltoken', 'https://www.twitch.tv/tw5~storage/').catch(debug.exceptionCaught);
	}
	function getUniqueDeviceId() {
		return '0000000000000000' + (settings.get('randomNumber') || .1).toFixed(16).slice(2);
	}
	function parseCookie(actionIndex, {name, domain, path, value}) {
		if (actionIndex === 3 || typeof value !== 'string') {
			value = '';
		}
		switch (name) {
		  case 'twilight-user':
			if (domain === '.twitch.tv' && path === '/') {
				const {id, login, authToken, displayName} = parseAuthCookie(value);
				if (actionIndex !== 1 && (_viewerId !== id || _viewerCode !== login || _viewerToken !== authToken)) {
					debug.finishAndShowMessage('J0222');
				}
				_viewerId = id;
				_viewerCode = login;
				_viewerToken = authToken;
				_viewerName = isNonEmptyString(displayName) ? displayName : login;
			}
			break;

		  case 'unique_id':
			if (domain === '.twitch.tv' && path === '/' && actionIndex === 1 && _deviceId === '') {
				_deviceId = value;
			}
			break;

		  case 'tw5~chat-theme':
			if ((domain === '.twitch.tv' || domain === 'www.twitch.tv' || domain === 'm.twitch.tv') && path === '/tw5~storage/') {
				const isDarkTheme = value === 'dark';
				if (_isSiteDarkTheme !== isDarkTheme) {
					_isSiteDarkTheme = isDarkTheme;
					events.sendEvent('twitch-chat-theme-changed');
				}
			}
			break;

		  case 'tw5~gqltoken':
			if (domain === 'www.twitch.tv' && path === '/tw5~storage/') {
				[_gqlToken, _gqlTokenExpiresAt] = parseGqlTokenCookie(value);
				if (getGqlToken.onGqlTokenChanged) {
					getGqlToken.onGqlTokenChanged();
				}
			}
		}
	}
	function startInternal(channelCode) {
		assert(isNonEmptyString(channelCode));
		_channelCode = channelCode;
		return getAllCookies('https://www.twitch.tv/tw5~storage/').then(cookiesStorage => {
			for (const cookie of cookiesStorage) {
				parseCookie(1, cookie);
			}
			if (_deviceId === '') {
				log.logError('[Twitch] Device ID not found');
				_deviceId = getUniqueDeviceId();
			}
			chrome.cookies.onChanged.addListener(wrapErrors(({removed, cause, cookie}) => {
				if (!(removed && cause === 'overwrite')) {
					parseCookie(removed ? 3 : 2, cookie);
				}
			}));
			return readStoredChatTheme();
		});
	}
	// The last theme chosen, on twitch.tv or in the player's chat (src/content/chatTheme.js).
	// It wins over the cookie, which only twitch.tv writes. Later changes are used for the
	// next chat load without a reload: the open chat restyles itself.
	async function readStoredChatTheme() {
		watchChatTheme(wrapErrors(themeValue => {
			_isSiteDarkTheme = themeValue === 'dark';
		}));
		const themeValue = await readChatTheme();
		if (themeValue === 'dark' || themeValue === 'light') {
			_isSiteDarkTheme = themeValue === 'dark';
		}
	}
	function updateViewerAndChannelMetadata() {
		assert(_channelId);
		sendGqlRequest(null, `query($login: String!, $skip: Boolean!) {
				user(login: $login) {
					broadcastSettings {
						language
					}
					createdAt
					description
					displayName
					followers {
						totalCount
					}
					id
					lastBroadcast {
						startedAt
					}
					primaryTeam {
						displayName
						name
					}
					profileImageURL(width: 70)
					self @skip(if: $skip) {
						canFollow
						follower {
							disableNotifications
						}
					}
				}
			}`, {
			login: _channelCode,
			skip: _channelCode === _viewerCode
		}, true, false, true, 'channel metadata').then(result => {
			if (!result.data) {
				throw 'No metadata in server response';
			}
			const user = result.data.user;
			if (!user) {
				debug.finishAndShowMessage('J0203');
			}
			assert(user.id === _channelId);
			const { channel, subscriptionCount } = readChannelMetadata(user, _channelCode);
			events.sendEvent('twitch-channel-metadata-received', channel);
			events.sendEvent('twitch-viewer-metadata-received', {
				name: _viewerName,
				subscriptionCount
			});
		}).catch(reasonValue => {
			if (typeof reasonValue === 'string') {
				log.logError(`[Twitch] Failed to get channel metadata. ${reasonValue}`);
				events.sendEvent('twitch-channel-metadata-received', {
					name: _channelCode,
					avatarUrl: 'player.svg#svg-missingavatar',
					languageCode: null,
					subscriberCount: null,
					channelCreatedAt: null
				});
				events.sendEvent('twitch-viewer-metadata-received', {
					name: _viewerName,
					subscriptionCount: subscriptionUnavailable
				});
			} else {
				debug.exceptionCaught(reasonValue);
			}
		});
	}
	function updateStreamMetadata(promiseCancellation, delay) {
		assert(_channelId);
		log.logInfo(`[Twitch] Stream metadata loading will start in ${log.fixed(delay, 0)}ms`);
		wait(promiseCancellation, delay).then(() => {
			return sendGqlRequest(promiseCancellation, `query($id: ID!, $all: Boolean!) {
					user(id: $id) {
						broadcastSettings {
							game {
								displayName
								slug
							}
							title
						}
						login
						stream {
							archiveVideo @include(if: $all) {
								id
							}
							createdAt
							id
							type
							viewersCount
						}
					}
				}`, {
				id: _channelId,
				all: _streamId === ''
			}, false, false, true, 'stream metadata');
		}).then(result => {
			const user = chain(result.data, 'user');
			const channelCode = chain(user, 'login');
			if (channelCode !== _channelCode && isNonEmptyString(channelCode)) {
				log.logError(`[Twitch] New channel code ${channelCode}`);
				location.replace(`?channel=${encodeURIComponent(channelCode)}`);
				return;
			}
			const metadata = {
				viewerCount: chain(user, 'stream', 'viewersCount')
			};
			const streamId = chain(user, 'stream', 'id');
			if (_streamId === '' && isNonEmptyString(streamId)) {
				log.logOk(`[Twitch] Stream ID ${streamId}`);
				_streamId = streamId;
				startWatchingView();
				const recordId = chain(user, 'stream', 'archiveVideo', 'id');
				_recordUrl = isNonEmptyString(recordId) ? getRecordingUrl(recordId) : '';
				const streamType = chain(user, 'stream', 'type');
				metadata.streamType = streamType === 'live' ? 'live' : streamType === 'rerun' ? 'replay' : null;
			}
			if (_streamId === '' || _streamId === streamId) {
				const streamTitle = chain(user, 'broadcastSettings', 'title');
				if (typeof streamTitle === 'string') {
					metadata.streamTitle = streamTitle.trim() || getMessageText('J0103');
				}
				metadata.gameTitle = chain(user, 'broadcastSettings', 'game', 'displayName');
				const gameAddress = chain(user, 'broadcastSettings', 'game', 'slug');
				if (gameAddress) {
					metadata.gameAddress = getCategoryUrl(gameAddress);
				}
				metadata.streamDuration = performance.now() + globalExactTimeMs - Date.parse(chain(user, 'stream', 'createdAt'));
			}
			events.sendEvent('twitch-stream-metadata-received', metadata);
			updateStreamMetadata(promiseCancellation, streamMetadataUpdateInterval);
		}).catch(wrapErrors(reasonValue => {
			if (typeof reasonValue === 'string') {
				log.logError(`[Twitch] Failed to load stream metadata. ${reasonValue}`);
				updateStreamMetadata(promiseCancellation, streamMetadataUpdateInterval / 2);
			} else if (reasonValue === cancelPromise.reason) {
				log.logInfo('[Twitch] Stream metadata update cancelled');
			} else {
				throw reasonValue;
			}
		}));
	}
	function startCollectingStreamMetadata() {
		clearStreamData();
		assert(!_metadataUpdateCancel);
		_metadataUpdateCancel = new cancelPromise();
		updateStreamMetadata(_metadataUpdateCancel, 0);
	}
	function finishStreamMetadataCollection(isStreamEnded) {
		if (isStreamEnded) {
			clearStreamData();
		}
		if (_metadataUpdateCancel) {
			log.logInfo(`[Twitch] Cancelling stream metadata update chain StreamEnded=${isStreamEnded}`);
			_metadataUpdateCancel.cancel();
			_metadataUpdateCancel = null;
		}
		stopWatchingView();
	}
	function startWatchingView() {
		if (_viewerId !== '') {
			log.logInfo('[Twitch] Starting view tracking');
			assert(_watchTrackingTimerId === 0);
			_watchTrackingTimerId = setInterval(sendViewTrackingData, WATCH_TRACKING_INTERVAL);
			sendViewTrackingData();
		}
	}
	function stopWatchingView() {
		if (_watchTrackingTimerId !== 0) {
			log.logInfo('[Twitch] Stopping view tracking');
			clearInterval(_watchTrackingTimerId);
			_watchTrackingTimerId = 0;
		}
	}
	const sendViewTrackingData = wrapErrors(() => {
		assert(_streamId && _channelId && _viewerId);
		const sendOptions = new URLSearchParams();
		sendOptions.set('data', btoa(JSON.stringify([ {
			event: 'minute-watched',
			properties: {
				broadcast_id: _streamId,
				channel_id: _channelId,
				user_id: Number(_viewerId),
				player: 'site'
			}
		} ])));
		loader.load(null, 'POST', _viewTrackingUrl, metadataLoadMaxDuration, null, sendOptions, 'view tracking', false, 'none').catch(reasonValue => {
			if (typeof reasonValue === 'string') {
				log.logError(`[Twitch] Failed to send view tracking data. ${reasonValue}`);
			} else {
				debug.exceptionCaught(reasonValue);
			}
		});
	});
	function getRecordUrlForCurrentPosition() {
		if (_recordUrl === '') {
			log.logError('[Twitch] Recording URL unknown');
			return '';
		}
		const positionNumber = playback.getStreamPlaybackPosition(false);
		if (positionNumber === -1) {
			log.logInfo('[Twitch] Recording URL created without playback position');
			return _recordUrl;
		}
		return `${_recordUrl}?t=${Math.floor(positionNumber / 60 / 60)}h${Math.floor(positionNumber / 60 % 60)}m${Math.floor(positionNumber % 60)}s`;
	}
	function createClip() {
		const positionNumber = playback.getStreamPlaybackPosition(true);
		if (_streamId === '' || positionNumber <= 0) {
			log.logError(`[Twitch] Insufficient data to create clip StreamId=${_streamId} Position=${positionNumber}`);
			notification.showButt();
		} else {
			log.logOk(`[Twitch] Creating clip StreamId=${_streamId} Position=${positionNumber} ViewerId=${_viewerId}`);
			notification.show('svg-cut', false);
			openAddressInNewTab(`https://clips.twitch.tv/create?${new URLSearchParams({
				broadcastID: _streamId,
				broadcasterLogin: _channelCode,
				offsetSeconds: String(Math.ceil(positionNumber))
			})}`);
		}
	}
	function sortVariantList(optionList) {
		if (optionList.watchTrackingUrl) {
			_viewTrackingUrl = optionList.watchTrackingUrl;
		}
		optionList.options.sort((variantA, variantB) => {
			switch (variantA.identifier) {
			  case 'chunked':
				return -1;

			  case 'audio_only':
				return 1;

			  default:
				return variantB.bitrateKbps - variantA.bitrateKbps;
			}
		});
		return optionList;
	}
	const handleChatMessage = wrapErrors(/** @param {RuntimeMessage} message */ (message, senderObject, replyCallback) => {
		const isInsertRequest = message.type === 'InsertThirdPartyExtensions';
		const isRaidRequest = message.type === 'Raid';
		const isChatChannelRequest = message.type === 'ChatChannel';
		if (!isInsertRequest && !isRaidRequest && !isChatChannelRequest) {
			return false;
		}
		if ((senderObject.tab ? senderObject.tab.id : chrome.tabs.TAB_ID_NONE) !== getCurrentTabId()) {
			return false;
		}
		if (isRaidRequest || isChatChannelRequest) {
			goToRaidChannel(message.channelCode);
			return false;
		}
		log.logInfo('[Twitch] Received request to insert third-party extensions');
		chrome.management.getAll().then(wrapErrors(extensionsMap => {
			//! Send to content script a list of known browser extensions that are currently installed and enabled in the browser.
			//! These extensions will be loaded into <iframe>. See insertThirdPartyExtensions() in content.js.
			//! Chrome itself cannot load installed extensions into another extension.
			//! See https://bugs.chromium.org/p/chromium/issues/detail?id=599167
			message.thirdPartyExtensions = '';
			for (const extensionObject of extensionsMap) {
				if (extensionObject.enabled) {
					switch (extensionObject.id) {
					  case /*! Chrome */ 'ajopnjidmegmdimjlfnijceegpefgped':
					  case /*! Opera  */ 'deofbbdfofnmppcjbhjibgodpcdchjii':
					  case /*! Edge   */ 'icllegkipkooaicfmdfaloehobmglglb':

						//! BetterTTV browser extension
						//! https://betterttv.com/
						//! https://chrome.google.com/webstore/detail/ajopnjidmegmdimjlfnijceegpefgped
						message.thirdPartyExtensions += 'BTTV ';
						break;

					  case /*! Chrome */ 'fadndhdgpmmaapbmfcknlfgcflmmmieb':
					  case /*! Opera  */ 'djkpepcignmpfblhbfpmlhoindhndkdj':

						//! FrankerFaceZ browser extension
						//! https://www.frankerfacez.com/
						//! https://chrome.google.com/webstore/detail/fadndhdgpmmaapbmfcknlfgcflmmmieb
						message.thirdPartyExtensions += 'FFZ ';
					}
				}
			}
			log.logInfo(`[Twitch] Sending response to third-party extension insertion: ${message.thirdPartyExtensions}`);
			try {
				replyCallback(message);
			} catch (exception) {
				log.logError(`[Twitch] Error sending response: ${exception}`);
			}
		}), wrapErrors(error => {
			throw new Error(`Failed to get extension list: ${error.message}`);
		}));
		return true;
	});
	chrome.runtime.onMessage.addListener(handleChatMessage);
	function openChat() {
		return getChatPanelUrl();
	}
	function closeChat() {
		// Keep the listener registered so raids are followed while the chat panel is closed.
	}
	return {
		isAdSegment,
		sendAdTrackingData,
		getAbsoluteOptionListUrl,
		getBackupPlayerType,
		getBackupPlayerTypes,
		getBackupOptionListUrls,
		setBackupPlayerType,
		useLoginForBackup,
		getChannelUrl,
		checkUrlAvailability,
		startCollectingStreamMetadata,
		finishStreamMetadataCollection,
		changeViewerSubscriptionToChannel,
		getFollowedLive,
		getDropsProgress,
		getRecordUrlForCurrentPosition,
		createClip,
		sortVariantList,
		openChat,
		closeChat,
		startInternal
	};
}
