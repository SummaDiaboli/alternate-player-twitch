// Twitch's HLS playlists: the variant list (one entry per quality) and each variant's segment list.
import { assert, convertExceptionToString, isNonEmptyString } from '../shared/helpers.js';
import { i18n } from '../shared/i18n.js';
import { log } from '../shared/log.js';
import { getMessageText } from '../shared/messages.js';
import { twitch, debug, setGlobalExactTimeMs } from './app.js';
import { ResolveRelativeUrl } from './utils.js';

// A line the parser refuses; the whole list then fails to parse.
const LINE_REJECTED = 'Line rejected';

export function parseList(isOptionList, absoluteListUrl, parsedList) {
	const MAX_SUPPORTED_HLS_VERSION = 7;
	if (parsedList.includes('shelblock.proxy')) {
		debug.finishAndShowMessage('J0220');
	}
	if (!parsedList.startsWith('#EXTM3U')) {
		throw `Loaded something that is not a list, length ${parsedList.length}\n${parsedList}`;
	}
	let versionNumber = 1;
	let mapRenditionGroups, options, newOption, streamId, watchTrackingUrl;
	let targetDuration, sequenceNumber, isEndOfList, adSegmentCount, adType, clipCount, clipNumber, clipDuration, adToken, clipId1, clipId2, clipId3, clipId4, clipId5, clipId6, quarterNumber, segments, newSegment, initialization;
	let isGap, time, programDateTimeMs, listEndTimeMs, adEndTimeMs;
	if (isOptionList) {
		mapRenditionGroups = new Map();
		options = [];
		newOption = null;
		streamId = '';
		watchTrackingUrl = '';
	} else {
		targetDuration = -1;
		sequenceNumber = 0;
		isEndOfList = false;
		adSegmentCount = 0;
		adType = '';
		segments = [];
		newSegment = null;
		initialization = null;
		isGap = false;
		time = NaN;
		programDateTimeMs = NaN;
		listEndTimeMs = NaN;
		adEndTimeMs = NaN;
	}
	const tagOrUrl = /^#EXT([^:\r\n]+)(?::(.*))?$|^[^#\r\n].*$/gm;
	tagOrUrl.lastIndex = 7;
	for (let tagOrUrlList; tagOrUrlList = tagOrUrl.exec(parsedList); ) {
		const [address, tagName = '', tagValue = ''] = tagOrUrlList;
		try {
			switch (tagName) {
			  case '':
				if (isOptionList) {
					assert(newOption !== null);
					newOption.absoluteSegmentListUrl = ResolveRelativeUrl(address, absoluteListUrl);
					options.push(newOption);
					newOption = null;
				} else {
					rejectLine(newSegment !== null);
					newSegment.address = ResolveRelativeUrl(address, absoluteListUrl);
					newSegment.initAddress = initialization ? initialization.address : '';
					newSegment.isGap = isGap;
					segments.push(newSegment);
					isGap = false;
					adSegmentCount += Boolean(newSegment.isAd);
					newSegment = null;
				}
				break;

			  case 'INF':
				{
					assert(!isOptionList);
					assert(targetDuration !== -1);
					assert(newSegment === null);
					newSegment = Object.create(null);
					const {duration, segmentName} = parseEXTINF(tagValue);
					newSegment.duration = duration;
					newSegment.isAd = twitch.isAdSegment(segmentName);
					if (newSegment.isAd) {
						time = NaN;
					}
					newSegment.time = time;
					time++;
					// Where the newest segment ends on the stream's clock: from the last time tag on.
					listEndTimeMs = (Number.isNaN(programDateTimeMs) ? listEndTimeMs : programDateTimeMs) + Math.max(duration, 0) * 1e3;
					programDateTimeMs = NaN;
					if (newSegment.duration < 0) {
						log.logError(`[List] Segment ${sequenceNumber + segments.length} has negative duration ${tagValue}`);
						newSegment.duration = 0;
					}
					if (Math.round(newSegment.duration) > targetDuration) {
						log.logError(`[List] Segment ${sequenceNumber + segments.length} duration exceeds target duration by ${newSegment.duration - targetDuration}s`);
						if (newSegment.duration > targetDuration * 3) {
							newSegment.duration = 0;
						}
					}
					break;
				}

			  case '-X-DISCONTINUITY':
				assert(!isOptionList);
				assert(!tagValue);
				isGap = true;
				break;

			  case '-X-PROGRAM-DATE-TIME':
				assert(!isOptionList);
				programDateTimeMs = Date.parse(tagValue);
				break;

			  case '-X-KEY':
				assert(!isOptionList);
				debug.finishAndShowMessage('J0219', 'J0731', twitch.getChannelUrl(true));
				break;

			  case '-X-MAP':
				{
					assert(!isOptionList);
					const mapAttributes = parseAttributeList(tagValue);
					assert(!mapAttributes.has('BYTERANGE'));
					const initUrl = mapAttributes.get('URI');
					assert(isNonEmptyString(initUrl));
					initialization = {
						address: ResolveRelativeUrl(initUrl, absoluteListUrl)
					};
					break;
				}

			  case '-X-BYTERANGE':
			  case '-X-GAP':
				assert(false);
				break;

			  case '-X-TARGETDURATION':
				assert(!isOptionList);
				assert(targetDuration === -1);
				targetDuration = parsePositiveInteger(tagValue);
				assert(targetDuration > 0 && targetDuration < 60);
				break;

			  case '-X-MEDIA-SEQUENCE':
				assert(!isOptionList);
				assert(sequenceNumber === 0);
				sequenceNumber = parsePositiveInteger(tagValue);
				break;

			  case '-X-ENDLIST':
				assert(!isOptionList);
				assert(!tagValue);
				isEndOfList = true;
				break;

			  case '-X-DISCONTINUITY-SEQUENCE':
				assert(!isOptionList);
				break;

			  case '-X-PLAYLIST-TYPE':
			  case '-X-I-FRAMES-ONLY':
				assert(false);
				break;

			  case '-X-TWITCH-LIVE-SEQUENCE':
				assert(!isOptionList);
				time = parsePositiveInteger(tagValue);
				break;

			  case '-X-DATERANGE':
				{
					assert(!isOptionList);
					const attributes = parseAttributeList(tagValue);
					try {
						switch (attributes.get('CLASS')) {
						  case 'twitch-stitched-ad':
							adType = attributes.get('X-TV-TWITCH-AD-ROLL-TYPE');
							clipCount = parsePositiveInteger(attributes.get('X-TV-TWITCH-AD-POD-LENGTH'));
							clipNumber = parsePositiveInteger(attributes.get('X-TV-TWITCH-AD-POD-POSITION'));
							clipDuration = parsePositiveNumber(attributes.get('DURATION') || '0');
							adToken = attributes.get('X-TV-TWITCH-AD-RADS-TOKEN') || '';
							clipId1 = attributes.get('X-TV-TWITCH-AD-ADVERTISER-ID') || '';
							clipId2 = attributes.get('X-TV-TWITCH-AD-CREATIVE-ID') || '';
							clipId3 = attributes.get('X-TV-TWITCH-AD-LINE-ITEM-ID') || '';
							clipId4 = attributes.get('X-TV-TWITCH-AD-ORDER-ID') || '';
							clipId5 = attributes.get('X-TV-TWITCH-AD-AD-SESSION-ID') || '';
							clipId6 = attributes.get('X-TV-TWITCH-AD-AD-FORMAT') || '';
							assert(adType);
							adEndTimeMs = getAdBreakEndTimeMs(attributes, clipCount, clipNumber, clipDuration, adEndTimeMs);
						}
					} catch (exception) {
						adType = '';
						log.logError(`[List] Ad parsing error: ${tagValue}`);
					}
					break;
				}

			  case '-X-MEDIA':
				{
					assert(isOptionList);
					const attributes = parseAttributeList(tagValue);
					const typeName = attributes.get('TYPE');
					assert(typeName);
					assert(typeName !== 'VIDEO' && typeName !== 'AUDIO' || !attributes.has('URI'));
					if (typeName === 'VIDEO') {
						const groupName = attributes.get('GROUP-ID');
						const name = attributes.get('NAME');
						assert(groupName && name);
						assert(!mapRenditionGroups.has(groupName));
						mapRenditionGroups.set(groupName, name);
					} else {
						log.logError(`[List] Found #EXT-X-MEDIA TYPE=${typeName}`);
					}
					break;
				}

			  case '-X-STREAM-INF':
				{
					assert(isOptionList);
					assert(newOption === null);
					newOption = Object.create(null);
					const attributes = parseAttributeList(tagValue);
					newOption.bitrateKbps = parsePositiveInteger(attributes.get('BANDWIDTH'));
					assert(!attributes.has('AUDIO') && !attributes.has('SUBTITLES') && !attributes.has('CLOSED-CAPTIONS'));
					newOption.identifier = attributes.get('VIDEO') || '';
					newOption.codecString = attributes.get('CODECS') || '';
					const resolution = /^\d+x(\d+)$/.exec(attributes.get('RESOLUTION') || '');
					newOption.height = resolution ? Number(resolution[1]) : 0;
					newOption.resolution = resolution ? resolution[0] : '';
					newOption.frameRate = Number(attributes.get('FRAME-RATE')) || 0;
					break;
				}

			  case '-X-I-FRAME-STREAM-INF':
			  case '-X-SESSION-DATA':
			  case '-X-SESSION-KEY':
				assert(isOptionList);
				break;

			  case '-X-TWITCH-INFO':
				{
					assert(isOptionList);
					const attributes = parseAttributeList(tagValue);
					const seconds = parsePositiveNumber(attributes.get('SERVER-TIME'));
					assert(seconds > 1531267200 && seconds < 1846886400);
					const milliseconds = seconds * 1e3 + 50;
					setGlobalExactTimeMs(milliseconds - performance.now());
					const timeDesync = milliseconds - Date.now();
					streamId = attributes.get('BROADCAST-ID');
					assert(streamId);
					try {
						const address = atob(attributes.get('C'));
						assert(address.startsWith('https://'));
						watchTrackingUrl = address;
					} catch (exception) {
						log.logError(`[List] Failed to parse view-tracking URL: ${exception}`);
					}
					log[Math.abs(timeDesync) > 5e3 ? 'logError' : 'logOk'](`[List] TimeDesync=${timeDesync}ms StreamId=${streamId}`);
					break;
				}

			  case '-X-VERSION':
				assert(versionNumber === 1);
				versionNumber = parsePositiveInteger(tagValue);
				assert(versionNumber >= 2 && versionNumber <= MAX_SUPPORTED_HLS_VERSION);
				break;

			  case '-X-START':
				log.logError(`[List] Found #EXT-X-START=${tagValue}`);
				break;

			  case 'M3U':
			  case '-X-DEFINE':
				assert(false);
			}
		} catch (exception) {
			if (exception instanceof Error && exception.message === LINE_REJECTED) {
				throw `List line parsing error:\n${convertExceptionToString(exception)}\n${address}`;
			}
		}
	}
	if (isOptionList) {
		assert(newOption === null);
		for (const option of options) {
			if (option.identifier) {
				assert(mapRenditionGroups.has(option.identifier));
				option.title = mapRenditionGroups.get(option.identifier);
			} else {
				option.identifier = `CoolCmd${option.bitrateKbps}`;
				option.title = `${i18n.formatNumber(option.bitrateKbps / 1e6, 1)} ${getMessageText('J0114')}`;
			}
		}
		log.logInfo(`[List] Variant count in list: ${options.length}`);
		return {
			streamId,
			watchTrackingUrl,
			options
		};
	} else {
		assert(newSegment === null);
		assert(targetDuration !== -1);
		const segmentList = {
			targetDuration,
			sequenceNumber,
			isEndOfList,
			isChaos: false,
			adSegmentCount,
			adType,
			clipCount,
			clipNumber,
			clipDuration,
			adToken,
			// On the stream's clock: when the ad break should end, and where this list ends. NaN if unknown.
			adEndTimeMs,
			listEndTimeMs,
			clipId1,
			clipId2,
			clipId3,
			clipId4,
			clipId5,
			clipId6,
			segments,
			initialization,
			isFMP4: initialization !== null
		};
		log.logInfo(`[List] Parsed segment list TargetDuration=${targetDuration} SequenceNumber=${sequenceNumber} EndOfList=${isEndOfList} SegmentCount=${segments.length} AdSegments=${adSegmentCount}`);
		if (adType) {
			log.logOk(`[List] Ad found AdType=${adType} AdToken=${adToken.slice(-10)} Clips=${clipCount} ClipNumber=${clipNumber} ClipDuration=${clipDuration} QuarterNumber=${quarterNumber} EndsWithAd=${thisListEndsWithAd(segmentList)}`);
		}
		return segmentList;
	}
}
// This clip's end, plus the clips left in the break at the break's average clip length (or this
// clip's, when the break's length is missing). Clip positions count from 0.
function getAdBreakEndTimeMs(attributes, clipCount, clipNumber, clipDuration, previousEndMs) {
	const startMs = Date.parse(attributes.get('START-DATE') || '');
	if (Number.isNaN(startMs)) {
		return previousEndMs;
	}
	const breakDuration = parseFloat(attributes.get('X-TV-TWITCH-AD-POD-FILLED-DURATION') || '');
	const averageClipDuration = breakDuration > 0 && clipCount > 0 ? breakDuration / clipCount : clipDuration;
	const endMs = startMs + (clipDuration + Math.max(clipCount - clipNumber - 1, 0) * averageClipDuration) * 1e3;
	return Number.isNaN(previousEndMs) ? endMs : Math.max(previousEndMs, endMs);
}
function rejectLine(conditionValue) {
	if (!conditionValue) {
		throw new Error(LINE_REJECTED);
	}
}
export function parseAttributeList(sourceText) {
	const attributes = new Map();
	const attribute = /([A-Z0-9-]+)=(?:"([^"]*)"|([^",]+))(?:,|$)/g;
	while (attribute.lastIndex !== sourceText.length) {
		const {lastIndex} = attribute;
		const attributeString = attribute.exec(sourceText);
		assert(attributeString.index === lastIndex);
		assert(!attributes.has(attributeString[1]));
		attributes.set(attributeString[1], attributeString[3] || attributeString[2]);
	}
	return attributes;
}
function parsePositiveInteger(sourceText) {
	const resultNumber = parseFloat(sourceText);
	assert(Number.isSafeInteger(resultNumber) && resultNumber >= 0);
	return resultNumber;
}
function parsePositiveNumber(sourceText) {
	const resultNumber = parseFloat(sourceText);
	assert(Number.isFinite(resultNumber) && resultNumber >= 0);
	return resultNumber;
}
function parseAnyNumber(sourceText) {
	const resultNumber = parseFloat(sourceText);
	assert(Number.isFinite(resultNumber));
	return resultNumber;
}
export function parseEXTINF(sourceText) {
	let commaPosition = sourceText.indexOf(',');
	if (commaPosition === -1) {
		commaPosition = sourceText.length;
	}
	return {
		duration: parseAnyNumber(sourceText.slice(0, commaPosition)),
		segmentName: sourceText.slice(commaPosition + 1)
	};
}
export function thisListEndsWithAd(list) {
	return list !== null && list.segments.length !== 0 && list.segments[list.segments.length - 1].isAd;
}
