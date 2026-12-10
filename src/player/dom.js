// Helpers for the player page's elements.
import { assert, element, wrapErrors } from '../shared/helpers.js';
import { getMessageText } from '../shared/messages.js';

export function setDocumentTitle(heading) {
	history.replaceState(null, '');
	document.title = heading;
}

export function openAddressInNewTab(address) {
	window.open(address);
}

export function createElementEventHandler(invokeCallback) {
	return wrapErrors(event => {
		if (event.target.nodeType === Node.ELEMENT_NODE) {
			invokeCallback(event);
		}
	});
}

export function isEventForLink(event) {
	return !!event.target.closest('a[href]');
}

export function canScrollElementAtPoint(x, y) {
	for (let elementNode = document.elementFromPoint(x, y); elementNode; elementNode = elementNode.parentElement) {
		if (canScrollElement(elementNode)) {
			return true;
		}
	}
	return false;
}

export function canScrollElement(elementNode) {
	const style = getComputedStyle(elementNode);
	return (style.overflowY === 'scroll' || style.overflowY === 'auto') && elementNode.clientHeight < elementNode.scrollHeight;
}

export function isElementFullyScrolled(elementItem) {
	return elementItem.scrollHeight - elementItem.scrollTop - elementItem.clientHeight < 2;
}

export function showElement(elementValue, shouldShow) {
	const elementNode = element(elementValue);
	if (shouldShow) {
		elementNode.removeAttribute('hidden');
	} else {
		elementNode.setAttribute('hidden', '');
	}
	return elementNode;
}

export function isElementShown(elementValue) {
	return !element(elementValue).hasAttribute('hidden');
}

export function updateButton(button, state) {
	const buttonElement = element(button);
	const stateNumber = Number(state);
	const stateElements = buttonElement.getElementsByTagName('use');
	assert(stateNumber >= 0 && stateNumber < stateElements.length);
	for (let index = 0; index < stateElements.length; ++index) {
		if (index === stateNumber) {
			const hintText = stateElements[index].getAttributeNS('http://www.w3.org/1999/xlink', 'title');
			if (hintText) {
				buttonElement.title = getMessageText(hintText);
			}
			stateElements[index].removeAttribute('display');
		} else {
			stateElements[index].setAttribute('display', 'none');
		}
	}
	return buttonElement;
}

export function createButton(className, textContent, title) {
	const button = document.createElement('button');
	button.type = 'button';
	button.className = className;
	button.textContent = textContent;
	if (title) {
		button.title = title;
	}
	return button;
}
