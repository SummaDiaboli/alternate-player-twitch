// The split view's dividers: between the stream columns and rows, beside the chat, and on the edge of
// the focus layout's strip. Each is dragged, moved with arrow keys, and reset by Home or a double-click.
import { draggerModule, events } from '../app.js';
import { settings } from '../../shared/settings.js';

/**
 * @typedef {object} ResizerOptions
 * @property {string} id The element id, also its drag handle name.
 * @property {string} className
 * @property {string} title The tooltip and label; '' for none.
 * @property {'horizontal' | 'vertical'} orientation
 * @property {Record<string, string>} attributes Further attributes, such as aria-valuemin.
 * @property {import('../../shared/settings.js').SettingKey} settingName Where the size is saved.
 * @property {number} defaultValue
 * @property {(value: number) => number} clamp Keeps a size within its limits.
 * @property {(value: number) => void} apply Shows a size on the page.
 * @property {() => 'x' | 'y'} getAxis The pointer movement that resizes.
 * @property {1 | -1} direction -1 when moving right or down makes it smaller.
 * @property {(value: number) => { value: number, size: number }} getDragStart The size a drag starts from,
 *   and the pixels one unit of it takes.
 * @property {() => [ string, string ]} getKeys The keys that make it smaller and larger.
 * @property {[ number, number ]} steps The change for one key press, and with Shift.
 */

/** @param {ResizerOptions} options */
export function createResizer(options) {
	const { id, settingName, defaultValue } = options;
	let value = defaultValue;
	let dragStart = { value, size: 0 };

	const element = document.createElement('div');
	element.id = id;
	element.className = `split-divider ${options.className}`;
	element.setAttribute('data-drag-handle', id);
	element.setAttribute('role', 'separator');
	element.setAttribute('aria-orientation', options.orientation);
	for (const [ name, attributeValue ] of Object.entries(options.attributes)) {
		element.setAttribute(name, attributeValue);
	}
	element.setAttribute('tabindex', '0');
	if (options.title) {
		element.title = options.title;
		element.setAttribute('aria-label', options.title);
	}

	function setValue(newValue) {
		value = options.clamp(Number.isFinite(newValue) ? newValue : defaultValue);
		options.apply(value);
	}
	function save() {
		settings.set(settingName, value);
	}
	function reset() {
		setValue(defaultValue);
		save();
	}
	function handleDrag(params) {
		switch (params.step) {
		  case 1:
			dragStart = options.getDragStart(value);
			break;

		  case 2:
			if (dragStart.size > 0) {
				const isX = options.getAxis() === 'x';
				if (isX ? params.hasXChanged : params.hasYChanged) {
					setValue(dragStart.value + options.direction * (isX ? params.deltaX : params.deltaY) / dragStart.size);
				}
			}
			break;

		  case 3:
			save();
			dragStart = { value, size: 0 };
			break;
		}
	}
	function handleKeydown(event) {
		const [ smallerKey, largerKey ] = options.getKeys();
		const step = options.steps[event.shiftKey ? 1 : 0];
		if (event.key === 'Home') {
			setValue(defaultValue);
		} else if (event.key === largerKey) {
			setValue(value + step);
		} else if (event.key === smallerKey) {
			setValue(value - step);
		} else {
			return;
		}
		save();
		event.preventDefault();
		event.stopPropagation();
	}

	events.addHandler(`drag-handle-dragging-${id}`, handleDrag);
	element.addEventListener('dblclick', reset);
	element.addEventListener('keydown', handleKeydown);

	return {
		element,
		getValue: () => value,
		setValue,
		load: () => setValue(settings.get(settingName)),
		reset,
		cancelDrag() {
			if (draggerModule) {
				draggerModule.cancelDrag(id);
			}
		}
	};
}

const defaultStripRatio = .24;
const minStripRatio = .1;
const maxStripRatio = .45;
const defaultSplitRatio = .5;
const defaultSplitChatWidth = 340;
const minSplitPaneSize = 100;
const minSplitChatWidth = 180;

function roundSplitRatio(value) {
	return Math.round(value * 1e4) / 1e4;
}

// Each pane keeps at least minSplitPaneSize pixels where it can.
function clampSplitRatio(ratio, size) {
	const minRatio = size > 0 ? Math.min(.45, minSplitPaneSize / size) : .05;
	return roundSplitRatio(Math.min(Math.max(ratio, minRatio), 1 - minRatio));
}

/**
 * The four dividers of the split view.
 * @param {object} view
 * @param {() => HTMLElement} view.getGridElement The streams' grid.
 * @param {() => HTMLElement} view.getChatPanelElement
 * @param {() => HTMLElement} view.getSplitViewElement The grid and the chat side by side.
 * @param {(messageKey: string) => string} view.getTitle A tooltip, or '' when there is none.
 */
