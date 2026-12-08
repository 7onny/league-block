import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWidgetServer } from '../server/server.mjs';

async function bridge(t, options = {}) {
  const received = [];
  const server = createWidgetServer({ ...options, apiKey: 'RGAPI-server-test', client: { async block(input, key) { received.push({ input, key }); return { games: [], rank: null }; } } });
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
