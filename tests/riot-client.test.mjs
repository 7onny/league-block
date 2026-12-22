import test from 'node:test';
import assert from 'node:assert/strict';
import { RiotClient, validateBlockInput, isRemake } from '../server/riot-client.mjs';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const START = Date.parse('2026-12-08T00:00:00Z');
const INPUT = { accountName: 'Test Player#EUW', region: 'euw', startedAt: START };
const KEY = 'RGAPI-offline-test';
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function fixture({ history = ['m4', 'm3', 'm2', 'remake', 'm1'], ranks = [{ queueType: 'RANKED_SOLO_5x5', tier: 'DIAMOND', rank: 'II', leaguePoints: 64 }], brokenMatch = false, missingAssets = false } = {}) {
  const calls = [];
  const client = new RiotClient({ now: () => NOW, fetchImpl: async (input, init) => {
    const url = new URL(input);
    calls.push({ url, init });
    if (url.hostname === 'ddragon.leagueoflegends.com') {
      if (missingAssets) return json({}, 503);
      if (url.pathname.endsWith('versions.json')) return json(['16.23.1']);
      return json({ data: { Ahri: { key: '103', name: 'Ahri', image: { full: 'Ahri.png' } } } });
    }
    assert.equal(init.headers['X-Riot-Token'], KEY);
    assert.ok(!input.includes(KEY));
    if (url.pathname.includes('/accounts/by-riot-id/')) return json({ puuid: 'player', gameName: 'Test Player', tagLine: 'EUW' });
    if (url.pathname.includes('/summoners/by-puuid/')) return json({ profileIconId: 685 });
    if (url.pathname.includes('/entries/by-puuid/')) return json(ranks);
    if (url.pathname.endsWith('/ids')) {
      assert.equal(url.searchParams.get('queue'), '420');
      assert.equal(url.searchParams.get('startTime'), String(START / 1000));
      const start = Number(url.searchParams.get('start'));
      return json(history.slice(start, start + 100));
    }
    const id = url.pathname.split('/').at(-1);
    const sequence = Number(id.slice(1)) || 1.5;
    return json({ info: { queueId: 420, gameStartTimestamp: START + sequence * 1000000, gameDuration: id === 'm3' ? 200 : 1800,
      participants: [
        { puuid: 'player', championId: 103, championName: 'Ahri', win: brokenMatch ? undefined : id !== 'm2', gameEndedInEarlySurrender: false, gameEndedInSurrender: id === 'm2' },
        { puuid: 'opponent', win: id === 'm2', gameEndedInEarlySurrender: id === 'remake' }
      ]
    } });
  } });
  return { client, calls, setBroken(value) { brokenMatch = value; } };
}

