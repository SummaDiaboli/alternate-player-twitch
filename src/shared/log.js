import { assert, clampStringLength, isContentScript, type } from './helpers.js';

export const log = (() => {
	const maxRecordLength = 1500;
	let _logParts = null;
	let _lastRecordNumber = -1;
	function add(importanceName, record) {
		if (_logParts) {
			assert(typeof importanceName === 'string' && typeof record === 'string');
			record = clampStringLength(`${importanceName} ${(performance.now() / 1e3).toFixed(3)} ${record}`, maxRecordLength);
			if (++_lastRecordNumber === _logParts.length) {
				_lastRecordNumber = 0;
			}
			_logParts[_lastRecordNumber] = record;
		}
	}
	function getReportData() {
		if (!_logParts) {
			return null;
		}
		const nextRecordNumber = _lastRecordNumber + 1;
		if (nextRecordNumber === _logParts.length) {
			return _logParts;
		}
		if (_logParts[nextRecordNumber] === void 0) {
			return _logParts.slice(0, nextRecordNumber);
		}
		return _logParts.slice(nextRecordNumber).concat(_logParts.slice(0, nextRecordNumber));
	}
	function logInfo(record) {
		assert(arguments.length === 1);
		add(' ', record);
	}
	function logOk(record) {
		assert(arguments.length === 1);
		add('~', record);
	}
	function logError(record) {
		assert(arguments.length === 1);
		add('@', record);
	}
	// A value for a log line: objects as JSON, functions by name.
	function describe(objectValue) {
		switch (type(objectValue)) {
		  case 'object':
			return JSON.stringify(objectValue);

		  case 'function':
			return `[function ${objectValue.name}]`;

		  case 'symbol':
			return '[symbol]';

		  default:
			return String(objectValue);
		}
	}
	// A number for a log line, with `precision` decimals.
	function fixed(numericValue, precision) {
		return typeof numericValue === 'number' ? numericValue.toFixed(precision) : 'NaN';
	}
	if (!isContentScript) {
		_logParts = new Array(1500);
		logInfo(`[Log] Log started ${performance.now().toFixed()}ms`);
	}
	return {
		logInfo,
		logOk,
		logError,
		describe,
		fixed,
		getReportData
	};
})();
