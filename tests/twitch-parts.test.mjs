// The self-contained parts of the Twitch client: the backup player type preference, Twitch's cookies,
// and the channel details read from Twitch's answer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCommon } from './harness.mjs';
import { loadModule } from './kit/modules.mjs';

const plain = value => JSON.parse(JSON.stringify(value));

async function loadBackupTypes(stored = null) {
	const { context } = await loadCommon();
	const written = [];
	context.localStorage = {
		getItem: key => key === 'tw5~backupPlayerType' ? stored : null,
		setItem: (key, value) => written.push([ key, value ])
	};
	return { backupTypes: await loadModule(context, 'src/player/twitch/backupTypes.js'), written };
}

test('backup player types are tried in a fixed order at first, the 1080p ones first', async () => {
	const { backupTypes } = await loadBackupTypes();
	// autoplay and picture-by-picture serve at most 360p, popout and frontpage the full ladder.
	assert.deepEqual([ ...backupTypes.BACKUP_PLAYER_TYPES ], [ 'popout', 'frontpage', 'autoplay', 'picture-by-picture' ]);
	assert.equal(backupTypes.getBackupPlayerType(), 'popout');
	assert.deepEqual([ ...backupTypes.getBackupPlayerTypes() ], [ 'popout', 'frontpage', 'autoplay', 'picture-by-picture' ]);
});

test('the last winning backup type is tried first, and remembered across page loads', async () => {
	const { backupTypes, written } = await loadBackupTypes();
	backupTypes.setBackupPlayerType('frontpage');
	assert.deepEqual([ ...backupTypes.getBackupPlayerTypes() ], [ 'frontpage', 'popout', 'autoplay', 'picture-by-picture' ]);
	assert.equal(backupTypes.getBackupPlayerType(), 'frontpage');
	assert.deepEqual(written, [ [ 'tw5~backupPlayerType', 'frontpage' ] ]);
	const { backupTypes: reloaded } = await loadBackupTypes('frontpage');
	assert.equal(reloaded.getBackupPlayerType(), 'frontpage');
	const { backupTypes: unknown } = await loadBackupTypes('removed-type');
	assert.equal(unknown.getBackupPlayerType(), 'popout', 'a stored type Twitch no longer has is ignored');
});

test('a 360p type that won never goes ahead of the full-quality types', async () => {
	const { backupTypes: reloaded } = await loadBackupTypes('autoplay');
	assert.deepEqual([ ...reloaded.getBackupPlayerTypes() ], [ 'popout', 'frontpage', 'autoplay', 'picture-by-picture' ], 'a winner stored before this change');
	assert.equal(reloaded.getBackupPlayerType(), 'popout', 'background sessions use a full-quality type too');
	reloaded.setBackupPlayerType('picture-by-picture');
	assert.deepEqual([ ...reloaded.getBackupPlayerTypes() ], [ 'popout', 'frontpage', 'picture-by-picture', 'autoplay' ], 'it leads the 360p types only');
});

async function loadCookies() {
	const { context, calls } = await loadCommon();
	return { cookies: await loadModule(context, 'src/player/twitch/cookies.js'), calls };
}

test('the login cookie gives the viewer, or nobody when it is missing or broken', async () => {
	const { cookies } = await loadCookies();
	const user = { id: '7', login: 'viewer', authToken: 'secret', displayName: 'Viewer' };
	assert.deepEqual(plain(cookies.parseAuthCookie(encodeURIComponent(JSON.stringify(user)))), user);
	const nobody = { id: '', login: '', authToken: '', displayName: '' };
	assert.deepEqual(plain(cookies.parseAuthCookie('')), nobody);
	assert.deepEqual(plain(cookies.parseAuthCookie('not json')), nobody);
	assert.deepEqual(plain(cookies.parseAuthCookie(encodeURIComponent(JSON.stringify({ id: '7' })))), nobody);
});

test('the GQL token cookie gives the token and when it expires', async () => {
	const { cookies } = await loadCookies();
	assert.deepEqual(plain(cookies.parseGqlTokenCookie(encodeURIComponent(JSON.stringify({ token: 'abc', expiresAfterMs: 1000 })))), [ 'abc', 1000 ]);
	assert.deepEqual(plain(cookies.parseGqlTokenCookie('')), [ '', 0 ]);
	assert.deepEqual(plain(cookies.parseGqlTokenCookie(encodeURIComponent(JSON.stringify({ token: 'abc', expiresAfterMs: .5 })))), [ '', 0 ]);
});

async function loadChannelMetadata() {
	const { context } = await loadCommon();
	return loadModule(context, 'src/player/twitch/channelMetadata.js');
}

const SUBSCRIPTION = { unavailable: 0, notSubscribed: 1, doNotNotify: 2, notify: 3 };

test('the channel answer becomes the panel\'s channel details', async () => {
	const { readChannelMetadata } = await loadChannelMetadata();
	const { channel, subscriptionCount } = readChannelMetadata({
		id: '1',
		displayName: 'Alpha',
		profileImageURL: 'https://cdn.test/a.png',
		description: 'Hi',
		broadcastSettings: { language: 'fr' },
		followers: { totalCount: 1500 },
		createdAt: '2020-01-02T00:00:00Z',
		primaryTeam: { name: 'team', displayName: 'The Team' },
		self: { canFollow: true, follower: { disableNotifications: false } }
	}, 'alpha');
	assert.deepEqual(plain(channel), {
		name: 'Alpha',
		avatarUrl: 'https://cdn.test/a.png',
		descriptionText: 'Hi',
		languageCode: 'fr',
		subscriberCount: 1500,
		channelCreatedAt: Date.parse('2020-01-02T00:00:00Z'),
		commandsMap: [ { address: 'https://www.twitch.tv/team/team', name: 'The Team' } ]
	});
	assert.equal(subscriptionCount, SUBSCRIPTION.notify);
});

test('missing channel details fall back, and the follow state is read', async () => {
	const { readChannelMetadata } = await loadChannelMetadata();
	const bare = readChannelMetadata({ id: '1', broadcastSettings: { language: 'OTHER' }, primaryTeam: null, self: null }, 'alpha');
	assert.equal(bare.channel.name, 'alpha');
	assert.equal(bare.channel.avatarUrl, 'player.svg#svg-missingavatar');
	assert.equal(bare.channel.languageCode, null);
	assert.deepEqual(plain(bare.channel.commandsMap), []);
	assert.equal(bare.subscriptionCount, SUBSCRIPTION.unavailable, 'not allowed to follow, such as one\'s own channel');
	assert.equal(readChannelMetadata({ id: '1', self: { canFollow: true, follower: null } }, 'a').subscriptionCount, SUBSCRIPTION.notSubscribed);
	assert.equal(readChannelMetadata({ id: '1', self: { canFollow: true, follower: { disableNotifications: true } } }, 'a').subscriptionCount, SUBSCRIPTION.doNotNotify);
});
