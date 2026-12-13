import { assert, clampStringLength, thisNumber, wrapErrors } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { settings } from '../shared/settings.js';
import { twitch, controls, debug, events, loader, notification, stats } from './app.js';
import { ACCESS_DENIED, LIST_ENDED, SEGMENT_LIST_LOAD_TIMEOUT, VARIANT_LIST_LOAD_TIMEOUT, processingAwaitingLoad, processingLoaded, stoppedState, streamEndState, streamStartState, variantChangeState } from './constants.js';
import { removeUnplayableVariants } from './codecs.js';
import { parseList, thisListEndsWithAd } from './hlsParser.js';
import { globalQueue, loadFmp4Init, segmentItem } from './segmentQueue.js';
import { cancelPromise, wait } from './utils.js';

export function createVariants() {
	const adPlaylistUpdateInterval = 2e3;
	// A backup session stays valid while idle (checked for 10 minutes with polls up to 4.5 minutes
	// apart), and its preroll runs out without polling, so background polls can be sparse.
	const backupWarmInterval = 30e3;
	const backupSessionMaxAge = 10 * 60e3;
	const backupMaxHeight = 360;
	// How long a backup player type gets to answer before the next one is tried as well.
	const backupStaggerDelay = 700;
	const minListsUpdateInterval = 500;
	class listsUpdate {
		constructor(isAdFree) {
			this._isAdFree = isAdFree;
			this._promiseCancellation = null;
			this.clearAll();
		}
		clearAll() {
			this.optionList = null;
			this.segmentList = null;
			this.selectedOption = null;
		}
		startInternal(delay = -Infinity) {
			assert(!this._promiseCancellation);
			this._promiseCancellation = new cancelPromise();
			this._update(this._promiseCancellation, delay);
		}
		isRunning() {
			return this._promiseCancellation !== null;
		}
		// Each kind of list handles a finished update (returning the delay before the next one in ms)
		// and a failed one.
		_segmentListUpdated(isShortenedInterval) {
			throw new Error('Not implemented');
		}
		_listNotUpdated(promiseCancellation, reasonText) {
			throw new Error('Not implemented');
		}
		// Whether this list's segments are going to the player right now. Debug snapshots and the
		// stats panel only follow the list that is feeding playback.
		_isFeeding() {
			return true;
		}
		stopInternal() {
			if (this._promiseCancellation) {
				log.logInfo(`[List] Stopping list updates ${+this._isAdFree}`);
				this._promiseCancellation.cancel();
				this._promiseCancellation = null;
			}
		}
		saveStreamVariant(option) {
			settings.set('variantName', option.identifier);
			settings.set('variantBitrate', option.bitrateKbps);
		}
		selectStreamVariant(options) {
			const savedId = settings.get('variantName');
			const savedBitrate = settings.get('variantBitrate');
			let selectedOption = options.find(({identifier}) => identifier === savedId);
			if (!selectedOption) {
				if (savedId === 'chunked' || savedId === 'audio_only') {
					selectedOption = options[0];
				} else {
					selectedOption = options.find(({identifier, bitrateKbps}) => identifier !== 'audio_only' && bitrateKbps <= savedBitrate);
					if (!selectedOption) {
						selectedOption = options.reduceRight((result, option) => result.identifier === 'audio_only' ? option : result);
					}
				}
			}
			log.logInfo(`[List] For list ${+this._isAdFree}, selected stream variant ${selectedOption.identifier}/${selectedOption.bitrateKbps}. Saved ${savedId}/${savedBitrate}`);
			return selectedOption;
		}
		_update(promiseCancellation, delay) {
			assert(thisNumber(delay));
			if (delay >= minListsUpdateInterval || delay === -Infinity) {
				log.logInfo(`[List] List updates ${+this._isAdFree} will start in ${log.fixed(delay, 0)}ms`);
			} else {
				log.logError(`[List] List updates ${+this._isAdFree} will start in ${minListsUpdateInterval}ms instead of ${log.fixed(delay, 0)}ms`);
				delay = minListsUpdateInterval;
			}
			this._isWaiting = true;
			let promise = wait(promiseCancellation, delay).then(() => {
				this._isWaiting = false;
			});
			let {optionList, selectedOption} = this;
			let preloadedSegmentListText = null;
			if (optionList === null) {
				promise = promise.then(() => this._openSession(promiseCancellation)).then(session => {
					optionList = session.optionList;
					if (session.selectedOption) {
						selectedOption = session.selectedOption;
					}
					if (session.segmentListText) {
						preloadedSegmentListText = session.segmentListText;
					}
				});
			}
			let updateStart;
			promise.then(() => {
				if (selectedOption === null) {
					selectedOption = this.selectStreamVariant(optionList.options);
				}
				updateStart = performance.now();
				if (preloadedSegmentListText !== null) {
					return preloadedSegmentListText;
				}
				return loader.loadText(promiseCancellation, selectedOption.absoluteSegmentListUrl, SEGMENT_LIST_LOAD_TIMEOUT, `segment list ${+this._isAdFree}`, false);
			}).then(resultText => {
				const isFeeding = this._isFeeding();
				if (isFeeding) {
					debug.saveSegmentList(resultText);
				}
				// The container format (TS or fMP4), init segment and codecs travel with each
				// queued segment (see enqueueSegment), so the two lists never overwrite each other's.
				const segmentList = parseList(false, selectedOption.absoluteSegmentListUrl, resultText);
				if (isFeeding) {
					stats.segmentListParsed(segmentList);
				}
				let updateIntervalMs;
				if (this._isStaleSegmentList(optionList, segmentList, selectedOption)) {
					if (isFeeding) {
						stats.segmentsQueued(0, 0);
					}
					if (segmentList.isEndOfList) {
						throw LIST_ENDED;
					}
					updateIntervalMs = adPlaylistUpdateInterval;
				} else {
					const isShortenedInterval = delay === -Infinity || this.optionList === null;
					this.optionList = optionList;
					this.segmentList = segmentList;
					this.selectedOption = selectedOption;
					updateIntervalMs = this._segmentListUpdated(isShortenedInterval);
				}
				this._update(promiseCancellation, updateStart + updateIntervalMs - performance.now());
				loader.loadNextSegment();
			}).catch(wrapErrors(reasonValue => {
				if (typeof reasonValue === 'string') {
					this._listNotUpdated(promiseCancellation, reasonValue);
					loader.loadNextSegment();
				} else if (reasonValue === cancelPromise.reason) {
					log.logInfo(`[List] List updates cancelled ${+this._isAdFree}`);
				} else {
					throw reasonValue;
				}
			}));
		}
		// Gets a stream token (unless its variant list URL is given) and loads the variant list:
		// a new playlist session.
		_openSession(promiseCancellation, backupType, variantListUrl) {
			let absoluteVariantListUrl;
			const urlPromise = variantListUrl ? Promise.resolve(variantListUrl) : twitch.getAbsoluteOptionListUrl(promiseCancellation, false, this._isAdFree, backupType);
			return urlPromise.then(resultText => {
				absoluteVariantListUrl = resultText;
				return loader.loadText(promiseCancellation, absoluteVariantListUrl, VARIANT_LIST_LOAD_TIMEOUT, `variant list ${+this._isAdFree}${backupType ? ` ${backupType}` : ''}`, false);
			}).then(resultText => {
				if (this._isFeeding()) {
					debug.saveVariantList(resultText);
				}
				const { streamId, watchTrackingUrl, options: allOptions } = parseList(true, absoluteVariantListUrl, resultText);
				const options = removeUnplayableVariants(allOptions, type => MediaSource.isTypeSupported(type));
				for (const option of allOptions.filter(option => !options.includes(option))) {
					log.logError(`[List] Browser cannot play ${option.identifier} ${option.codecString}`);
				}
				if (options.length === 0 && allOptions.length !== 0) {
					if (this._isAdFree) {
						throw 'Browser cannot play any variant';
					}
					debug.finishAndShowMessage('J0201', 'J0731', twitch.getChannelUrl(true));
				}
				const optionList = twitch.sortVariantList({
					streamId,
					sessionId: _sessionId++,
					watchTrackingUrl,
					options
				});
				if (optionList.options.length === 0) {
					throw `Variant list is empty`;
				}
				optionList.loadedAt = performance.now();
				optionList.playerType = backupType || '';
				return { optionList };
			});
		}
		_isStaleSegmentList(optionList, segmentList, selectedOption) {
			const sessionSwitchThreshold = 5;
			assert((this.optionList === null) === (this.segmentList === null));
			if (segmentList.segments.length === 0) {
				log.logError(`[List] Segment list ${+this._isAdFree} is empty`);
				return true;
			}
			if (this.segmentList === null) {
				return false;
			}
			assert(!(this.optionList.streamId !== optionList.streamId && this.optionList.sessionId === optionList.sessionId));
			if (this.segmentList.targetDuration !== segmentList.targetDuration) {
				log.logError(`[List] In list ${+this._isAdFree}, target duration changed ${this.segmentList.targetDuration} ==> ${segmentList.targetDuration}`);
			}
			if (this.selectedOption !== null) {
				const difference = segmentList.sequenceNumber - this.segmentList.sequenceNumber;
				const startTime = Math.max(-difference, 0);
				const endTime = Math.min(this.segmentList.segments.length - difference, segmentList.segments.length);
				for (let newNumber = startTime, oldValue = startTime + difference; newNumber < endTime; newNumber++, oldValue++) {
					if (segmentList.segments[newNumber].address !== this.segmentList.segments[oldValue].address) {
						log.logError(`[List] In list ${+this._isAdFree}, segment ${segmentList.sequenceNumber + newNumber} address changed ${clampStringLength(this.segmentList.segments[oldValue].address, 100)} ==> ${clampStringLength(segmentList.segments[newNumber].address, 100)}`);
						segmentList.isChaos = true;
						break;
					}
				}
			}
			const difference = this.segmentList.sequenceNumber + this.segmentList.segments.length - segmentList.sequenceNumber - segmentList.segments.length;
			if (difference > 0) {
				if (this.selectedOption === null && difference <= sessionSwitchThreshold) {
					log.logError(`[List] When switching variant in list ${+this._isAdFree}, sequence number decreased ${this.segmentList.sequenceNumber} + ${this.segmentList.segments.length} ==> ${segmentList.sequenceNumber} + ${segmentList.segments.length}`);
					return false;
				}
				if (segmentList.sequenceNumber === 0 || difference > sessionSwitchThreshold) {
					log.logError(`[List] Changing session ID: in list ${+this._isAdFree}, sequence number decreased ${this.segmentList.sequenceNumber} + ${this.segmentList.segments.length} ==> ${segmentList.sequenceNumber} + ${segmentList.segments.length}`);
					optionList.sessionId = _sessionId++;
					return false;
				}
				log.logError(`[List] Received stale list ${+this._isAdFree}: sequence number ${this.segmentList.sequenceNumber} + ${this.segmentList.segments.length} ==> ${segmentList.sequenceNumber} + ${segmentList.segments.length}`);
				return true;
			}
			if (this.segmentList.sequenceNumber > segmentList.sequenceNumber) {
				log.logError(`[List] In list ${+this._isAdFree}, sequence number decreased ${this.segmentList.sequenceNumber} ==> ${segmentList.sequenceNumber}`);
			}
			return false;
		}
	}
	class updateListsWithAds extends listsUpdate {
		constructor() {
			super(false);
		}
		_segmentListUpdated(isShortenedInterval) {
			const isListEndingWithAd = thisListEndsWithAd(this.segmentList);
			twitch.sendAdTrackingData(isListEndingWithAd ? this.segmentList : null);
			if (!_isAdPlaying || !isListEndingWithAd) {
				isShortenedInterval = enqueueSegments(this.optionList, this.segmentList, this.selectedOption) || isShortenedInterval;
			}
			if (this.segmentList.isEndOfList) {
				throw LIST_ENDED;
			}
			setAdState(isListEndingWithAd);
			if (isListEndingWithAd) {
				sendAdRemaining(this.segmentList);
			}
			return isListEndingWithAd ? adPlaylistUpdateInterval : getSegmentListUpdateInterval(this.segmentList, isShortenedInterval);
		}
		_listNotUpdated(promiseCancellation, reasonText) {
			if (reasonText === ACCESS_DENIED) {
				controls.stopWatchingStream();
				notification.showButt();
			} else {
				log[reasonText === LIST_ENDED ? 'logOk' : 'logError'](`[List] Stream ended. ${reasonText}`);
				endStream();
				this._update(promiseCancellation, getVariantListUpdateInterval());
			}
		}
	}
	// The backup ("ad-free") playlist that plays during ad breaks. Twitch now starts every new
	// playlist session of the backup player types with its own preroll ad, so a session made when
	// an ad break starts may show nothing but that ad. So:
	// - The session is opened with the stream and polled slowly in the background ("warm"), so
	//   its preroll is over by the time it is needed, and it is reused for every ad break.
	// - When a session is needed during an ad (page load, or the warm one is still in its
	//   preroll), all backup player types are asked at once and the first without an ad wins.
	// - It plays at most 360p: smaller segments, and the backup is only seen during ads.
	class updateListsWithoutAds extends listsUpdate {
		constructor() {
			super(true);
			this._isActive = false;
			this._hasRacedThisBreak = false;
			this._hasRacedSinceStart = false;
			this._failureCount = 0;
			// The backup playing during a break got its own ad: other types are searched once,
			// and this session is kept in case they all have one too.
			this._hasRacedThisBackupAd = false;
			this._fallbackSession = null;
		}
		clearAll() {
			super.clearAll();
			// Whether this session has shown live video yet, i.e. its own preroll is over.
			this._hasSessionShownLive = false;
		}
		_isFeeding() {
			return this._isActive;
		}
		_restart(delay) {
			super.stopInternal();
			this.startInternal(delay);
		}
		startWarm() {
			if (!this.isRunning()) {
				log.logInfo('[List] Opening backup playlist session in the background');
				this.startInternal();
			}
		}
		activate() {
			this._isActive = true;
			this._hasRacedThisBreak = false;
			this._hasRacedThisBackupAd = false;
			this._fallbackSession = null;
			if (this.isRunning() && !this._isWaiting) {
				// A poll is in flight (e.g. the session opened at page load): it sees the new state
				// when it finishes, and restarting would throw its progress away.
				return;
			}
			this._restart(-Infinity);
		}
		deactivate() {
			this._isActive = false;
			this._fallbackSession = null;
			setAdFreeUnavailable(false);
			if (this.isRunning()) {
				this._restart(backupWarmInterval);
			}
		}
		stopInternal() {
			super.stopInternal();
			this._isActive = false;
			this._hasRacedSinceStart = false;
			this._fallbackSession = null;
			setAdFreeUnavailable(false);
			this.clearAll();
		}
		selectStreamVariant(options) {
			const videoOptions = options.filter(option => option.identifier !== 'audio_only' && option.height > 0);
			const cappedOptions = videoOptions.filter(option => option.height <= backupMaxHeight);
			let selectedOption;
			if (cappedOptions.length !== 0) {
				selectedOption = cappedOptions.reduce((best, option) => option.height > best.height || option.height === best.height && option.bitrateKbps > best.bitrateKbps ? option : best);
			} else if (videoOptions.length !== 0) {
				selectedOption = videoOptions.reduce((best, option) => option.bitrateKbps < best.bitrateKbps ? option : best);
			} else {
				selectedOption = options[0];
			}
			log.logInfo(`[List] For list 1, selected stream variant ${selectedOption.identifier}/${selectedOption.bitrateKbps}`);
			return selectedOption;
		}
		_openSession(promiseCancellation) {
			if (this._isActive) {
				this._hasRacedThisBreak = true;
			} else if (this._hasRacedSinceStart) {
				// Renewing in the background: its preroll plays out unseen, so one type is enough.
				return super._openSession(promiseCancellation, twitch.getBackupPlayerType());
			}
			// The first session of a stream races too: the stream may start with an ad, and the
			// winner becomes the type used for background sessions.
			this._hasRacedSinceStart = true;
			return this._raceSessions(promiseCancellation);
		}
		// Finds a backup player type whose playlist does not end with an ad, with few requests:
		// the tokens for all types come in one request, then the last winner is tried first and
		// the next type only when the previous one has an ad, fails, or is slow to answer.
		// Resolves with the first session without an ad; if all have one, the most preferred.
		_raceSessions(promiseCancellation) {
			const types = twitch.getBackupPlayerTypes();
			const raceStart = performance.now();
			return twitch.getBackupOptionListUrls(promiseCancellation, types).then(urls => new Promise((resolve, reject) => {
				log.logInfo(`[List] Trying backup player types: ${types.join(', ')}`);
				// One cancellation per request: a cancelPromise holds a single abort handler.
				const childCancellations = [];
				const results = new Array(types.length);
				let startedCount = 0;
				let settledCount = 0;
				let isDecided = false;
				const decide = callback => {
					if (isDecided) {
						return;
					}
					isDecided = true;
					if (!promiseCancellation.isCancelled) {
						promiseCancellation.replaceHandler(null);
					}
					for (const childCancellation of childCancellations) {
						if (!childCancellation.isCancelled) {
							childCancellation.cancel();
						}
					}
					callback();
				};
				promiseCancellation.replaceHandler(() => decide(() => reject(cancelPromise.reason)));
				const startNext = () => {
					if (isDecided || startedCount === types.length) {
						return;
					}
					const index = startedCount++;
					const type = types[index];
					const requestCancellation = new cancelPromise();
					const staggerCancellation = new cancelPromise();
					childCancellations.push(requestCancellation, staggerCancellation);
					wait(staggerCancellation, backupStaggerDelay).then(startNext, () => {});
					const variantListUrl = urls.get(type);
					const attempt = variantListUrl.startsWith('http') ? this._openRaceSession(requestCancellation, type, variantListUrl) : Promise.reject(variantListUrl);
					attempt.then(session => {
						results[index] = { session };
						if (!session.endsWithAd) {
							decide(() => resolve(session));
						} else {
							log.logInfo(`[List] Backup player type ${type} has an ad`);
							startNext();
						}
					}, reasonValue => {
						results[index] = { reasonValue };
						if (typeof reasonValue === 'string') {
							log.logError(`[List] Backup player type ${type} failed. ${reasonValue}`);
							startNext();
						} else if (reasonValue !== cancelPromise.reason) {
							decide(() => reject(reasonValue));
						}
					}).then(() => {
						if (++settledCount === types.length) {
							decide(() => {
								const fallback = results.find(result => result.session);
								if (fallback) {
									resolve(fallback.session);
								} else {
									reject(results[0].reasonValue);
								}
							});
						}
					});
				};
				startNext();
			})).then(session => {
				const fallback = this._fallbackSession;
				this._fallbackSession = null;
				if (session.endsWithAd && fallback) {
					// A new session would only add its own preroll: wait out the ad of the one that played.
					log.logOk(`[List] Every backup player type has an ad, keeping ${fallback.optionList.playerType}`);
					this._hasSessionShownLive = true;
					return fallback;
				}
				log.logOk(`[List] Backup player type ${session.playerType} chosen in ${log.fixed(performance.now() - raceStart, 0)}ms${session.endsWithAd ? ', all types have ads' : ''}`);
				twitch.setBackupPlayerType(session.playerType);
				// If every type had an ad, racing again right away would only find fresh prerolls.
				session.optionList.wasRaced = true;
				return session;
			});
		}
		_openRaceSession(promiseCancellation, type, variantListUrl) {
			return super._openSession(promiseCancellation, type, variantListUrl).then(session => {
				const selectedOption = this.selectStreamVariant(session.optionList.options);
				return loader.loadText(promiseCancellation, selectedOption.absoluteSegmentListUrl, SEGMENT_LIST_LOAD_TIMEOUT, `segment list 1 ${type}`, false).then(segmentListText => {
					const segmentList = parseList(false, selectedOption.absoluteSegmentListUrl, segmentListText);
					return {
						optionList: session.optionList,
						playerType: type,
						selectedOption,
						segmentListText,
						endsWithAd: thisListEndsWithAd(segmentList)
					};
				});
			});
		}
		_segmentListUpdated(isShortenedInterval) {
			this._failureCount = 0;
			const isListEndingWithAd = thisListEndsWithAd(this.segmentList);
			if (!isListEndingWithAd) {
				this._hasRacedThisBackupAd = false;
				setAdFreeUnavailable(false);
			}
			if (!isListEndingWithAd && !this._hasSessionShownLive) {
				this._hasSessionShownLive = true;
				log.logOk(`[List] Backup playlist ${this.optionList.playerType} is live, session age ${log.fixed((performance.now() - this.optionList.loadedAt) / 1e3, 0)}s`);
			}
			if (!this._isActive) {
				if (performance.now() - this.optionList.loadedAt > backupSessionMaxAge) {
					// Renew while nothing depends on it, so the new session's preroll plays out unseen.
					log.logInfo('[List] Renewing backup playlist session');
					this.clearAll();
				}
				return backupWarmInterval;
			}
			if (isListEndingWithAd) {
				if (!this._hasSessionShownLive && !this._hasRacedThisBreak && !this.optionList.wasRaced) {
					// The background session is still in its own preroll: race all types right away
					// for one without an ad. The viewer is looking at a black screen.
					this.clearAll();
					return -Infinity;
				}
				if (this._hasSessionShownLive && !this._hasRacedThisBackupAd) {
					// The backup got its own ad in the middle of the break. Waiting for it would leave
					// the viewer with nothing, so look for another type without one right away.
					log.logOk(`[List] Backup playlist ${this.optionList.playerType} has its own ad, trying the other types`);
					this._hasRacedThisBackupAd = true;
					this._fallbackSession = {
						optionList: this.optionList,
						selectedOption: this.selectedOption
					};
					this.clearAll();
					return -Infinity;
				}
				// A session that has shown live video is kept: a new one would start with a
				// fresh preroll. Its ad will end. Every type was searched, so the viewer is told.
				log.logInfo(`[List] Waiting for the ad in backup playlist ${this.optionList.playerType} to end`);
				setAdFreeUnavailable(true);
				return adPlaylistUpdateInterval;
			}
			isShortenedInterval = enqueueSegments(this.optionList, this.segmentList, this.selectedOption) || isShortenedInterval;
			if (this.segmentList.isEndOfList) {
				throw LIST_ENDED;
			}
			return getSegmentListUpdateInterval(this.segmentList, isShortenedInterval);
		}
		_listNotUpdated(promiseCancellation, reasonText) {
			// Usually an expired or ended session: drop it and open a new one on the next poll.
			log.logError(`[List] List 1 not updated. ${reasonText}`);
			// Switching to the login is for good on this page and brings back account-tied ads, so
			// only refusals count (e.g. a subscriber-only stream), not network errors or timeouts,
			// and only while the stream is live: an offline channel fails too.
			if (/^Server returned code 40[13]\b/.test(reasonText) && _state === streamStartState && ++this._failureCount >= 2) {
				twitch.useLoginForBackup();
			}
			this.clearAll();
			this._update(promiseCancellation, this._isActive ? adPlaylistUpdateInterval : backupWarmInterval);
		}
	}
	const _listsWithAds = new updateListsWithAds();
	const _adFreeListsObj = new updateListsWithoutAds();
	let _state = stoppedState;
	let _isAdPlaying = false;
	// Every backup type had an ad during this break, so the ad is waited out instead of hidden.
	let _isAdFreeUnavailable = false;
	function setAdFreeUnavailable(isUnavailable) {
		if (_isAdFreeUnavailable !== isUnavailable) {
			_isAdFreeUnavailable = isUnavailable;
			log[isUnavailable ? 'logError' : 'logOk'](`[List] ${isUnavailable ? 'No ad-free stream found' : 'Ad-free stream available again'}`);
			events.sendEvent('list-ad-free-unavailable', isUnavailable);
		}
	}
	// When the main stream's ad break should end, on the stream's clock. A clip's ad tag leaves the
	// list while the break goes on, so the last known end is kept until the break is over.
	let _adBreakEndTimeMs = NaN;
	function sendAdRemaining(segmentList) {
		if (!Number.isNaN(segmentList.adEndTimeMs)) {
			_adBreakEndTimeMs = segmentList.adEndTimeMs;
		}
		// NaN when the list has no times: the viewer is then only told the ad will end.
		events.sendEvent('list-ad-remaining', Math.max((_adBreakEndTimeMs - segmentList.listEndTimeMs) / 1e3, 0));
	}
	let _optionListUpdateInterval = -1;
	let _sessionId = 1;
	function setAdState(isAdPlaying) {
		if (_isAdPlaying !== isAdPlaying) {
			_isAdPlaying = isAdPlaying;
			if (isAdPlaying) {
				_adFreeListsObj.activate();
				events.sendEvent('list-ad-start');
			} else {
				_adBreakEndTimeMs = NaN;
				_adFreeListsObj.deactivate();
				events.sendEvent('list-ad-end');
			}
		}
		if (!isAdPlaying) {
			twitch.sendAdTrackingData(null);
		}
	}
	let _addedStreamId;
	let _addedSessionId;
	let _addedVariantId;
	let _addedSequenceNumber;
	let _addedTimeMs;
	let _shouldAddGap;
	let _addedInitAddress;
	let _addedCodecString;
	let _addedFormat;
	function clearAddStats() {
		_addedStreamId = '';
		_addedSessionId = NaN;
		_addedVariantId = '';
		_addedSequenceNumber = -1;
		_addedTimeMs = -1;
		_shouldAddGap = false;
		_addedInitAddress = '';
		_addedCodecString = '';
		_addedFormat = '';
	}
	function getFmp4Info(initAddress, { codecString: codecs, resolution, frameRate }) {
		if (!initAddress) {
			return null;
		}
		return {
			initAddress,
			codecString: `video/mp4;codecs="${codecs}"`,
			// For the stats window, which cannot read these from fMP4 segments.
			resolution,
			frameRate,
			hasVideo: /avc1|avc3|hvc1|hev1|av01|vp09/i.test(codecs),
			hasAudio: /mp4a|ac-3|ec-3|opus|flac/i.test(codecs),
			needsInit: false
		};
	}
	clearAddStats();
	function enqueueSegments(newOptions, newSegments, selectedOption) {
		assert(!(_addedStreamId !== newOptions.streamId && _addedSessionId === newOptions.sessionId));
		if (newSegments.isChaos) {
			_shouldAddGap = true;
			stats.segmentsQueued(0, 0);
			return false;
		}
		let segmentsAddedCount = 0;
		let secondsAddedCount = 0;
		let addedSegmentIndex = newSegments.segments.length;
		let segmentsToAddCount = _addedStreamId !== newOptions.streamId ? 1 : 3;
		let secondsToAdd = settings.get('bufferSize');
		while (--addedSegmentIndex > 0) {
			if (!newSegments.segments[addedSegmentIndex].isAd && newSegments.segments[addedSegmentIndex].duration !== 0) {
				segmentsToAddCount--;
				secondsToAdd -= newSegments.segments[addedSegmentIndex].duration;
				if (segmentsToAddCount <= 0 && secondsToAdd <= 0) {
					break;
				}
			}
		}
		if (_addedStreamId !== newOptions.streamId) {
			log.logOk(`[List] Stream ID changed ${_addedStreamId} ==> ${newOptions.streamId}`);
			_addedTimeMs = -1;
			_shouldAddGap = true;
			for (let addedSegment; addedSegment = newSegments.segments[addedSegmentIndex]; addedSegmentIndex++) {
				enqueueSegment(addedSegment, newSegments.sequenceNumber + addedSegmentIndex);
			}
		} else if (_addedSessionId !== newOptions.sessionId) {
			log.logOk(`[List] Session ID changed ${_addedSessionId} ==> ${newOptions.sessionId}`);
			_shouldAddGap = true;
			for (let addedSegment; addedSegment = newSegments.segments[addedSegmentIndex]; addedSegmentIndex++) {
				if (addedSegment.time > _addedTimeMs) {
					enqueueSegment(addedSegment, newSegments.sequenceNumber + addedSegmentIndex);
				}
			}
		} else {
			if (_addedVariantId !== selectedOption.identifier) {
				log.logOk(`[List] Variant ID changed ${_addedVariantId} ==> ${selectedOption.identifier}`);
				_shouldAddGap = true;
			}
			for (let addedSegment; addedSegment = newSegments.segments[addedSegmentIndex]; addedSegmentIndex++) {
				if (newSegments.sequenceNumber + addedSegmentIndex > _addedSequenceNumber) {
					enqueueSegment(addedSegment, newSegments.sequenceNumber + addedSegmentIndex);
				}
			}
		}
		stats.segmentsQueued(segmentsAddedCount, secondsAddedCount);
		return segmentsAddedCount === 0;
		function enqueueSegment(segment, sequenceNumber) {
			startStream();
			if (segment.isAd) {
				log.logInfo(`[List] Not adding ad SequenceNumber=${sequenceNumber}`);
				return;
			}
			if (segment.duration === 0) {
				log.logError(`[List] Not adding segment SequenceNumber=${sequenceNumber} Time=${segment.time} Duration=0`);
				return;
			}
			if (_addedSessionId === newOptions.sessionId && _addedSequenceNumber + 1 < sequenceNumber) {
				log.logError(`[List] Skipped segments from ${_addedSequenceNumber + 1} to ${sequenceNumber - 1}`);
				stats.segmentsSkipped(sequenceNumber - _addedSequenceNumber - 1);
				_shouldAddGap = true;
			}
			const fmp4 = getFmp4Info(segment.initAddress, selectedOption);
			// The main and backup playlists can differ in container format (TS or fMP4).
			// Switching needs a new SourceBuffer, which a gap gives.
			const format = fmp4 ? 'fmp4' : 'ts';
			if (_addedFormat !== '' && _addedFormat !== format) {
				log.logOk(`[List] Container format changed ${_addedFormat} ==> ${format}`);
				_shouldAddGap = true;
			}
			_addedFormat = format;
			if (fmp4 !== null) {
				if (_addedCodecString !== '' && _addedCodecString !== fmp4.codecString) {
					log.logOk(`[List] Codecs changed ${_addedCodecString} ==> ${fmp4.codecString}`);
					_shouldAddGap = true;
				}
				// Same codecs but another init segment: append the new init to the existing buffer.
				fmp4.needsInit = _addedInitAddress !== fmp4.initAddress;
				// A new buffer always starts from a freshly downloaded init segment.
				const isNewBuffer = segment.isGap || _shouldAddGap;
				if (fmp4.needsInit || isNewBuffer) {
					loadFmp4Init(fmp4.initAddress, isNewBuffer);
				}
			}
			const addedObj = globalQueue.add(new segmentItem(processingAwaitingLoad, segment.address, segment.duration, segment.isGap || _shouldAddGap));
			addedObj.fmp4 = fmp4;
			_addedInitAddress = fmp4 ? fmp4.initAddress : '';
			_addedCodecString = fmp4 ? fmp4.codecString : '';
			log[addedObj.isGap ? 'logOk' : 'logInfo'](`[List] Segment added ${addedObj.number} SequenceNumber=${sequenceNumber} Time=${segment.time} Duration=${addedObj.duration} Gap=${addedObj.isGap}`);
			segmentsAddedCount++;
			secondsAddedCount += addedObj.duration;
			_addedStreamId = newOptions.streamId;
			_addedSessionId = newOptions.sessionId;
			_addedVariantId = selectedOption.identifier;
			_addedSequenceNumber = sequenceNumber;
			if (!Number.isNaN(segment.time)) {
				_addedTimeMs = segment.time;
			}
			_shouldAddGap = false;
		}
	}
	function getSegmentListUpdateInterval(segmentList, isShortenedInterval) {
		let segmentCount = 0, listDurationMs = 0;
		let averageSegmentDurationMs, minSegmentDuration = Infinity, maxSegmentDuration = -Infinity;
		for (const {isAd, duration} of segmentList.segments) {
			if (!isAd && duration > 0) {
				segmentCount++;
				listDurationMs += duration;
				minSegmentDuration = Math.min(minSegmentDuration, duration);
				maxSegmentDuration = Math.max(maxSegmentDuration, duration);
			}
		}
		if (segmentCount !== 0) {
			averageSegmentDurationMs = listDurationMs / segmentCount;
			log.logInfo(`[List] SegmentDurations=${log.fixed(minSegmentDuration, 2)}<${log.fixed(averageSegmentDurationMs, 2)}<${log.fixed(maxSegmentDuration, 2)} ListDuration=${log.fixed(listDurationMs, 1)} NotToLoad=${segmentList.segments.length - segmentCount}`);
		} else {
			averageSegmentDurationMs = minSegmentDuration = maxSegmentDuration = Math.max(segmentList.targetDuration / 3, 1);
			log.logError(`[List] Estimated segment duration ${log.fixed(averageSegmentDurationMs, 1)}`);
		}
		return isShortenedInterval ? averageSegmentDurationMs / 2 * 1e3 : averageSegmentDurationMs * 1e3 - 16;
	}
	function getVariantListUpdateInterval() {
		assert(_state === streamEndState);
		if (_optionListUpdateInterval === -1) {
			_optionListUpdateInterval = 1e3;
		} else {
			_optionListUpdateInterval = Math.min(_optionListUpdateInterval + 1e3, 3e4);
		}
		return _optionListUpdateInterval;
	}
	function startStream() {
		if (_state !== streamStartState) {
			_state = streamStartState;
			globalQueue.add(new segmentItem(processingLoaded, streamStartState));
			events.sendEvent('stream-variant-selected', [ _listsWithAds.optionList.options, _listsWithAds.selectedOption ]);
		}
		_adFreeListsObj.startWarm();
	}
	function endStream() {
		if (_state !== streamEndState) {
			_state = streamEndState;
			_optionListUpdateInterval = -1;
			globalQueue.add(new segmentItem(processingLoaded, streamEndState));
			events.sendEvent('stream-variant-selected', [ null, null ]);
		}
		_listsWithAds.clearAll();
		setAdState(false);
		_adFreeListsObj.stopInternal();
	}
	function setStreamVariant(selectedVariant) {
		if (_listsWithAds.optionList !== null) {
			_listsWithAds.saveStreamVariant(_listsWithAds.optionList.options[selectedVariant]);
			_listsWithAds.selectedOption = null;
			if (_state === streamStartState) {
				_listsWithAds.stopInternal();
				_listsWithAds.startInternal();
				if (!_isAdPlaying) {
					clearAddStats();
					globalQueue.add(new segmentItem(processingLoaded, variantChangeState));
					loader.loadNextSegment();
				}
			}
		}
	}
	function stop() {
		_state = stoppedState;
		_listsWithAds.stopInternal();
		clearAddStats();
		setAdState(false);
		_adFreeListsObj.stopInternal();
	}
	function start() {
		assert(_state === stoppedState);
		_listsWithAds.startInternal();
		// Open the backup session at the same time, so it is ready if the stream starts with an ad.
		_adFreeListsObj.startWarm();
	}
	return {
		start,
		stop,
		setStreamVariant
	};
}
