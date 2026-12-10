// The content script's work on Twitch pages, loaded by src/entries/content.js.
import { createChatTheme } from '../content/chatTheme.js';
import { createNavigation } from '../content/navigation.js';
import { createPageState } from '../content/pageState.js';
import { createRaid } from '../content/raid.js';
import { wrapErrors } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { globalIsWorkFinished, setErrorReporter, setWorkFinished } from '../shared/state.js';

const debug = {
	finishAndShowMessage: finishWork2,
	exceptionCaught: finishWork2
};

setErrorReporter(debug);

function finishWork2(errorOrMessageCode) {
	if (!globalIsWorkFinished) {
		console.error(errorOrMessageCode);
		try {
			setWorkFinished();
			log.logOk('[content.js] Work finished');
		} catch (_) {}
	}
	throw void 0;
}

wrapErrors(() => {
	log.logOk(`[content.js] Started ${performance.now().toFixed()}ms ${location.href}`);
	const pageState = createPageState();
	const chatTheme = createChatTheme();
	const navigation = createNavigation(pageState);
	const raid = createRaid(pageState);

	if (pageState.parseAddress(location).page === 'CHANNEL_CHAT') {
		raid.start();
		// The player's chat follows the saved theme and saves switches made in it.
		chatTheme.start();
		return;
	}
	chatTheme.start();
	navigation.start();
})();
