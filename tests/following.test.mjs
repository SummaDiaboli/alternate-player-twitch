// The viewer's followed live channels and drops progress, read from Twitch's answers. The fixtures
// follow the shape of real answers (checked 2026-12-15) with made-up names.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCommon } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';
import { createTwitch } from './twitch-harness.mjs';

const plain = value => JSON.parse(JSON.stringify(value));

function liveNode(login, viewersCount, extra = {}) {
	return {
		node: {
			id: `id-${login}`,
			login,
			displayName: login.toUpperCase(),
			profileImageURL: `https://cdn.test/${login}.png`,
			stream: { id: `s-${login}`, title: `${login} title`, viewersCount, type: 'live', game: { id: 'g', displayName: 'Some Game' }, ...extra }
		},
		cursor: login
	};
}
const followedAnswer = {
	data: {
		currentUser: {
			id: '1',
			follows: { totalCount: 80 },
			followedLiveUsers: {
				edges: [ liveNode('small', 12), liveNode('big', 5000), { node: { id: 'x', login: 'offline', displayName: 'Offline', profileImageURL: '', stream: null }, cursor: 'x' }, liveNode('nogame', 300, { game: null }) ],
				pageInfo: { hasNextPage: true }
			}
		}
	}
};

function drop(name, minutesRequired, minutesWatched, isClaimed) {
	return {
		id: `d-${name}`,
		name: ` ${name} `,
		requiredMinutesWatched: minutesRequired,
		benefitEdges: [ { benefit: { name: `${name} reward`, imageAssetURL: `https://cdn.test/${name}.png` } } ],
		self: { currentMinutesWatched: minutesWatched, isClaimed }
	};
}
const NOW = Date.parse('2026-12-15T12:00:00Z');
const dropsAnswer = {
	data: {
		currentUser: {
			inventory: {
				dropCampaignsInProgress: [
					{ id: 'late', name: 'Later campaign', endAt: '2026-12-27T09:59:59.999Z', game: { displayName: 'Game B' }, timeBasedDrops: [ drop('costume', 240, 32, false), drop('spray', 30, 30, true), drop('sticker', 60, 60, false) ] },
					{ id: 'soon', name: 'Soon campaign', endAt: '2026-12-15T13:59:59.999Z', game: { displayName: 'Game A' }, timeBasedDrops: [ drop('skin', 180, 9, false) ] },
					{ id: 'ended', name: 'Ended campaign', endAt: '2026-12-10T02:58:59.999Z', game: { displayName: 'Game C' }, timeBasedDrops: [ drop('potion', 30, 21, false) ] },
					{ id: 'done', name: 'All claimed', endAt: '2026-12-22T16:59:59.999Z', game: { displayName: 'Game D' }, timeBasedDrops: [ drop('emblem', 60, 60, true) ] }
				]
			}
		}
	}
};

async function loadReaders() {
	const { context } = await loadCommon();
	return {
		...await loadModule(context, 'src/player/twitch/following.js'),
		...await loadModule(context, 'src/player/twitch/drops.js')
	};
}

test('followed live channels are listed by viewers, without offline ones, with the current one marked', async () => {
	const { readFollowedLive } = await loadReaders();
	const { channels, hasMore } = plain(readFollowedLive(followedAnswer.data.currentUser, 'nogame'));
	assert.deepEqual(channels.map(channel => channel.login), [ 'big', 'nogame', 'small' ]);
	assert.deepEqual(channels[0], { login: 'big', name: 'BIG', avatarUrl: 'https://cdn.test/big.png', title: 'big title', gameName: 'Some Game', viewerCount: 5000, isCurrent: false });
	assert.equal(channels[1].gameName, '', 'no game');
	assert.equal(channels[1].isCurrent, true);
	assert.equal(hasMore, true);
});

test('an answer without the followed list is an error, not an empty list', async () => {
	const { readFollowedLive } = await loadReaders();
	assert.throws(() => readFollowedLive({ followedLiveUsers: null }, 'x'));
	assert.throws(() => readFollowedLive(null, 'x'));
});

