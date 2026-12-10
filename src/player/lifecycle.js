// Stopping the player's work, on an error or when the page closes.
import { log } from '../shared/log.js';
import { setWorkFinished } from '../shared/state.js';
import { converter, playback, trash } from './app.js';

export function finishWork(isFast) {
	try {
		setWorkFinished();
		log.logOk('[Launcher] Finishing work');
		window.stop();
		if (!isFast) {
			converter.stop();
			playback.stop();
			trash.burn();
		}
		log.logOk('[Launcher] Work finished');
	} catch (_) {}
}
