import { element } from '../shared/helpers.js';
import { events, windows } from './app.js';

export function createMenu() {
	function setItemAvailability(item, isAvailable) {
		element(item).tabIndex = isAvailable ? 0 : -1;
	}
	element('eye').addEventListener('contextmenu', event => {
		event.preventDefault();
		windows.toggle('main-menu');
	});
	events.addHandler('control-left-click', event => {
		if (event.target.classList.contains('menu-item')) {
			windows.close(false);
		}
	});
	return {
		setItemAvailability
	};
}