test('drops progress keeps running campaigns with something left, soonest ending first', async () => {
	const { readDropsProgress } = await loadReaders();
	const campaigns = plain(readDropsProgress(dropsAnswer.data.currentUser, NOW));
	assert.deepEqual(campaigns.map(campaign => campaign.name), [ 'Soon campaign', 'Later campaign' ], 'ended and fully claimed campaigns left out');
	assert.deepEqual(campaigns[0], {
		name: 'Soon campaign', gameName: 'Game A', endsAt: Date.parse('2026-12-15T13:59:59.999Z'),
		drops: [ { name: 'skin', imageUrl: 'https://cdn.test/skin.png', minutesWatched: 9, minutesRequired: 180, isClaimed: false, isReady: false } ]
	});
	assert.deepEqual(campaigns[1].drops.map(({ name, isClaimed, isReady }) => [ name, isClaimed, isReady ]),
		[ [ 'sticker', false, true ], [ 'costume', false, false ] ], 'claimed drops left out; closest to done first, and reached but not claimed is ready');
});

test('drops closest to done come first, then the ones with the least left', async () => {
	const { readDropsProgress } = await loadReaders();
	const campaign = { id: 'c', name: 'C', endAt: '2026-12-27T00:00:00Z', game: { displayName: 'G' }, timeBasedDrops: [ drop('half', 60, 30, false), drop('fresh', 30, 0, false), drop('most', 240, 200, false), drop('alsohalf', 120, 60, false) ] };
	const [ { drops } ] = readDropsProgress({ inventory: { dropCampaignsInProgress: [ campaign ] } }, NOW);
	assert.deepEqual(drops.map(item => item.name), [ 'most', 'half', 'alsohalf', 'fresh' ]);
});

test('a drops answer without the inventory is an error', async () => {
	const { readDropsProgress } = await loadReaders();
	assert.throws(() => readDropsProgress({ inventory: null }, NOW));
});

const viewerCookie = { name: 'twilight-user', domain: '.twitch.tv', path: '/', value: encodeURIComponent(JSON.stringify({ id: '1', login: 'viewer', authToken: 'secret', displayName: 'Viewer' })) };

test('the followed list is asked for with Twitch\'s saved request and the viewer\'s login', async () => {
	const { twitch, sentRequests } = await createTwitch(() => ({}), {
		cookies: [ viewerCookie ],
		answer: body => body.operationName === 'FollowingLive_CurrentUser' ? followedAnswer : null
	});
	await twitch.startInternal('small');
	const { channels } = plain(await twitch.getFollowedLive(null));
	assert.deepEqual(channels.map(channel => channel.login), [ 'big', 'nogame', 'small' ]);
	const request = sentRequests.find(({ body }) => body.operationName === 'FollowingLive_CurrentUser');
	assert.equal(request.headers.Authorization, 'OAuth secret');
	assert.equal(request.headers['Client-Integrity'], undefined, 'no integrity token needed');
	assert.match(request.body.extensions.persistedQuery.sha256Hash, /^[0-9a-f]{64}$/);
	assert.deepEqual(request.body.variables, { imageWidth: 70, limit: 50, includeCostreaming: true });
});

test('drops progress is asked for with the viewer\'s login', async () => {
	const { twitch, sentRequests } = await createTwitch(() => ({}), {
		cookies: [ viewerCookie ],
		answer: body => /dropCampaignsInProgress/.test(body.query || '') ? dropsAnswer : null
	});
	await twitch.startInternal('small');
	const campaigns = await twitch.getDropsProgress(null);
	assert.ok(Array.isArray(campaigns));
	assert.equal(sentRequests.find(({ body }) => /dropCampaignsInProgress/.test(body.query || '')).headers.Authorization, 'OAuth secret');
});

test('a viewer who is not logged in gets nothing, and nothing is asked', async () => {
	const { twitch, sentRequests } = await createTwitch(() => ({}));
	await twitch.startInternal('small');
	assert.equal(await twitch.getFollowedLive(null), null);
	assert.equal(await twitch.getDropsProgress(null), null);
	assert.equal(sentRequests.length, 0);
});

test('when Twitch no longer knows the saved request, the list fails instead of showing nothing', async () => {
	const { twitch } = await createTwitch(() => ({}), {
		cookies: [ viewerCookie ],
		answer: () => ({ errors: [ { message: 'PersistedQueryNotFound' } ] })
	});
	await twitch.startInternal('small');
	await assert.rejects(twitch.getFollowedLive(null));
});

test('the split view, which plays no stream itself, still finds the viewer\'s login for the followed list', async () => {
	const { twitch, sentRequests } = await createTwitch(() => ({}), {
		cookies: [ viewerCookie ],
		answer: body => body.operationName === 'FollowingLive_CurrentUser' ? followedAnswer : null
	});
	const answer = await twitch.getFollowedLive(null);
	assert.equal(answer.channels.length, 3);
	assert.equal(sentRequests[0].headers.Authorization, 'OAuth secret');
});
