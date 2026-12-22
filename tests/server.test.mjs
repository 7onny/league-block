import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWidgetServer } from '../server/server.mjs';
import { ApiError } from '../server/riot-client.mjs';

async function bridge(t, options = {}) {
  const received = [];
  const client = options.client || { async validateKey() {}, async block(input, key) { received.push({ input, key }); return { games: [], rank: null }; } };
  const server = createWidgetServer({ ...options, apiKey: 'RGAPI-server-test', client });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { base: `http://127.0.0.1:${server.address().port}`, received };
}

test('preview settings reach independent overlay clients, survive restart, and exclude credentials', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'league-settings-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, '.env'), 'OTHER_SETTING=keep\nRIOT_API_KEY=RGAPI-old\n');
  const { base, received } = await bridge(t, { directory });
  const settings = { accountName: 'Different#EUW', region: 'euw', backgroundColour: '#123456', font: 'Inter' };
  const post = (origin, input = settings) => fetch(`${base}/api/settings`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  assert.equal((await post('https://streamelements.com')).status, 403);
  assert.equal((await post(base, {})).status, 400);
  assert.equal((await post(base, { ...settings, riotApiKey: 'invalid-key' })).status, 400);
  assert.equal((await post(base, { ...settings, riotApiKey: 'RGAPI-replacement-test' })).status, 200);
  assert.deepEqual(await (await fetch(`${base}/api/settings`)).json(), settings);
  const envContent = await readFile(path.join(directory, '.env'), 'utf8');
  assert.ok(envContent.includes('OTHER_SETTING=keep'));
  assert.ok(envContent.includes('RIOT_API_KEY=RGAPI-replacement-test'));
  assert.ok(!envContent.includes('RGAPI-old'));
  assert.equal((await post(base, { ...settings, riotApiKey: '' })).status, 200);
  await fetch(`${base}/api/block`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(received.at(-1).key, 'RGAPI-replacement-test');
  assert.equal((await (await fetch(`${base}/api/refresh-version`)).json()).version, 1);
  const restarted = await bridge(t, { directory });
  assert.deepEqual(await (await fetch(`${restarted.base}/api/settings`)).json(), settings);
});

test('tray refresh signals connected widgets and rejects browser control requests', async t => {
  const { base } = await bridge(t);
  const version = async () => (await (await fetch(`${base}/api/refresh-version`)).json()).version;
  assert.equal(await version(), 0);
  assert.equal((await fetch(`${base}/api/refresh`, { method: 'POST', headers: { Origin: 'https://streamelements.com' } })).status, 403);
  assert.equal(await version(), 0);
  assert.equal((await fetch(`${base}/api/refresh`, { method: 'POST' })).status, 200);
  assert.equal(await version(), 1);
});

test('key-only updates validate, preserve settings, persist across restart and never return the key', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'league-key-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(path.join(directory, '.env'), '# Keep this comment\r\nOTHER_SETTING=keep\r\nRIOT_API_KEY=RGAPI-old\r\n');
  const checked = [];
  const { base, received } = await bridge(t, { directory, client: {
    async validateKey(key) { checked.push(key); },
    async block(input, key) { received.push({ input, key }); return { games: [] }; }
  } });
  const response = await fetch(`${base}/api/key`, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: '  RGAPI-new-key  ' }) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { updated: true });
  assert.deepEqual(checked, ['RGAPI-new-key']);
  assert.equal(await readFile(path.join(directory, '.env'), 'utf8'), '# Keep this comment\r\nOTHER_SETTING=keep\r\nRIOT_API_KEY=RGAPI-new-key\r\n');
  assert.deepEqual(await (await fetch(`${base}/api/settings`)).json(), {});
  assert.deepEqual(await (await fetch(`${base}/api/refresh-version`)).json(), { version: 1, keyVersion: 1 });
  await fetch(`${base}/api/block`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(received.at(-1).key, 'RGAPI-new-key');
  const { localApiKey } = await import('../server/server.mjs');
  if (!process.env.RIOT_API_KEY) assert.equal(await localApiKey(directory), 'RGAPI-new-key');
  assert.ok(!(await (await fetch(`${base}/health`)).text()).includes('RGAPI'));
  assert.equal((await fetch(`${base}/.env.tmp`)).status, 404);
});

