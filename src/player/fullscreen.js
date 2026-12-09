// @ts-nocheck: checked after the module split.
'use strict';

(function () {
	const create = () => (() => {
		let _sRequestFullscreen = 'requestFullscreen';
		let _sExitFullscreen = 'exitFullscreen';
		let _sFullscreenElement = 'fullscreenElement';
		let _sFullscreenchange = 'fullscreenchange';
		if (!document.exitFullscreen) {
			_sRequestFullscreen = 'webkitRequestFullscreen';
			_sExitFullscreen = 'webkitExitFullscreen';
			_sFullscreenElement = 'webkitFullscreenElement';
			_sFullscreenchange = 'webkitfullscreenchange';
		}
		// In split view each stream is a player in an iframe: it asks the split view to go
		// fullscreen, so the whole layout fills the screen, and follows the state it reports.
		let _requestParentFullscreen = null;
		let _isParentFullscreen = false;
		const handleModeChange2 = wrapErrors(() => {
			events.sendEvent('fullscreen-mode-changed', update());
		});
		const handleDoubleClick = wrapErrors(event => {
			if (event.button === leftButton) {
				event.preventDefault();
				toggle2();
			}
		});
		function getElement() {
			return element('player-and-chat');
		}
		function isEnabled2() {
			return _requestParentFullscreen ? _isParentFullscreen : !!document[_sFullscreenElement];
		}
		function update() {
			const isEnabled = isEnabled2();
			log.logOk(`[Fullscreen] Mode enabled: ${isEnabled}`);
			updateButton('toggle-fullscreen', isEnabled);
			return isEnabled;
		}
		function enable() {
			if (isEnabled2()) {
				return false;
			}
			log.logInfo('[Fullscreen] Enabling mode');
			autoHide.hide(false);
			if (_requestParentFullscreen) {
				_requestParentFullscreen(true);
				return true;
			}
			pictureInPictureModule.disableControl();
			const result = getElement()[_sRequestFullscreen]();
			if (result && typeof result.catch == 'function') {
				// A request without a recent click is refused.
				result.catch(error => log.logError(`[Fullscreen] Request refused. ${error}`));
			}
			return true;
		}
		function disable() {
			if (!isEnabled2()) {
				return false;
			}
			log.logInfo('[Fullscreen] Disabling mode');
			autoHide.hide(false);
			if (_requestParentFullscreen) {
				_requestParentFullscreen(false);
				return true;
			}
			document[_sExitFullscreen]();
			return true;
		}
		function toggle2() {
			enable() || disable();
		}
		function delegateToParent(requestFullscreen) {
			_requestParentFullscreen = requestFullscreen;
		}
		function setRemoteState(isEnabled) {
			_isParentFullscreen = isEnabled;
			handleModeChange2();
		}
		document.addEventListener(_sFullscreenchange, handleModeChange2);
		element('eye').addEventListener('dblclick', handleDoubleClick);
		update();
		return {
			isEnabled2,
			enable,
			disable,
			toggle2,
			getElement,
			delegateToParent,
			setRemoteState
		};
	})();

	TW5.player = TW5.player || {};
	TW5.player.fullscreen = { create };
})();
