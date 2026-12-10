import { clampStringLength, convertExceptionToString } from '../shared/helpers.js';
import { i18n } from '../shared/i18n.js';
import { log } from '../shared/log.js';
import { getMessageText } from '../shared/messages.js';
import { settings } from '../shared/settings.js';
import { globalIsWorkFinished } from '../shared/state.js';
import { fullscreen, globalExactTimeMs, focus, playback, pulse, stats } from './app.js';
import { extensionVersion } from './constants.js';
import { showElement } from './dom.js';
import { finishWork } from './lifecycle.js';
import { globalQueue } from './segmentQueue.js';
import { round } from './utils.js';

import * as githubReport from './githubReport.js';

export function createDebug() {
	const maxReportStringLength = 15e4;
	let _streamToken = '';
	let _adFreeStreamToken = '';
	let _variantList = '';
	// The report reason that opens the feedback page instead of the error page.
	const feedbackReason = 'Feedback';
	const _segmentListsString = [];
	function showPage() {
		try {
			fullscreen.disable();
		} catch (_) {}
		document.body.textContent = '';
		for (const elementRef of document.querySelectorAll('link[rel="stylesheet"], style')) {
			elementRef.remove();
		}
		for (const elementRef of [ document.documentElement, document.body ]) {
			elementRef.removeAttribute('class');
			elementRef.removeAttribute('style');
			elementRef.removeAttribute('hidden');
		}
		return new Promise(resolve => {
			const elementRef = document.createElement('iframe');
			elementRef.src = 'report.html';
			elementRef.style.position = 'fixed';
			elementRef.style.top = '0';
			elementRef.style.left = '0';
			elementRef.style.width = '100%';
			elementRef.style.height = '100%';
			elementRef.style.zIndex = '100500';
			elementRef.style.border = '0';
			elementRef.addEventListener('load', () => {
				i18n.TranslateDocument(elementRef.contentDocument);
				resolve(elementRef.contentDocument);
			});
			document.body.appendChild(elementRef);
		});
	}
	function showForm(document, formId, shouldSetupBackground) {
		if (shouldSetupBackground) {
			document.documentElement.classList.add(formId);
		}
		for (let toggleElementVisibility, showOrHideElements = document.forms, index = 0; toggleElementVisibility = showOrHideElements[index]; ++index) {
			if (toggleElementVisibility.id === formId) {
				showElement(toggleElementVisibility, true);
				const focusElement = toggleElementVisibility.querySelector('[autofocus]');
				if (focusElement) {
					focusElement.focus();
				}
			} else {
				showElement(toggleElementVisibility, false);
			}
		}
	}
	function showMessage(messageText, linkCode, linkUrl) {
		showPage().then(document => {
			document.getElementById('debug-message-text').textContent = messageText;
			if (linkCode) {
				// A way out, such as watching the broadcast on Twitch.tv: it opens in the player's tab.
				const button = document.getElementById('debug-message-link');
				button.textContent = getMessageText(linkCode);
				button.hidden = false;
				button.addEventListener('click', () => window.location.assign(linkUrl));
			}
			showForm(document, 'debug-message', true);
		});
	}
	function showReport(report) {
		showPage().then(document => {
			const isFeedback = report.terminationReason === feedbackReason;
			const formElement = document.getElementById(isFeedback ? 'debug-feedback' : 'debug-error');
			const debugData = githubReport.formatDebugData(report);
			formElement.elements['debug-report'].value = debugData;
			showForm(document, formElement.id, true);
			document.addEventListener('reset', event => {
				event.preventDefault();
				window.location.reload();
			});
			document.addEventListener('submit', event => {
				event.preventDefault();
				const issueUrl = githubReport.buildIssueUrl({
					isFeedback,
					reason: isFeedback ? '' : report.terminationReason,
					message: formElement.elements['debug-message'].value,
					version: extensionVersion,
					userAgent: navigator.userAgent
				});
				// The report page is the focused frame after the click, so it copies and opens the issue itself.
				const frameWindow = document.defaultView;
				frameWindow.navigator.clipboard.writeText(debugData).then(() => {
					showForm(document, 'debug-copied', false);
				}, () => {
					// Copying failed: show the debug data selected, ready to copy by hand.
					const reportElement = formElement.elements['debug-report'];
					reportElement.previousElementSibling.checked = true;
					reportElement.select();
				});
				frameWindow.open(issueUrl, '_blank', 'noopener');
			});
		});
	}
	function saveStreamToken(streamToken, isAdFree) {
		streamToken = clampStringLength(streamToken, maxReportStringLength);
		if (isAdFree) {
			_adFreeStreamToken = streamToken;
		} else {
			_streamToken = streamToken;
		}
	}
	function saveVariantList(variantListString) {
		_variantList = variantListString;
	}
	function saveSegmentList(segmentListString) {
		if (_segmentListsString.length === 10) {
			_segmentListsString.shift();
		}
		_segmentListsString.push(segmentListString);
	}
	function compactList(listName) {
		return clampStringLength(listName.replace(/^(?:https?:\/\/|#EXT-X-TWITCH-PREFETCH:).+$/gm, stringValue => clampStringLength(stringValue, 100)), maxReportStringLength);
	}
	function detectCpuAndMemory(invokeCallback) {
		const processorAndRam = {
			capacity: navigator.deviceMemory,
			numOfProcessors: navigator.hardwareConcurrency
		};
		if (performance.memory) {
			processorAndRam.jsHeapSizeLimit = Math.round(performance.memory.jsHeapSizeLimit / 1024 / 1024);
			processorAndRam.totalJSHeapSize = Math.round(performance.memory.totalJSHeapSize / 1024 / 1024);
			processorAndRam.usedJSHeapSize = Math.round(performance.memory.usedJSHeapSize / 1024 / 1024);
		}
		try {
			chrome.system.memory.getInfo(ramCache => {
				try {
					processorAndRam.capacity = round(ramCache.capacity / 1024 / 1024 / 1024, 1);
					processorAndRam.availableCapacity = round(ramCache.availableCapacity / 1024 / 1024 / 1024, 1);
					chrome.system.cpu.getInfo(processor => {
						try {
							processorAndRam.numOfProcessors = processor.numOfProcessors;
							processorAndRam.modelName = processor.modelName;
							processorAndRam.archName = processor.archName;
						} catch (_) {}
						invokeCallback(processorAndRam);
					});
				} catch (_) {
					invokeCallback(processorAndRam);
				}
			});
		} catch (_) {
			invokeCallback(processorAndRam);
		}
	}
	function detectGpu() {
		try {
			const gl = document.createElement('canvas').getContext('webgl');
			const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
			return `${gl.getParameter(rendererInfo.UNMASKED_VENDOR_WEBGL)} | ${gl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL)}`;
		} catch (_) {}
	}
	function getConnectionParams() {
		const connection = navigator.connection || /** @type {NetworkInformation} */ ({});
		return {
			online: navigator.onLine,
			effectiveType: connection.effectiveType,
			downlink: connection.downlink,
			rtt: connection.rtt,
			type: connection.type,
			downlinkMax: connection.downlinkMax
		};
	}
	function getLanguages() {
		try {
			return `${navigator.language} | ${navigator.languages} | ${getMessageText('J0103')}`;
		} catch (_) {}
	}
	function getDateSettings() {
		try {
			return { ...new Intl.DateTimeFormat().resolvedOptions(), timezoneOffset: new Date().getTimezoneOffset() };
		} catch (_) {}
	}
	function collectAndShowReport(finishReason) {
		detectCpuAndMemory(processorAndRam => {
			showReport({
				terminationReason: finishReason,
				extensionVersion,
				userAgent: navigator.userAgent,
				time: new Date().toISOString(),
				address: window.location.href,
				incognito: chrome.extension.inIncognitoContext,
				desync: Date.now() - performance.now() - globalExactTimeMs,
				focus: focus.getState(),
				pulse: pulse.getReportData(),
				settingsReport: settings.getReportData(),
				statsReport: stats.getReportData(),
				languages: getLanguages(),
				dateSettings: getDateSettings(),
				connection: getConnectionParams(),
				gpu: detectGpu(),
				cpuAndMemory: processorAndRam,
				touchPoints: navigator.maxTouchPoints,
				screen: {
					top: window.screen.top,
					left: window.screen.left,
					width: window.screen.width,
					height: window.screen.height,
					availTop: window.screen.availTop,
					availLeft: window.screen.availLeft,
					availWidth: window.screen.availWidth,
					availHeight: window.screen.availHeight,
					colorDepth: window.screen.colorDepth,
					pixelDepth: window.screen.pixelDepth,
					orientation: typeof window.screen.orientation === 'object' ? window.screen.orientation.type : void 0,
					screenX: window.screenX,
					screenY: window.screenY,
					outerWidth: window.outerWidth,
					outerHeight: window.outerHeight,
					innerWidth: window.innerWidth,
					innerHeight: window.innerHeight,
					devicePixelRatio: window.devicePixelRatio
				},
				streamToken: _streamToken,
				adFreeStreamToken: _adFreeStreamToken,
				variantList: compactList(_variantList),
				segmentLists: _segmentListsString.map(compactList),
				logReport: log.getReportData()
			});
		});
	}
	function finishAndShowMessage(messageCode, linkCode, linkUrl) {
		if (!globalIsWorkFinished) {
			console.error(messageCode);
			finishWork(false);
			showMessage(getMessageText(messageCode), linkCode, linkUrl);
		}
		throw void 0;
	}
	function finishAndSendReport(finishReason) {
		if (!globalIsWorkFinished) {
			console.error(finishReason);
			finishReason = clampStringLength(String(finishReason), maxReportStringLength);
			if (finishReason.includes('out of memory')) {
				finishAndShowMessage('J0200');
			}
			try {
				playback.showState('logInfo', 'Finishing work');
				globalQueue.showState();
			} catch (_) {}
			finishWork(false);
			collectAndShowReport(finishReason);
		}
		throw void 0;
	}
	function exceptionCaught(exception) {
		finishAndSendReport(convertExceptionToString(exception));
	}
	function finishAndSendFeedback() {
		try {
			finishAndSendReport(feedbackReason);
		} catch (_) {}
	}
	return {
		exceptionCaught,
		finishAndShowMessage,
		finishAndSendReport,
		finishAndSendFeedback,
		saveStreamToken,
		saveVariantList,
		saveSegmentList
	};
}