test('rejected keys keep the previous key, file and refresh signal, and allow another attempt', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'league-key-reject-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const original = 'RIOT_API_KEY=RGAPI-server-test\n';
  await writeFile(path.join(directory, '.env'), original);
  const usedKeys = [];
  const { base } = await bridge(t, { directory, client: {
    async validateKey(key) { if (key === 'RGAPI-rejected') throw new ApiError(403, 'RIOT_KEY_REJECTED', 'Riot rejected the key.'); },
    async block(input, key) { usedKeys.push(key); return { games: [] }; }
  } });
  for (const [key, expected] of [['invalid', 400], ['RGAPI-rejected', 403]]) {
    const response = await fetch(`${base}/api/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: key }) });
    assert.equal(response.status, expected);
    assert.ok(!(await response.text()).includes(key));
    assert.equal(await readFile(path.join(directory, '.env'), 'utf8'), original);
    assert.deepEqual(await (await fetch(`${base}/api/refresh-version`)).json(), { version: 0, keyVersion: 0 });
  }
  await fetch(`${base}/api/block`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.deepEqual(usedKeys, ['RGAPI-server-test']);
  assert.equal((await fetch(`${base}/api/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: 'RGAPI-accepted' }) })).status, 200);
});

test('key updates reject other websites and malformed requests', async t => {
  const { base } = await bridge(t);
  assert.equal((await fetch(`${base}/api/key`, { method: 'POST', headers: { Origin: 'https://streamelements.com', 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: 'RGAPI-blocked' }) })).status, 403);
  assert.equal((await fetch(`${base}/api/key`, { method: 'POST', body: '{}' })).status, 415);
  for (const input of ['{}', '{invalid', JSON.stringify({ apiKey: '' }), JSON.stringify({ apiKey: { unexpected: true } })]) {
    assert.equal((await fetch(`${base}/api/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: input })).status, 400);
  }
});

test('StreamElements CORS preflight allows the private-network request', async t => {
  const { base } = await bridge(t);
  const response = await fetch(`${base}/api/block`, { method: 'OPTIONS', headers: { Origin: 'https://streamelements.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-riot-token', 'Access-Control-Request-Private-Network': 'true' } });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://streamelements.com');
  assert.equal(response.headers.get('Access-Control-Allow-Private-Network'), 'true');
});

test('supports local .env key fallback or an explicit widget key without echoing credentials', async t => {
  const { base, received } = await bridge(t);
  for (const token of [null, 'RGAPI-widget-test']) {
    const response = await fetch(`${base}/api/block`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Riot-Token': token } : {}) }, body: JSON.stringify({ accountName: 'Test#EUW' }) });
    assert.equal(response.status, 200);
    assert.ok(!(await response.text()).includes('RGAPI'));
  }
  assert.deepEqual(received.map(call => call.key), ['RGAPI-server-test', 'RGAPI-widget-test']);
});

test('denies unrelated websites and does not expose secret files', async t => {
  const { base, received } = await bridge(t);
  const denied = await fetch(`${base}/api/block`, { method: 'POST', headers: { Origin: 'https://unrelated.example', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(received.length, 0);
  for (const file of ['/.env', '/.env.example', '/server/server.mjs']) assert.equal((await fetch(base + file)).status, 404);
});

test('serves the real widget preview and validates JSON requests', async t => {
  const { base } = await bridge(t);
  const page = await (await fetch(base)).text();
  assert.ok(page.includes('id="league-refresh"'));
  assert.ok(!page.includes('<!-- WIDGET_HTML -->'));
  assert.ok(!page.includes('RGAPI-server-test'));
  assert.equal((await fetch(`${base}/api/block`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken' })).status, 400);
  assert.equal((await fetch(`${base}/api/block`, { method: 'POST', body: '{}' })).status, 415);
});
