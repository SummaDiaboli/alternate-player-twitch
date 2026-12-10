import { wrapErrors } from '../shared/helpers.js';
import { log } from '../shared/log.js';
import { events } from './app.js';

export function createFocus() {
	let _state = getNewState();
	function getState() {
		return _state;
	}
	function getNewState() {
		const isShown = !document.hidden;
		const isActive = isShown && document.hasFocus();
		return {
			isShown,
			isActive
		};
	}
	const handleEvent = wrapErrors(event => {
		log.logInfo(`[Focus] Event ${event.type}, old state ${log.describe(_state)}`);
		setTimeout(updateState);
	});
	const updateState = wrapErrors(() => {
		const nextState = getNewState();
		if (_state.isShown !== nextState.isShown || _state.isActive !== nextState.isActive) {
			log.logOk(`[Focus] New state ${log.describe(nextState)}`);
			_state = nextState;
			events.sendEvent('focus-manager-state-changed', nextState);
		}
	});
	log.logInfo(`[Focus] Initial state ${log.describe(_state)}`);
	document.addEventListener('visibilitychange', handleEvent);
	window.addEventListener('focus', handleEvent);
	window.addEventListener('blur', handleEvent);
	return {
		getState
	};
}
