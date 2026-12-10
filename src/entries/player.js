// The player page: creates the player's modules, then starts playing the channel in the address.
import { controls, debug, events, variants, notification, playback, provide, split, stats, theme, twitch } from '../player/app.js';
import { createAudioDevices } from '../player/audioDevices.js';
import { createAutoHide } from '../player/autoHide.js';
import { getCurrentTab } from '../player/browser.js';
import { createChat } from '../player/chat.js';
import { createControls } from '../player/controls.js';
import { createConverter } from '../player/converter.js';
import { createDebug } from '../player/debug.js';
import { createDragger } from '../player/dragger.js';
import { createEvents } from '../player/events.js';
import { createFocus } from '../player/focus.js';
import { createFullscreen } from '../player/fullscreen.js';
import { finishWork } from '../player/lifecycle.js';
import { createLoader } from '../player/loader.js';
import { createMediaQuery } from '../player/mediaQuery.js';
import { createMenu } from '../player/menu.js';
import { createNews } from '../player/news.js';
import { createNotification } from '../player/notification.js';
import { createPictureInPicture } from '../player/pictureInPicture.js';
import { createPlayback } from '../player/playback.js';
import { createPulse } from '../player/pulse.js';
import { createScale } from '../player/scale.js';
import { createSplit } from '../player/split.js';
import { createStats } from '../player/stats.js';
import { createTheme } from '../player/theme.js';
import { createTrash } from '../player/trash.js';
import { createTwitch } from '../player/twitch.js';
import { createVariants } from '../player/variants.js';
import { createVolumeBoost } from '../player/volumeBoost.js';
import { createWindows } from '../player/windows.js';
import { assert, isNonEmptyString, isSplitChildSearch, parseChannelList, wrapErrors } from '../shared/helpers.js';
import { i18n } from '../shared/i18n.js';
import { log } from '../shared/log.js';
import { connectPlayerUi, settings } from '../shared/settings.js';
import { globalIsWorkFinished, setErrorReporter, takeRaidPausePending } from '../shared/state.js';

/** @typedef {import('../shared/types.js').RuntimeMessage} RuntimeMessage */

setErrorReporter({
	exceptionCaught: exception => debug.exceptionCaught(exception),
	finishAndShowMessage: messageCode => debug.finishAndShowMessage(messageCode)
});
provide({ debug: createDebug() });
provide({ events: createEvents() });
provide({ trash: createTrash() });
provide({ focus: createFocus() });
provide({ pulse: createPulse() });
provide({ stats: createStats() });
provide({ windows: createWindows() });
provide({ menu: createMenu() });
provide({ fullscreen: createFullscreen() });
provide({ pictureInPicture: createPictureInPicture() });
provide({ dragger: createDragger() });
provide({ autoHide: createAutoHide() });
provide({ mediaQuery: createMediaQuery() });
provide({ theme: createTheme() });
provide({ notification: createNotification() });
provide({ scale: createScale() });
provide({ news: createNews() });
provide({ split: createSplit() });
provide({ controls: createControls() });
provide({ chat: createChat() });
provide({ audioDevices: createAudioDevices() });
provide({ volumeBoost: createVolumeBoost() });
provide({ playback: createPlayback() });
provide({ variants: createVariants() });
provide({ converter: createConverter() });
provide({ loader: createLoader() });
provide({ twitch: createTwitch() });
connectPlayerUi({ events, notification });

wrapErrors(() => {
	function isChannelAlreadyOpen(channelName) {
		assert(isNonEmptyString(channelName));
		chrome.runtime.sendMessage(/** @type {RuntimeMessage} */ ({
			type: 'ThisChannelIsAlreadyOpen',
			channelName
		})).then(response => {
			if (response === true) {
				debug.finishAndShowMessage('J0211');
			}
		}).catch(() => {
			// No other player tab has this channel open: nothing answered.
		});
		chrome.runtime.onMessage.addListener(wrapErrors(/** @param {RuntimeMessage} message */ (message, _, replyCallback) => {
			if (message.type === 'ThisChannelIsAlreadyOpen') {
				log.logError(`[Launcher] Channel ${message.channelName} is open in another tab`);
				if (message.channelName === channelName) {
					replyCallback(true);
				}
			}
		}));
	}
	function handlePageUnload(event) {
		log.logOk(`[Launcher] window.on${event.type}`);
		finishWork(true);
	}
	const channelList = parseChannelList(new URLSearchParams(location.search.slice(1)).get('channel') || '');
	const channelName = (channelList[0] || 'channel').toLowerCase();
	const isSplitChild = isSplitChildSearch(location.search);
	const isSplitParent = !isSplitChild && channelList.length > 1;
	function startWork() {
		assert(!globalIsWorkFinished);
		log.logInfo(`[Launcher] Start of work ${performance.now().toFixed()}ms`);
		window.addEventListener('unload', handlePageUnload);
		const shouldStartPaused = !isSplitChild && takeRaidPausePending();
		controls.start();
		if (playback.start()) {
			if (shouldStartPaused) {
				log.logOk('[Launcher] Restoring paused playback after raid');
				controls.stopWatchingStream();
			} else {
				variants.start();
			}
		} else {
			controls.stopWatchingStream();
		}
		if (!isSplitChild) {
			split.start();
		}
		stats.start();
	}
	if (window.top !== window && !isSplitChild) {
		return;
	}
	if (navigator.userAgent.includes('Gecko/')) {
		debug.finishAndShowMessage('J0204');
	}
	if (!isSplitParent && !isSplitChild) {
		isChannelAlreadyOpen(channelName);
	}
	Promise.all([ settings.restore(), getCurrentTab() ])
		.then(() => i18n.prepare(settings.get('interfaceLanguage')))
		.then(() => {
			if (isSplitParent || isSplitChild) {
				settings.startSync(names => events.sendEvent('settings-synced', names));
			}
			if (isSplitParent) {
				theme.start();
				split.startParent(channelList);
				return;
			}
			if (isSplitChild) {
				split.startChild(() => {
					playback.applyVolume();
					controls.updateVolume();
				});
			}
			return twitch.startInternal(channelName).then(startWork);
		})
		.catch(debug.exceptionCaught);
})();