export function createSplitResizers({ getGridElement, getChatPanelElement, getSplitViewElement, getTitle }) {
	let column = null, row = null, chat = null, strip = null;

	const getGridSize = axis => {
		const rect = getGridElement().getBoundingClientRect();
		return axis === 'x' ? rect.width : rect.height;
	};
	function getMaxSplitChatWidth() {
		const splitViewElement = getSplitViewElement();
		const width = splitViewElement ? splitViewElement.getBoundingClientRect().width : 0;
		if (!(width > 0)) {
			return Number.MAX_SAFE_INTEGER;
		}
		return Math.max(minSplitChatWidth, Math.min(width * .7, width - 120));
	}
	function isSideStrip() {
		return getGridElement().classList.contains('split-strip-side');
	}
	// A ratio of the grid, shown as a percentage in a CSS custom property.
	function createRatioResizer(id, className, axis, settingName, property) {
		const resizer = createResizer({
			id,
			className,
			title: getTitle('A1611'),
			orientation: axis === 'x' ? 'vertical' : 'horizontal',
			attributes: { 'aria-valuemin': '5', 'aria-valuemax': '95' },
			settingName,
			defaultValue: defaultSplitRatio,
			clamp: ratio => clampSplitRatio(ratio, getGridSize(axis)),
			apply(ratio) {
				getGridElement().style.setProperty(property, `${ratio * 100}%`);
				resizer.element.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
			},
			getAxis: () => axis,
			direction: 1,
			getDragStart: ratio => ({ value: ratio, size: getGridSize(axis) }),
			getKeys: () => axis === 'x' ? [ 'ArrowLeft', 'ArrowRight' ] : [ 'ArrowUp', 'ArrowDown' ],
			steps: [ .02, .1 ]
		});
		return resizer;
	}
	function createChatResizer() {
		const resizer = createResizer({
			id: 'split-chat-divider',
			className: 'split-chat-divider',
			title: getTitle('A0532'),
			orientation: 'vertical',
			attributes: { 'aria-valuemin': String(minSplitChatWidth) },
			settingName: 'splitChatPanelWidth',
			defaultValue: defaultSplitChatWidth,
			clamp: width => Math.round(Math.min(Math.max(width, minSplitChatWidth), getMaxSplitChatWidth())),
			apply(width) {
				getChatPanelElement().style.flexBasis = `${width}px`;
				const maxWidth = getMaxSplitChatWidth();
				resizer.element.setAttribute('aria-valuenow', String(width));
				if (maxWidth === Number.MAX_SAFE_INTEGER) {
					resizer.element.removeAttribute('aria-valuemax');
				} else {
					resizer.element.setAttribute('aria-valuemax', String(Math.round(maxWidth)));
				}
			},
			getAxis: () => 'x',
			// The chat is on the right: dragging left widens it.
			direction: -1,
			getDragStart: () => ({ value: getChatPanelElement().getBoundingClientRect().width, size: 1 }),
			getKeys: () => [ 'ArrowRight', 'ArrowLeft' ],
			steps: [ 20, 80 ]
		});
		return resizer;
	}
	// The strip is on the right or at the bottom, so dragging towards it makes it smaller.
	function createStripResizer() {
		const resizer = createResizer({
			id: 'split-divider-strip',
			className: 'split-divider-strip',
			title: getTitle('A1623'),
			orientation: 'vertical',
			attributes: { 'aria-valuemin': String(minStripRatio * 100), 'aria-valuemax': String(maxStripRatio * 100) },
			settingName: 'splitStripRatio',
			defaultValue: defaultStripRatio,
			clamp: ratio => roundSplitRatio(Math.min(Math.max(ratio, minStripRatio), maxStripRatio)),
			apply(ratio) {
				getGridElement().style.setProperty('--split-strip', `${Math.round(ratio * 1e4) / 100}%`);
				resizer.element.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
			},
			getAxis: () => isSideStrip() ? 'x' : 'y',
			direction: -1,
			getDragStart: ratio => ({ value: ratio, size: getGridSize(isSideStrip() ? 'x' : 'y') }),
			getKeys: () => isSideStrip() ? [ 'ArrowRight', 'ArrowLeft' ] : [ 'ArrowDown', 'ArrowUp' ],
			steps: [ .02, .1 ]
		});
		return resizer;
	}

	// Adds the dividers to the page and shows the saved sizes. Only the first call does anything.
	function setup() {
		if (column) {
			return;
		}
		const gridElement = getGridElement();
		const chatPanelElement = getChatPanelElement();
		const splitViewElement = getSplitViewElement();
		column = createRatioResizer('split-divider-column', 'split-divider-column', 'x', 'splitColumnRatio', '--split-column');
		row = createRatioResizer('split-divider-row', 'split-divider-row', 'y', 'splitRowRatio', '--split-row');
		chat = createChatResizer();
		strip = createStripResizer();
		gridElement.appendChild(column.element);
		gridElement.appendChild(row.element);
		gridElement.appendChild(strip.element);
		if (chatPanelElement.parentNode === splitViewElement) {
			splitViewElement.insertBefore(chat.element, chatPanelElement);
		} else {
			splitViewElement.appendChild(chat.element);
		}
		for (const resizer of [ strip, column, row, chat ]) {
			resizer.load();
		}
	}
	// The row divider only matters with a second row of streams.
	function updateVisibility(channelCount) {
		if (row) {
			row.element.hidden = channelCount < 3;
		}
	}
	function setStripOrientation(isSide) {
		if (strip) {
			strip.element.setAttribute('aria-orientation', isSide ? 'vertical' : 'horizontal');
		}
	}
	function cancelDrags() {
		for (const resizer of [ column, row, chat, strip ]) {
			if (resizer) {
				resizer.cancelDrag();
			}
		}
	}

	return { setup, updateVisibility, setStripOrientation, cancelDrags };
}
