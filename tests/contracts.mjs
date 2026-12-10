// Behavioral contracts used by the tests. Values here describe behavior, not
// the spelling of internal identifiers, so they can be updated layer by layer
// as the migration progresses.

import { readdirSync } from 'node:fs';
import path from 'node:path';

export const SHARED_RUNTIME_JS = [
	'src/shared/storage.js',
	'src/shared/chatThemeStore.js',
	'src/shared/messages.js',
	'src/shared/state.js',
	'src/shared/helpers.js',
	'src/shared/log.js',
	'src/shared/i18n.js',
	'src/shared/settings.js'
];

export const PLAYER_ENTRY_JS = 'src/entries/player.js';

// The player page's ES modules: every file under src/player, which the entry imports.
export const PLAYER_MODULES_JS = readdirSync('src/player', { recursive: true }).filter(file => file.endsWith('.js')).map(file => `src/player/${file.split(path.sep).join('/')}`).sort();

export const PLAYER_RUNTIME_JS = [ ...SHARED_RUNTIME_JS, ...PLAYER_MODULES_JS ];

export const CONTENT_ENTRY_JS = 'src/entries/content.js';
export const BACKGROUND_ENTRY_JS = 'src/entries/background.js';
export const AUTOCLAIM_ENTRY_JS = 'src/entries/autoclaim.js';
export const GQLTOKEN_ENTRY_JS = 'src/entries/gqltoken.js';
export const CONTENT_MAIN_JS = 'src/entries/content-main.js';

export const CONTENT_RUNTIME_JS = [
	...SHARED_RUNTIME_JS,
	'src/content/pageState.js',
	'src/content/chatTheme.js',
	'src/content/navigation.js',
	'src/content/raid.js'
];

// Every script under src, found on disk so a new file cannot be missed by the checks that use this.
export const FIRST_PARTY_JS = readdirSync('src', { recursive: true })
	.map(file => `src/${file.split(path.sep).join('/')}`)
	.filter(file => file.endsWith('.js'))
	.sort();

// Files that are classic scripts: Chrome runs content scripts and gqltoken.js (in Twitch's own page) only that way.
// Every other first-party script is an ES module.
export const CLASSIC_JS = [ CONTENT_ENTRY_JS, AUTOCLAIM_ENTRY_JS, GQLTOKEN_ENTRY_JS ];

export const MODULE_JS = FIRST_PARTY_JS.filter(file => !CLASSIC_JS.includes(file));

export const LOCALES = ['en', 'ru', 'fr', 'es', 'de'];

export const AUDIO_DEVICE_PERMISSION = 'contentSettings';

export const INTERFACE_LANGUAGE_SETTING = 'interfaceLanguage';

export const INTERFACE_LANGUAGE_VALUES = ['auto', ...LOCALES];

export const INTERFACE_LANGUAGE_KEYS = {
	label: 'F1593',
	browserDefault: 'F1594',
	tooltip: 'A1022'
};

export const SETTING_API = [
	'restore',
	'reset',
	'exportSettings',
	'importSettings',
	'get',
	'set',
	'flushChanges',
	'getSettingParam',
	'setupPresetLists',
	'getReportData',
	'startSync'
];

// Stable logical names mapped to the current source/storage key.
// Layer 3 and Layer 5 update the values only.
export const SETTING_KEYS = {
	version: 'settingsVersion',
	followRaids: 'followRaids',
	volume: 'volume2',
	volumeBoostEnabled: 'volumeBoostEnabled',
	chatState: 'chatState',
	bufferSize: 'bufferSize',
	interfaceLanguage: INTERFACE_LANGUAGE_SETTING,
	splitColumnRatio: 'splitColumnRatio',
	splitRowRatio: 'splitRowRatio',
	splitChatPanelWidth: 'splitChatPanelWidth'
};

export const SETTING_DEFAULTS = {
	followRaids: false,
	volumeBoostEnabled: false,
	volume: 50,
	chatState: 0,
	interfaceLanguage: 'auto',
	splitColumnRatio: .5,
	splitRowRatio: .5,
	splitChatPanelWidth: 340
};

export const EXPECTED_SETTINGS_VERSION = 3;

export const TEST_EVENT = 'tw5-raid';

// Runtime message types, sent in the message's `type` field. Senders and listeners
// always ship together in one extension version.
export const MESSAGE_PROTOCOL = {
	raid: 'Raid',
	chatChannel: 'ChatChannel',
	insertThirdParty: 'InsertThirdPartyExtensions',
	alreadyOpen: 'ThisChannelIsAlreadyOpen'
};

// The generated worker still emits the version-2 log severity names. Player
// accepts both the English log methods and these legacy wire values.
export const WORKER_LOG_PROTOCOL = {
	info: 'logInfo',
	ok: 'logOk',
	error: 'logError'
};

export const LEGACY_WORKER_LOG_PROTOCOL = {
	info: 'Вот',
	ok: 'Окак',
	error: 'Ой'
};

// worker/worker.js is generated and unchanged. These are its wire field names.
// Keys are player names; values are worker names.
export const WORKER_SEGMENT_FIELDS = {
	dataValue: 'пДанные',
	isGap: 'лРазрыв',
	number: 'чНомер',
	duration: 'чДлительность'
};

// Keys are worker names; values are player names.
export const WORKER_DATA_FIELDS = {
	чПреобразованЗа: 'conversionTime',
	лЗабраковано: 'isRejected',
	лПотериВидео: 'hasVideoLoss',
	лПотериЗвука: 'hasAudioLoss',
	чМинДлительностьВидеоСемпла: 'minVideoSampleDuration',
	чМаксДлительностьВидеоСемпла: 'maxVideoSampleDurationMs',
	чСредняяДлительностьВидеоСемпла: 'avgVideoSampleDuration',
	чБитрейтЗвука: 'audioBitrate',
	чПозицияКодирования: 'encodePositionMs',
	чПозицияТрансляции: 'streamPosition',
	чВремяКодирования: 'encodingTime',
	мбМедиасегмент: 'mediaSegmentData',
	лЕстьВидео: 'hasVideo',
	лЕстьЗвук: 'hasAudio',
	мбСегментИнициализации: 'isInitSegment',
	сКодеки: 'codecString',
	чЧастотаКадров: 'frameRate',
	чДиапазон: 'range',
	лЧересстрочное: 'isInterlaced'
};

export const PLAYER_URL_PREFIX = 'chrome-extension://test/player.html?channel=';