test('takes first three valid games in order, skipping remakes from either team, not surrender losses or short valid games', async () => {
  const { client, calls } = fixture();
  const result = await client.block(INPUT, KEY);
  assert.deepEqual(result.games.map(game => game.id), ['m1', 'm2', 'm3']);
  assert.deepEqual(result.games.map(game => game.win), [true, false, true]);
  assert.equal(result.ignoredRemakes, 1);
  assert.deepEqual(result.rank, { tier: 'DIAMOND', division: 'II', lp: 64 });
  assert.equal(result.account.profileIconUrl, 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/profileicon/685.png');
  assert.ok(result.games.every(game => game.iconUrl.endsWith('/Ahri.png')));
  assert.ok(!calls.some(call => call.url.pathname.endsWith('/m4')));
  assert.ok(!JSON.stringify(result).includes(KEY));
  assert.equal(isRemake({ info: { participants: [{ gameEndedInEarlySurrender: true }] } }), true);
});

test('manual refresh bypasses rank/history caches but reuses completed match details', async () => {
  const { client, calls } = fixture();
  await client.block(INPUT, KEY);
  const before = calls.length;
  await client.block(INPUT, KEY);
  assert.equal(calls.length, before);
  await client.block({ ...INPUT, force: true }, KEY);
  const extra = calls.slice(before).map(call => call.url.pathname);
  assert.equal(extra.length, 4);
  assert.ok(extra.some(path => path.includes('/summoners/by-puuid/')));
  assert.ok(extra.some(path => path.includes('/entries/')));
  assert.ok(extra.some(path => path.endsWith('/ids')));
});

test('returns an empty block and unranked status when account has no ranked data', async () => {
  const { client } = fixture({ history: [], ranks: [] });
  const result = await client.block(INPUT, KEY);
  assert.deepEqual(result.games, []);
  assert.equal(result.rank, null);
});

test('portrait service failure does not prevent match/rank updates', async () => {
  const { client } = fixture({ missingAssets: true });
  const result = await client.block(INPUT, KEY);
  assert.equal(result.games.length, 3);
  assert.ok(result.games[0].iconUrl.includes('ddragon.leagueoflegends.com'));
});

test('incomplete match results are rejected rather than recorded as losses', async () => {
  const { client, setBroken } = fixture({ brokenMatch: true });
  await assert.rejects(client.block(INPUT, KEY), error => error.code === 'INVALID_RIOT_RESPONSE');
  setBroken(false);
  const recovered = await client.block(INPUT, KEY);
  assert.equal(recovered.games.length, 3, 'incomplete results are not stuck in the completed-match cache');
});

test('respects Retry-After even when refresh is forced; a different key has its own budget', async () => {
  let now = NOW;
  let calls = 0;
  const client = new RiotClient({ now: () => now, fetchImpl: async () => { calls++; return json({}, 429, { 'Retry-After': '60' }); } });
  await assert.rejects(client.riot('euw1', '/test', KEY), error => error.retryAfter === 60);
  await assert.rejects(client.riot('euw1', '/test', KEY, 0, true), error => error.code === 'RATE_LIMITED');
  assert.equal(calls, 1);
  await assert.rejects(client.riot('euw1', '/test', 'different-key'), error => error.code === 'RATE_LIMITED');
  assert.equal(calls, 2);
  now += 61000;
  await assert.rejects(client.riot('euw1', '/test', KEY), error => error.code === 'RATE_LIMITED');
  assert.equal(calls, 3);
});

test('deduplicates overlapping upstream requests', async () => {
  let calls = 0;
  let release;
  const client = new RiotClient({ fetchImpl: async () => { calls++; await new Promise(resolve => { release = resolve; }); return json({ value: 1 }); } });
  const first = client.riot('euw1', '/test', KEY);
  const second = client.riot('euw1', '/test', KEY);
  release();
  assert.deepEqual(await first, await second);
  assert.equal(calls, 1);
});

test('validates account, server and block start without deriving server from #tag', () => {
  assert.equal(validateBlockInput({ ...INPUT, accountName: 'Test#NA1' }, NOW).region, 'euw');
  for (const input of [{ ...INPUT, accountName: 'missing-tag' }, { ...INPUT, region: '__proto__' }, { ...INPUT, startedAt: 0 }, { ...INPUT, startedAt: NOW + 120000 }]) {
    assert.throws(() => validateBlockInput(input, NOW));
  }
});

test('rejected keys and network failures produce safe, actionable errors', async () => {
  const rejected = new RiotClient({ fetchImpl: async () => json({ secret: KEY }, 403) });
  await assert.rejects(rejected.riot('euw1', '/test', KEY), error => error.code === 'RIOT_KEY_REJECTED' && !error.message.includes(KEY));
  const unavailable = new RiotClient({ fetchImpl: async () => { throw new Error(KEY); } });
  await assert.rejects(unavailable.riot('euw1', '/test', KEY), error => error.code === 'RIOT_UNAVAILABLE' && !error.message.includes(KEY));
});

test('key validation checks Riot with the selected platform without requesting match history', async () => {
  const calls = [];
  const client = new RiotClient({ fetchImpl: async (url, init) => { calls.push({ url, init }); return json({ id: 'EUW1' }); } });
  await client.validateKey(KEY);
  assert.equal(calls[0].url, 'https://euw1.api.riotgames.com/lol/status/v4/platform-data');
  assert.equal(calls[0].init.headers['X-Riot-Token'], KEY);
  await assert.rejects(client.validateKey('missing-prefix'), error => error.code === 'INVALID_KEY');
  assert.equal(calls.length, 1);
  const rejected = new RiotClient({ fetchImpl: async () => json({}, 403) });
  await assert.rejects(rejected.validateKey(KEY), error => error.code === 'RIOT_KEY_REJECTED');
});
