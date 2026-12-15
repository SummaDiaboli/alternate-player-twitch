// The "Following" window: the viewer's followed live channels, and their drops progress. Twitch's
// text is only ever put in as text.
import { element } from '../../shared/helpers.js';
import { showElement } from '../dom.js';

// How long a loaded list is shown again without asking Twitch.
const freshDuration = 60e3;

/**
 * @param {object} options
 * @param {() => Promise<{ channels: import('../twitch/following.js').FollowedChannel[], hasMore: boolean } | null>} options.getFollowedLive
 * @param {() => Promise<import('../twitch/drops.js').DropCampaign[] | null>} options.getDropsProgress
 * @param {() => number} options.now
 * @param {(code: string, substitution?: string) => string} options.getText
 * @param {(value: number) => string} options.formatNumber
 * @param {(ms: number) => string} options.formatDate
 * @param {() => string} options.getCurrentGame The game the stream is playing: only its campaigns are shown.
 * @param {(login: string) => void} options.switchTo
 * @param {((login: string) => void) | null} options.addToSplit
 */
export function createFollowingWindow({ getFollowedLive, getDropsProgress, now, getText, formatNumber, formatDate, getCurrentGame, switchTo, addToSplit }) {
	let _loadedAt = -Infinity;
	let _isLoading = false;

	function create(tagName, className, text = '') {
		const node = document.createElement(tagName);
		node.className = className;
		if (text) {
			node.textContent = text;
		}
		return node;
	}

	function showMessage(code) {
		const messageElement = element('following-message');
		messageElement.textContent = code ? getText(code) : '';
		showElement(messageElement, !!code);
	}

	function createChannelRow(channel) {
		const row = create('li', channel.isCurrent ? 'following-row following-current' : 'following-row');
		const avatar = create('img', 'following-avatar');
		avatar.src = channel.avatarUrl;
		avatar.setAttribute('decoding', 'async');
		const text = create('div', 'following-text');
		const line = create('div', 'following-line');
		line.append(create('span', 'following-name ellipsis', channel.name), create('span', 'following-viewers', formatNumber(channel.viewerCount)));
		const title = create('div', 'following-title ellipsis', channel.title);
		title.title = [ channel.gameName, channel.title ].filter(Boolean).join(' · ');
		text.append(line, title);
		row.append(avatar, text);
		if (!channel.isCurrent) {
			row.addEventListener('click', () => switchTo(channel.login));
			if (addToSplit) {
				const button = create('button', 'following-split', '+');
				button.type = 'button';
				button.title = getText('A1658');
				button.addEventListener('click', event => {
					event.stopPropagation();
					addToSplit(channel.login);
				});
				row.append(button);
			}
		}
		return row;
	}

	function showChannels(answer) {
		const list = element('following-list');
		list.replaceChildren(...(answer ? answer.channels.map(createChannelRow) : []));
		showElement('following-more', !!answer && answer.hasMore);
		showMessage(answer === null ? 'F1647' : answer.channels.length === 0 ? 'F1646' : '');
	}

	function createDropItem(drop) {
		const item = create('div', 'drops-item');
		if (drop.imageUrl) {
			const image = create('img', 'drops-image');
			image.src = drop.imageUrl;
			image.setAttribute('decoding', 'async');
			item.append(image);
		}
		const bar = create('progress', 'drops-progress');
		bar.max = Math.max(drop.minutesRequired, 1);
		bar.value = Math.min(drop.minutesWatched, bar.max);
		const state = drop.isReady ? getText('F1653') : `${drop.minutesWatched} / ${drop.minutesRequired} ${getText('F1652')}`;
		item.append(create('div', 'drops-name ellipsis', drop.name), bar, create('div', drop.isReady ? 'drops-state drops-ready' : 'drops-state', state));
		return item;
	}

	function showDrops(campaigns) {
		const list = element('drops-list');
		const game = getCurrentGame().toLowerCase();
		const blocks = (campaigns || []).filter(campaign => game !== '' && campaign.gameName.toLowerCase() === game).map(campaign => {
			const block = create('div', 'drops-campaign');
			block.append(
				create('div', 'drops-campaign-name', [ campaign.gameName, campaign.name ].filter(Boolean).join(': ')),
				create('div', 'drops-campaign-end', getText('F1651', formatDate(campaign.endsAt))),
				...campaign.drops.map(createDropItem));
			return block;
		});
		list.replaceChildren(...blocks);
		showElement('following-drops', blocks.length !== 0);
	}

	// Called each time the window opens.
	function refresh() {
		if (_isLoading || now() - _loadedAt < freshDuration) {
			return;
		}
		_isLoading = true;
		if (element('following-list').children.length === 0) {
			showMessage('F1656');
		}
		Promise.allSettled([ getFollowedLive(), getDropsProgress() ]).then(([ followed, drops ]) => {
			_isLoading = false;
			if (followed.status === 'fulfilled') {
				_loadedAt = now();
				showChannels(followed.value);
			} else {
				showChannels({ channels: [], hasMore: false });
				showMessage('F1648');
			}
			showDrops(drops.status === 'fulfilled' ? drops.value : null);
		});
	}

	return { refresh };
}
