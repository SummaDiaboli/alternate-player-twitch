// The player's modules, created once by src/entries/player.js. Every module imports the ones it uses from
// here: the imports are live, so a module can use one created after it, as long as it does so after startup.
// Tests hand in their own versions with provide().

export let debug = null;
export let events = null;
export let trashModule = null;
export let magicianModule = null;
export let pulseModule = null;
export let stats = null;
export let windowModule = null;
export let menu = null;
export let fullscreenMode = null;
export let pictureInPictureModule = null;
export let draggerModule = null;
export let autoHide = null;
export let mediaQuery = null;
export let themeModule = null;
export let notification = null;
export let scale = null;
export let newsModule = null;
export let splitModule = null;
export let control = null;
export let chat = null;
export let audioDeviceModule = null;
export let volumeBoostModule = null;
export let player = null;
export let listModule = null;
export let converterModule = null;
export let loader = null;
export let Twitch = null;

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
		  case 'trashModule': trashModule = value; break;
		  case 'magicianModule': magicianModule = value; break;
		  case 'pulseModule': pulseModule = value; break;
		  case 'stats': stats = value; break;
		  case 'windowModule': windowModule = value; break;
		  case 'menu': menu = value; break;
		  case 'fullscreenMode': fullscreenMode = value; break;
		  case 'pictureInPictureModule': pictureInPictureModule = value; break;
		  case 'draggerModule': draggerModule = value; break;
		  case 'autoHide': autoHide = value; break;
		  case 'mediaQuery': mediaQuery = value; break;
		  case 'themeModule': themeModule = value; break;
		  case 'notification': notification = value; break;
		  case 'scale': scale = value; break;
		  case 'newsModule': newsModule = value; break;
		  case 'splitModule': splitModule = value; break;
		  case 'control': control = value; break;
		  case 'chat': chat = value; break;
		  case 'audioDeviceModule': audioDeviceModule = value; break;
		  case 'volumeBoostModule': volumeBoostModule = value; break;
		  case 'player': player = value; break;
		  case 'listModule': listModule = value; break;
		  case 'converterModule': converterModule = value; break;
		  case 'loader': loader = value; break;
		  case 'Twitch': Twitch = value; break;
		  case 'globalExactTimeMs': globalExactTimeMs = value; break;
		  default: throw new Error(`Unknown module ${name}`);
		}
	}
}

/** The names provide() accepts. */
export const moduleNames = [
	'debug', 'events', 'trashModule', 'magicianModule', 'pulseModule', 'stats', 'windowModule', 'menu',
	'fullscreenMode', 'pictureInPictureModule', 'draggerModule', 'autoHide', 'mediaQuery', 'themeModule',
	'notification', 'scale', 'newsModule', 'splitModule', 'control', 'chat', 'audioDeviceModule',
	'volumeBoostModule', 'player', 'listModule', 'converterModule', 'loader', 'Twitch', 'globalExactTimeMs'
];
