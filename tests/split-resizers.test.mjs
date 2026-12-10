// One draggable divider of the split view: drag, keys, reset, and the saved size.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { loadModule } from './kit/modules.mjs';

function createFakeElement(tagName) {
	const attributes = new Map();
	const listeners = {};
	return {
		tagName, id: '', className: '', title: '', hidden: false,
		setAttribute: (name, value) => attributes.set(name, String(value)),
		getAttribute: name => attributes.has(name) ? attributes.get(name) : null,
		removeAttribute: name => attributes.delete(name),
		addEventListener: (type, listener) => (listeners[type] ||= []).push(listener),
		fire(type, event = {}) {
			for (const listener of listeners[type] || []) listener(event);
		}
	};
}

async function loadResizer(options = {}) {
	const handlers = new Map();
	const saved = {};
	const cancelled = [];
	// Only what the resizer uses: with both of settings.js's exports supplied, the real one does not run.
	const context = vm.createContext({
		document: { createElement: createFakeElement },
		events: { addHandler: (name, handler) => handlers.set(name, handler) },
		settings: { set: (name, value) => { saved[name] = value; }, get: name => options.stored?.[name] },
		connectPlayerUi() {},
		draggerModule: { cancelDrag: id => cancelled.push(id) }
	});
	const { createResizer } = await loadModule(context, 'src/player/split/resizers.js');
	const applied = [];
	const resizer = createResizer({
		id: 'test-divider',
		className: 'test-class',
		title: 'Resize',
		orientation: 'vertical',
		attributes: { 'aria-valuemin': '5', 'aria-valuemax': '95' },
		settingName: 'testRatio',
		defaultValue: .5,
		clamp: value => Math.round(Math.min(Math.max(value, .1), .9) * 100) / 100,
		apply: value => applied.push(value),
		getAxis: () => 'x',
		direction: 1,
		getDragStart: value => ({ value, size: 1000 }),
		getKeys: () => [ 'ArrowLeft', 'ArrowRight' ],
		steps: [ .02, .1 ],
		...options.resizer
	});
	const drag = params => handlers.get('drag-handle-dragging-test-divider')(params);
	const key = (name, shiftKey = false) => {
		const event = { key: name, shiftKey, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} };
		resizer.element.fire('keydown', event);
		return event.prevented;
	};
	return { resizer, applied, saved, cancelled, drag, key };
}

test('a divider is a focusable separator with a drag handle and a title', async () => {
	const { resizer } = await loadResizer();
	const element = resizer.element;
	assert.equal(element.id, 'test-divider');
	assert.equal(element.className, 'split-divider test-class');
	assert.equal(element.getAttribute('data-drag-handle'), 'test-divider');
	assert.equal(element.getAttribute('role'), 'separator');
	assert.equal(element.getAttribute('aria-orientation'), 'vertical');
	assert.equal(element.getAttribute('aria-valuemin'), '5');
	assert.equal(element.getAttribute('aria-valuemax'), '95');
	assert.equal(element.getAttribute('tabindex'), '0');
	assert.equal(element.title, 'Resize');
	assert.equal(element.getAttribute('aria-label'), 'Resize');
});

test('a divider without a title has no label', async () => {
	const { resizer } = await loadResizer({ resizer: { title: '' } });
	assert.equal(resizer.element.title, '');
	assert.equal(resizer.element.getAttribute('aria-label'), null);
});

test('dragging changes the size from where the drag started and saves it at the end', async () => {
	const { resizer, applied, saved, drag } = await loadResizer();
	resizer.setValue(.5);
	drag({ step: 1 });
	drag({ step: 2, hasXChanged: true, deltaX: 100 });
	assert.equal(resizer.getValue(), .6);
	drag({ step: 2, hasXChanged: true, deltaX: 200 });
	assert.equal(resizer.getValue(), .7, 'measured from the start, not the last step');
	drag({ step: 2, hasXChanged: false, hasYChanged: true, deltaX: 300, deltaY: 50 });
	assert.equal(resizer.getValue(), .7, 'movement on the other axis is ignored');
	assert.equal(saved.testRatio, undefined, 'not saved while dragging');
	drag({ step: 3 });
	assert.equal(saved.testRatio, .7);
	assert.equal(applied.at(-1), .7);
});

test('a divider can grow the other way, measure the other axis, and start from its own size', async () => {
	const { resizer, drag } = await loadResizer({ resizer: { direction: -1, getAxis: () => 'y', getDragStart: () => ({ value: 300, size: 1 }), clamp: value => value } });
	drag({ step: 1 });
	drag({ step: 2, hasYChanged: true, deltaY: -40 });
	assert.equal(resizer.getValue(), 340);
});

test('a drag without a size does nothing', async () => {
	const { resizer, drag } = await loadResizer({ resizer: { getDragStart: value => ({ value, size: 0 }) } });
	resizer.setValue(.5);
	drag({ step: 1 });
	drag({ step: 2, hasXChanged: true, deltaX: 100 });
	assert.equal(resizer.getValue(), .5);
});

test('arrow keys change the size by a step, Shift by a larger one, and save it', async () => {
	const { resizer, saved, key } = await loadResizer();
	resizer.setValue(.5);
	assert.equal(key('ArrowRight'), true, 'the key is handled');
	assert.equal(resizer.getValue(), .52);
	assert.equal(saved.testRatio, .52);
	key('ArrowLeft', true);
	assert.equal(resizer.getValue(), .42);
	assert.equal(key('KeyA'), false, 'other keys are left alone');
	assert.equal(resizer.getValue(), .42);
});

test('Home and double-click go back to the default size and save it', async () => {
	const { resizer, saved, key } = await loadResizer();
	resizer.setValue(.8);
	key('Home');
	assert.equal(resizer.getValue(), .5);
	resizer.setValue(.8);
	resizer.element.fire('dblclick');
	assert.equal(resizer.getValue(), .5);
	assert.equal(saved.testRatio, .5);
});

test('the saved size is loaded and kept within limits', async () => {
	const { resizer, applied, saved } = await loadResizer({ stored: { testRatio: 2 } });
	resizer.load();
	assert.equal(resizer.getValue(), .9);
	assert.equal(applied.at(-1), .9);
	assert.deepEqual(saved, {}, 'loading does not save');
});

test('an unfinished drag can be cancelled', async () => {
	const { resizer, cancelled } = await loadResizer();
	resizer.cancelDrag();
	assert.deepEqual(cancelled, [ 'test-divider' ]);
});
