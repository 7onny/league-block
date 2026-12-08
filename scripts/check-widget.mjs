import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createWidgetServer } from '../server/server.mjs';
import { ApiError } from '../server/riot-client.mjs';

// Optional browser QA. Supply PLAYWRIGHT_MODULE when using a bundled runtime.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const calls = [];
let mode = 'success';
let releaseSlow;
function sample(input) {
  return {
    account: { gameName: 'Test', tagLine: 'EUW', profileIconId: 685, profileIconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/profileicon/685.png' }, region: input.region,
    rank: { tier: 'DIAMOND', division: 'II', lp: 64 }, startedAt: input.startedAt,
    games: [
      { id: 'one', champion: 'Ahri', win: true, iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/champion/Ahri.png' },
      { id: 'two', champion: 'Orianna', win: false, iconUrl: 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/champion/Orianna.png' }
    ], fetchedAt: Date.parse('2026-12-08T12:00:00Z')
  };
}
const server = createWidgetServer({ apiKey: 'RGAPI-offline-browser-test', client: { async block(input) {
  calls.push(input);
  if (mode === 'error') throw new ApiError(502, 'RIOT_UNAVAILABLE', 'Riot data is temporarily unavailable. Your previous results have been kept.');
  if (mode === 'limited') throw new ApiError(429, 'RATE_LIMITED', 'Riot rate limit', 90);
  if (mode === 'slow') await new Promise(resolve => { releaseSlow = resolve; });
  return sample(input);
} } });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
const errors = [];
try {
  browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}) });
  const page = await browser.newPage({ viewport: { width: 630, height: 300 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install({ time: new Date('2026-12-08T12:00:00Z') });
  await page.goto(`${base}/overlay`);
  await page.waitForFunction(() => document.getElementById('league-rank').textContent === 'Diamond II');
  assert.equal(await page.locator('.completed').count(), 2);
  assert.equal(await page.locator('.pending').count(), 1);
  assert.equal(calls[0].startedAt, Date.parse('2026-12-08T00:00:00Z'));
  assert.equal(await page.locator('#league-record').textContent(), '1W / 1L');
  await page.locator('#league-avatar').waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const icon = document.getElementById('league-avatar');
    return icon.complete && icon.naturalWidth > 0;
  });
  const avatarPlacement = await page.locator('#league-avatar').evaluate(icon => {
    const name = document.querySelector('.account-name').getBoundingClientRect();
    const bounds = icon.getBoundingClientRect();
    return { gap: bounds.left - name.right, width: bounds.width, height: bounds.height };
  });
  assert.equal(avatarPlacement.width, 32);
  assert.equal(avatarPlacement.height, 32);
  assert.equal(avatarPlacement.gap, 10, 'avatar sits immediately beside the name');
  const originalStart = calls[0].startedAt;
  await page.evaluate(() => window.LeagueBlockWidget.refresh());
  await page.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
  assert.equal(calls.at(-1).force, true);
  assert.equal(calls.at(-1).startedAt, originalStart);

  const autoCount = calls.length;
  await page.clock.fastForward(61000);
  await page.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
  assert.ok(calls.length > autoCount, 'automatic refresh runs');

  mode = 'error';
  await page.evaluate(() => window.LeagueBlockWidget.refresh());
  await page.waitForFunction(() => document.getElementById('league-status').textContent.includes('temporarily unavailable'));
  assert.equal(await page.locator('.completed').count(), 2, 'failed update preserves progress');
  await page.reload();
  await page.waitForFunction(() => document.getElementById('league-status').textContent.includes('temporarily unavailable'));
  assert.equal(await page.locator('.completed').count(), 2, 'progress survives reload during an outage');

  mode = 'slow';
  await page.evaluate(() => { window.LeagueBlockWidget.refresh(); });
  await page.waitForFunction(() => document.getElementById('league-refresh').textContent.includes('Updating'));
  while (!releaseSlow) await new Promise(resolve => setTimeout(resolve, 10));
  mode = 'success';
  await page.evaluate(() => window.LeagueBlockWidget.refresh());
  await page.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
  releaseSlow();
  assert.equal(await page.locator('.completed').count(), 2, 'manual refresh recovers a stuck request');

  mode = 'limited';
  await page.evaluate(() => window.LeagueBlockWidget.refresh());
  await page.waitForFunction(() => document.getElementById('league-status').textContent.includes('rate limit'));
  const limitedCount = calls.length;
  await page.evaluate(() => window.LeagueBlockWidget.refresh());
  assert.equal(calls.length, limitedCount, 'manual refresh respects Retry-After');
  mode = 'success';
  await page.clock.fastForward(91000);
  await page.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
  assert.ok(calls.length > limitedCount);

  await page.evaluate(() => window.dispatchEvent(new CustomEvent('onEventReceived', { detail: { listener: 'widget-button', event: { field: 'startNewBlock' } } })));
  await page.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
  assert.ok(calls.at(-1).startedAt > originalStart, 'new-block control changes the start time');
  const newStart = calls.at(-1).startedAt;
  await page.reload();
  await page.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
  assert.equal(calls.at(-1).startedAt, newStart, 'manual block start survives reload');

  await mkdir(new URL('../output/', import.meta.url), { recursive: true });
  await page.screenshot({ path: fileURLToPath(new URL('../output/widget-dark.png', import.meta.url)) });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('onWidgetLoad', { detail: { fieldData: { accountName: 'Other Account#NA1', region: 'na', bridgeUrl: location.origin, backgroundColour: '#ffffff', font: 'Inter' } } })));
  await page.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
  assert.equal(await page.locator('#league-account').textContent(), 'Other Account');
  assert.equal(calls.at(-1).region, 'na');
  assert.equal(await page.locator('#league-block').evaluate(node => getComputedStyle(node).borderTopLeftRadius), '18px');
  assert.equal(await page.locator('#league-block').evaluate(node => getComputedStyle(node).borderBottomRightRadius), '18px');
  await page.screenshot({ path: fileURLToPath(new URL('../output/widget-light.png', import.meta.url)) });
  await page.setViewportSize({ width: 320, height: 360 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 320), 'no overflow at 320px');
  await page.screenshot({ path: fileURLToPath(new URL('../output/widget-narrow.png', import.meta.url)) });

  for (const [time, expected] of [
    ['2026-03-29T12:00:00Z', '2026-03-29T00:00:00Z'],
    ['2026-03-30T12:00:00Z', '2026-03-29T23:00:00Z'],
    ['2026-10-25T12:00:00Z', '2026-10-24T23:00:00Z'],
    ['2026-10-26T12:00:00Z', '2026-10-26T00:00:00Z']
  ]) {
    const dst = await browser.newPage();
    dst.on('pageerror', error => errors.push(error.message));
    await dst.clock.install({ time: new Date(time) });
    await dst.goto(`${base}/overlay`);
    await dst.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
    assert.equal(calls.at(-1).startedAt, Date.parse(expected), 'London day boundary at '+time);
    await dst.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS: browser rendering, auto/manual refresh, outage recovery, stuck-request recovery, rate limits, persistence, account switching, rounded corners, 320px layout and London DST boundaries.');
} finally {
  releaseSlow?.();
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
