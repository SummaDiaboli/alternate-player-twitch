// The player's modules, created once by src/entries/player.js. Every module imports the ones it uses from
// here: the imports are live, so a module can use one created after it, as long as it does so after startup.
// Tests hand in their own versions with provide().

export let debug = null;
export let events = null;
export let trash = null;
export let focus = null;
export let pulse = null;
export let stats = null;
export let windows = null;
export let menu = null;
export let fullscreen = null;
export let pictureInPicture = null;
export let dragger = null;
export let autoHide = null;
export let mediaQuery = null;
export let theme = null;
export let notification = null;
export let scale = null;
export let news = null;
export let split = null;
export let controls = null;
export let chat = null;
export let audioDevices = null;
export let volumeBoost = null;
export let playback = null;
export let variants = null;
export let converter = null;
export let loader = null;
export let twitch = null;

// The difference between the stream's clock and performance.now(), learnt from the playlist.
export let globalExactTimeMs = NaN;

export function setGlobalExactTimeMs(milliseconds) {
	globalExactTimeMs = milliseconds;
}

/**
 * Sets the given modules, by name.
 * @param {Record<string, any>} modules
 */
export function provide(modules) {
	for (const [ name, value ] of Object.entries(modules)) {
		switch (name) {
		  case 'debug': debug = value; break;
		  case 'events': events = value; break;
		  case 'trash': trash = value; break;
		  case 'focus': focus = value; break;
		  case 'pulse': pulse = value; break;
		  case 'stats': stats = value; break;
		  case 'windows': windows = value; break;
		  case 'menu': menu = value; break;
		  case 'fullscreen': fullscreen = value; break;
		  case 'pictureInPicture': pictureInPicture = value; break;
		  case 'dragger': dragger = value; break;
		  case 'autoHide': autoHide = value; break;
		  case 'mediaQuery': mediaQuery = value; break;
		  case 'theme': theme = value; break;
		  case 'notification': notification = value; break;
		  case 'scale': scale = value; break;
		  case 'news': news = value; break;
		  case 'split': split = value; break;
		  case 'controls': controls = value; break;
		  case 'chat': chat = value; break;
		  case 'audioDevices': audioDevices = value; break;
		  case 'volumeBoost': volumeBoost = value; break;
		  case 'playback': playback = value; break;
		  case 'variants': variants = value; break;
		  case 'converter': converter = value; break;
		  case 'loader': loader = value; break;
		  case 'twitch': twitch = value; break;
		  case 'globalExactTimeMs': globalExactTimeMs = value; break;
		  default: throw new Error(`Unknown module ${name}`);
		}
	}
}

/** The names provide() accepts. */
export const moduleNames = [
	'debug', 'events', 'trash', 'focus', 'pulse', 'stats', 'windows', 'menu',
	'fullscreen', 'pictureInPicture', 'dragger', 'autoHide', 'mediaQuery', 'theme',
	'notification', 'scale', 'news', 'split', 'controls', 'chat', 'audioDevices',
	'volumeBoost', 'playback', 'variants', 'converter', 'loader', 'twitch', 'globalExactTimeMs'
];
