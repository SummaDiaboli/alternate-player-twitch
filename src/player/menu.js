// @ts-nocheck: checked after the module split.
import { element } from '../shared/helpers.js';
import { events, windowModule } from './app.js';

export function createMenu() {
	function setItemAvailability(item, isAvailable) {
		element(item).tabIndex = isAvailable ? 0 : -1;
	}
	element('eye').addEventListener('contextmenu', event => {
		event.preventDefault();
		windowModule.toggle('main-menu');
	});
	events.addHandler('control-left-click', event => {
		if (event.target.classList.contains('menu-item')) {
			windowModule.close(false);
		}
	});
	return {
		setItemAvailability
	};
}
