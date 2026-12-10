// @ts-nocheck: checked after the module split.
// Stopping the player's work, on an error or when the page closes.
import { converterModule, player, trashModule } from './app.js';

export function finishWork(isFast) {
	try {
		globalIsWorkFinished = true;
		log.logOk('[Launcher] Finishing work');
		window.stop();
		if (!isFast) {
			converterModule.stop();
			player.stop();
			trashModule.burn();
		}
		log.logOk('[Launcher] Work finished');
	} catch (_) {}
}
