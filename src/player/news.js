import { assert, element, isMobileDevice, isNonEmptyString, wrapErrors } from '../shared/helpers.js';
import { i18n } from '../shared/i18n.js';
import { log } from '../shared/log.js';
import { getMessageText } from '../shared/messages.js';
import { settings } from '../shared/settings.js';
import { events, loader, split, windows } from './app.js';
import { extensionVersion } from './constants.js';
import { isElementShown, showElement } from './dom.js';
import { convertVersionToMilliseconds, parseNewsEntries, readNewsItems } from './updateNews.js';
import { wait } from './utils.js';

export function createNews() {
	const showOnce = '2000.1.1';
	const fullHelp = '2000.3.3';
	const forTablet = '2000.4.4';
	const _newsModule = [ [ '2026.12.28', 'J1010', 'F1660' ], [ '2026.12.15', 'J1010', 'F1659' ], [ '2026.12.13', 'J1010', 'F1644' ], [ '2026.12.10.1', 'J1010', 'F1641' ], [ '2026.12.10', 'J1010', 'F1640' ], [ '2026.12.9', 'J1010', 'F1633' ], [ '2025.5.28', 'J1010', 'F1078' ], [ '2024.6.14', 'J1010', 'F1077' ], [ '2024.6.5', 'J1010', 'F1076' ], [ '2024.6.5', 'J1010', 'F1074' ], [ '2024.5.31', 'F1072', 'F1073' ], [ '2022.1.20', 'J1513', 'F1515' ], [ '2021.12.17', 'J1066', 'F1070', 'F1514' ], [ '2021.12.17', 'J1010', 'F1069' ], [ '2021.3.7', 'J1010', 'F1068' ], [ '2020.10.30', 'J1066', 'F1067' ], [ '2020.10.5', 'J1010', 'F1065' ], [ '2019.10.9', 'J1010', 'F1064' ], [ '2019.3.17', 'J1010', 'F1063' ], [ '2018.10.28', 'J1010', 'F1062' ], [ '2018.8.17', 'J1010', 'F1060' ], [ '2018.7.30', 'J1010', 'F1059' ], [ '2018.6.27', 'J1010', 'F1058' ], [ '2018.6.12', 'J1010', 'F1057' ], [ '2018.5.18', 'J1010', 'F1049' ], [ '2018.4.24', 'J1036', 'F1048' ], [ '2018.4.6', 'J1010', 'F1047' ], [ '2018.3.17', 'J1010', 'F1046' ], [ '2018.3.4', 'J1041', 'F1042' ], [ '2018.2.17', 'J1010', 'F1044' ], [ '2018.1.7', 'J1010', 'F1043' ], [ '2017.11.6', 'J1010', 'F1037', 'F1038' ], [ '2017.10.22', 'J1010', 'F1023' ], [ '2017.10.14', 'J1010', 'F1020' ], [ '2017.9.11', 'J1010', 'F1018' ], [ '2017.8.8', 'J1035', 'F1017' ], [ '2017.6.23', 'J1010', 'F1014' ], [ '2017.5.29', 'J1010', 'F1013' ], [ '2017.3.31', 'J1031', 'F1012' ], [ '2017.2.26', 'J1030', 'F1011' ], [ fullHelp, 'J1500', 'F1501', 'F1503', 'F1502', 'F1575', 'F1509', 'F1573', 'F1574', 'F1504', 'F1514', 'F1507' ], [ fullHelp, 'J1513', 'F1570', 'F1571', 'F1572', 'F1515', 'F1511', 'F1506', 'F1510' ], [ showOnce, 'J1054', 'F1501' ], [ forTablet, 'J1055', 'F1056' ] ];
	function hasNewsWithNewerVersion(versionName) {
		const versionNumber = convertVersionToMilliseconds(versionName);
		return _newsModule.some(news => convertVersionToMilliseconds(news[0]) > versionNumber);
	}
	function addNews(versionsOlderToAddCount, helpVersionToAdd) {
		assert(typeof versionsOlderToAddCount === 'number' && versionsOlderToAddCount >= 0);
		assert(helpVersionToAdd === '' || helpVersionToAdd.startsWith('2000'));
		assert(Number.isFinite(versionsOlderToAddCount) || helpVersionToAdd !== '');
		const addToElement = element('news-body');
		addToElement.textContent = '';
		for (const news of _newsModule) {
			const versionName = news[0];
			if (versionName.startsWith('2000')) {
				if (versionName === helpVersionToAdd || versionName === forTablet && isMobileDevice()) {
					addNewsItem(addToElement, news, 0);
				}
			} else {
				const versionNumber = convertVersionToMilliseconds(versionName);
				if (versionNumber > versionsOlderToAddCount) {
					addNewsItem(addToElement, news, versionNumber);
				}
			}
		}
		windows.setupScrollIndicator(addToElement);
	}
	function addNewsItem(addToElement, news, newsDate) {
		if (addToElement.firstElementChild) {
			addToElement.appendChild(document.createElement('hr'));
		}
		const titleElement = document.createElement('h4');
		if (newsDate === 0) {
			titleElement.textContent = getMessageText(news[1]);
		} else {
			titleElement.textContent = `${i18n.formatDate(newsDate)} · ${getMessageText(news[1])}`;
		}
		addToElement.appendChild(titleElement);
		if (getMessageText('M0010') !== 'ru') {
			const link = titleElement.appendChild(document.createElement('a'));
			link.className = 'translate-news';
			link.href = 'translate:';
			link.target = '_blank';
			link.title = getMessageText('J0148');
		}
		for (let index = 2; index < news.length; ++index) {
			i18n.InsertAdjacentHtmlMessage(addToElement, 'beforeend', news[index]);
		}
	}
	function openWindow(shouldConfirmRead) {
		if (shouldConfirmRead) {
			i18n.InsertAdjacentHtmlMessage('close-news', 'content', 'F0619').title = getMessageText('A0620');
			showElement('postpone-news', true);
		} else {
			i18n.InsertAdjacentHtmlMessage('close-news', 'content', 'F0663').title = '';
			showElement('postpone-news', false);
		}
		events.addHandler('control-left-click', handleLeftClick);
		windows.open('news');
	}
	function handleLeftClick(event) {
		if (event.callSign === 'close-news' && isElementShown('postpone-news')) {
			showElement('open-news', false);
			settings.set('previousVersionName', extensionVersion);
		} else if (event.target.href === 'translate:') {
			let textString = '';
			for (let textElement = event.target.parentElement; textElement && textElement.nodeName !== 'HR'; textElement = textElement.nextElementSibling) {
				textString += `${textElement.textContent}\n\n`;
			}
			event.target.href = `https://translate.google.com/?op=translate&sl=${getMessageText('M0010')}&text=${encodeURIComponent(textString)}`;
		}
	}
	function openHelp() {
		addNews(Infinity, fullHelp);
		openWindow(false);
	}
	function openNews() {
		const {currentValue: previousVersionName, initialValue: initialVersion} = settings.getSettingParam('previousVersionName');
		if (previousVersionName === initialVersion) {
			addNews(Infinity, showOnce);
			openWindow(false);
			showElement('open-news', false);
			settings.set('previousVersionName', extensionVersion);
		} else if (previousVersionName !== extensionVersion) {
			addNews(convertVersionToMilliseconds(previousVersionName), '');
			openWindow(true);
			element('open-news').classList.remove('unread');
		} else {
			addNews(0, '');
			openWindow(false);
		}
	}
	// The extension is installed from this repo: an update is a newer version in its manifest on main.
	const updateManifestUrl = 'https://raw.githubusercontent.com/SummaDiaboli/alternate-player-twitch/main/manifest.json';
	const updateRepoUrl = updateManifestUrl.slice(0, -'manifest.json'.length);
	// Lists the What's new entries of the newer version in the banner, read from main. Remote text is
	// shown as plain text only. If anything fails, the banner keeps just the update steps.
	function showUpdateNews(latestVersion) {
		const locale = getMessageText('M0010');
		const loadMessages = localeName => loader.loadJson(null, `${updateRepoUrl}_locales/${localeName}/messages.json?${latestVersion}`, 3e4, 'extension update messages', false);
		loader.loadText(null, `${updateRepoUrl}src/player/news.js?${latestVersion}`, 3e4, 'extension update news', false).then(newsSource => {
			const entries = parseNewsEntries(String(newsSource), extensionVersion);
			if (entries.length === 0) {
				return;
			}
			return loadMessages(locale).catch(reasonValue => locale === 'en' ? Promise.reject(reasonValue) : loadMessages('en')).then(messages => {
				assert(messages !== null && typeof messages === 'object');
				const listElement = element('extension-update-news');
				listElement.textContent = '';
				for (const entry of entries) {
					const items = entry.textKeys.flatMap(key => readNewsItems(messages[key] && messages[key].message));
					if (items.length === 0) {
						continue;
					}
					listElement.appendChild(document.createElement('h4')).textContent = i18n.formatDate(convertVersionToMilliseconds(entry.version));
					const itemsElement = listElement.appendChild(document.createElement('ul'));
					for (const item of items) {
						itemsElement.appendChild(document.createElement('li')).textContent = item;
					}
				}
				windows.setupScrollIndicator(listElement);
			});
		}).catch(wrapErrors(reasonValue => {
			if (reasonValue === void 0) {
				return;
			}
			log.logError(`[News] Failed to load what's new for the update. ${reasonValue instanceof Error ? reasonValue.message : String(reasonValue)}`);
		}));
	}
	function isNewerVersion(versionName) {
		return typeof versionName === 'string' && /^\d+\.\d+\.\d+(?:\.\d+)?$/.test(versionName) && convertVersionToMilliseconds(extensionVersion) < convertVersionToMilliseconds(versionName);
	}
	function openUpdateBanner(latestVersion) {
		windows.open('extension-update');
		showUpdateNews(latestVersion);
	}
	function assertExtensionUpdate() {
		// GitHub is checked once a day. The newest version found is remembered, so until the viewer
		// updates, every load shows the banner again.
		const updateCheckInterval = 1e3 * 60 * 60 * 24;
		const now = Date.now();
		const lastCheck = Math.abs(settings.get('lastExtensionUpdateCheck'));
		if (Math.abs(now - lastCheck) < updateCheckInterval) {
			const latestVersion = settings.get('latestExtensionVersion');
			if (isNewerVersion(latestVersion)) {
				wait(null, 900).then(() => openUpdateBanner(latestVersion)).catch(wrapErrors(reasonValue => {
					if (reasonValue !== void 0) {
						log.logError(`[News] Failed to show the extension update. ${String(reasonValue)}`);
					}
				}));
			}
			return;
		}
		wait(null, 900).then(() => {
			return loader.loadJson(null, `${updateManifestUrl}?${now}`, 3e4, 'extension update', false);
		}).then(result => {
			let isUpdateAvailable = false;
			try {
				const latestVersion = result && result.version;
				assert(isNonEmptyString(latestVersion) && /^\d+\.\d+\.\d+(?:\.\d+)?$/.test(latestVersion));
				isUpdateAvailable = convertVersionToMilliseconds(extensionVersion) < convertVersionToMilliseconds(latestVersion);
			} catch (exception) {
				throw `Unexpected manifest ${String(exception)}`;
			}
			settings.set('lastExtensionUpdateCheck', now);
			settings.set('latestExtensionVersion', result.version);
			settings.flushChanges();
			if (isUpdateAvailable) {
				log.logOk(`[News] Version ${result.version} is available, ${extensionVersion} is installed`);
				openUpdateBanner(result.version);
			}
		}).catch(wrapErrors(reasonValue => {
			// The player has already finished its work.
			if (reasonValue === void 0) {
				return;
			}
			// The update check is optional: whatever goes wrong, the player keeps going.
			log.logError(`[News] Failed to check for extension update. ${reasonValue instanceof Error ? reasonValue.message : String(reasonValue)}`);
			settings.set('lastExtensionUpdateCheck', now);
			settings.flushChanges();
		}));
	}
	function start() {
		const {currentValue: previousVersionName, initialValue: initialVersion} = settings.getSettingParam('previousVersionName');
		if (previousVersionName !== extensionVersion) {
			log.logOk(`[News] Extension version changed from ${previousVersionName} to ${extensionVersion}`);
			if (previousVersionName === initialVersion || hasNewsWithNewerVersion(previousVersionName)) {
				showElement('open-news', true).classList.add('unread');
				// After an update, what changed is shown once by itself, until the viewer marks it as
				// read. Not in split view streams, where each stream would open it.
				const isSplitStream = Boolean(split && split.isChild());
				if (previousVersionName !== initialVersion && !isSplitStream) {
					openNews();
				}
			} else {
				settings.set('previousVersionName', extensionVersion);
			}
		}
		assertExtensionUpdate();
	}
	return {
		start,
		openNews,
		openHelp
	};
}
