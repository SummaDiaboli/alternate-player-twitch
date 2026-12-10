// @ts-nocheck: checked after the module split.
import { isMobileDevice, isObject, placeholder } from '../shared/helpers.js';
import { log } from '../shared/log.js';

export function createTrash() {
	class dumpsterInMessageChannel {
		constructor() {
			this._messageChannel = null;
		}
		discard(junkValue) {
			if (isObject(junkValue)) {
				const junkBuffer = junkValue.buffer ? junkValue.buffer : junkValue;
				if (junkBuffer.byteLength) {
					log.logInfo(`[Trash] Discarding ${junkBuffer.byteLength} bytes`);
					if (this._messageChannel === null) {
						this._messageChannel = new MessageChannel();
						this._messageChannel.port2.close();
					}
					this._messageChannel.port1.postMessage(junkBuffer, [ junkBuffer ]);
				}
			}
		}
		burn() {}
	}
	if (isMobileDevice()) {
		return {
			discard: placeholder,
			burn: placeholder
		};
	}
	return new dumpsterInMessageChannel();
}
