import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, cp, readFile, rm, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { createWidgetServer } from '../server/server.mjs';
import { ApiError } from '../server/riot-client.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const directory = await mkdtemp(path.join(os.tmpdir(), 'league-key-browser-'));
await cp(new URL('../streamelements/', import.meta.url), path.join(directory, 'streamelements'), { recursive: true });
const oldKey = 'RGAPI-browser-old';
const firstKey = 'RGAPI-browser-new-one';
const secondKey = 'RGAPI-browser-new-two';
const slowKey = 'RGAPI-browser-slow';
const usedKeys = [];
const rejected = new Set();
const limited = new Set();
const checked = [];
let releaseValidation;
const releaseBootstrap = [];
const server = createWidgetServer({ directory, apiKey: oldKey, client: {
  async validateKey(key) {
    checked.push(key);
    if (key === 'RGAPI-rejected') throw new ApiError(403, 'RIOT_KEY_REJECTED', 'Riot rejected the key.');
    if (key === slowKey) await new Promise(resolve => { releaseValidation = resolve; });
  },
  async block(input, key) {
    usedKeys.push(key);
    if (rejected.has(key)) throw new ApiError(403, 'RIOT_KEY_REJECTED', 'Replace the expired key.');
    if (limited.has(key)) throw new ApiError(429, 'RATE_LIMITED', 'Riot rate limit.', 120);
    return { account: { gameName: 'Test', tagLine: 'EUW' }, rank: { tier: 'GOLD', division: 'IV', lp: 9 }, startedAt: input.startedAt,
      games: [{ id: 'one', champion: 'Ahri', win: true }, { id: 'two', champion: 'Orianna', win: false }], fetchedAt: Date.now() };
  }
} });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}) });
  // OBS and the desktop preview deliberately use independent storage contexts.
  const previewContext = await browser.newContext();
  const obsContext = await browser.newContext({ viewport: { width: 590, height: 290 } });
  for (const context of [previewContext, obsContext]) await context.route('https://fonts.googleapis.com/**', route => route.abort());
  // The key control must work before the slower account settings finish loading.
  const early = await previewContext.newPage();
  await early.route('**/fields.json', route => new Promise(resolve => {
    releaseBootstrap.push(() => route.continue().then(resolve).catch(resolve));
  }));
  await early.goto(base, { waitUntil: 'domcontentloaded' });
  await early.locator('#preview-key').fill(oldKey);
  await early.locator('#preview-key').press('Enter');
  await early.waitForFunction(() => document.getElementById('preview-key-status').textContent.startsWith('API key updated'), null, { timeout: 1500 });
  releaseBootstrap.forEach(release => release());
  await early.close();
  const preview = await previewContext.newPage();
  const obs = await obsContext.newPage();
  const errors = [];
  for (const page of [preview, obs]) {
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.install({ time: new Date('2026-12-08T12:00:00Z') });
  }
  const ready = page => page.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
  await preview.goto(base);
  await ready(preview);
  await obs.goto(`${base}/overlay`);
  await ready(obs);
  const blockStart = await obs.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(key => key.startsWith('leagueBlockV1')))).startedAt);
  rejected.add(oldKey);
  await obs.evaluate(() => window.LeagueBlockWidget.refresh());
  await obs.waitForFunction(() => document.getElementById('league-status').textContent.includes('expired'));
  assert.equal(await obs.locator('.completed').count(), 2);

  // Enter in the key form works even with incomplete unrelated account fields.
  await preview.locator('#preview-account').fill('');
  await preview.locator('#preview-key').fill(`  ${firstKey}  `);
  await preview.locator('#preview-key').press('Enter');
  await preview.waitForFunction(() => document.getElementById('preview-key-status').textContent.startsWith('API key updated'));
  assert.equal(await preview.locator('#preview-key').inputValue(), '');
  await ready(preview);
  await obs.clock.fastForward(3100); // Also covers a key change before its first poll.
  await ready(obs);
  assert.equal(usedKeys.at(-1), firstKey);
  assert.equal(await obs.locator('#league-record').textContent(), '1W / 1L');
  assert.equal(await obs.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find(key => key.startsWith('leagueBlockV1')))).startedAt), blockStart);
  assert.deepEqual(await (await fetch(`${base}/api/settings`)).json(), {});

  const savedBeforeRejection = await readFile(path.join(directory, '.env'), 'utf8');
  await preview.locator('#preview-key').fill('RGAPI-rejected');
  await preview.locator('#preview-key').press('Enter');
  await preview.waitForFunction(() => document.getElementById('preview-key-status').dataset.error === 'true');
  assert.equal(await preview.locator('#preview-key').inputValue(), 'RGAPI-rejected');
  assert.equal(await readFile(path.join(directory, '.env'), 'utf8'), savedBeforeRejection);
  assert.equal(await preview.locator('#preview-save-key').isEnabled(), true);

  // A new credential is not held back by the previous credential's cooldown.
  limited.add(firstKey);
  await obs.evaluate(() => window.LeagueBlockWidget.refresh());
  await obs.waitForFunction(() => document.getElementById('league-status').textContent.includes('rate limit'));
  await preview.locator('#preview-key').fill(secondKey);
  await preview.locator('#preview-key').press('Enter');
  await preview.waitForFunction(() => document.getElementById('preview-key-status').textContent.startsWith('API key updated'));
  await obs.clock.fastForward(3100);
  await ready(obs);
  assert.equal(usedKeys.at(-1), secondKey);
  assert.equal(await obs.locator('.completed').count(), 2);

  await preview.locator('#preview-key').fill(slowKey);
  await preview.locator('#preview-key').press('Enter');
  await preview.waitForFunction(() => document.getElementById('preview-save-key').disabled);
  while (!releaseValidation) await new Promise(resolve => setTimeout(resolve, 10));
  await preview.locator('#preview-key').press('Enter');
  assert.equal(checked.filter(key => key === slowKey).length, 1, 'duplicate Enter does not submit twice');
  releaseValidation();
  await preview.waitForFunction(() => document.getElementById('preview-key-status').textContent.startsWith('API key updated'));
  await obs.clock.fastForward(3100);
  await ready(obs);
  assert.equal(usedKeys.at(-1), slowKey);

  for (const page of [preview, obs]) {
    assert.ok(await page.evaluate(() => !JSON.stringify(localStorage).includes('RGAPI-')));
    assert.equal(await page.locator('#preview-key').inputValue(), '');
  }
  const output = fileURLToPath(new URL('../output/', import.meta.url));
  await mkdir(output, { recursive: true });
  await preview.locator('#api-key-form').screenshot({ path: path.join(output, 'key-update-preview.png') });
  await preview.reload();
  await ready(preview);
  assert.equal(await preview.locator('#preview-key').inputValue(), '');
  assert.equal(usedKeys.at(-1), slowKey);
  await preview.setViewportSize({ width: 375, height: 900 });
  assert.ok(await preview.evaluate(() => document.documentElement.scrollWidth <= 375), 'key controls fit a narrow screen');
  assert.deepEqual(errors, []);
  console.log('PASS: Enter updates the shared key, independent OBS recovers from an expired key and old cooldown, blocks are preserved, invalid keys are kept out, duplicate submits are blocked, and keys stay out of browser storage.');
} finally {
  releaseBootstrap.forEach(release => release());
  releaseValidation?.();
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  // Only the generated, task-owned temporary directory is removed.
  assert.ok(path.basename(directory).startsWith('league-key-browser-') && path.dirname(directory) === os.tmpdir());
  await rm(directory, { recursive: true, force: true });
}
