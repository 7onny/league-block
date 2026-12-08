import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createWidgetServer } from '../server/server.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = fileURLToPath(new URL('../output/design-review/', import.meta.url));
await mkdir(output, { recursive: true });
const model = { outcomes: [], missing: false };
const champions = ['Ahri', 'Orianna', 'Syndra'];
const icon = 'https://ddragon.leagueoflegends.com/cdn/16.23.1/img/';
const server = createWidgetServer({ client: { async block(input) {
  return {
    account: { gameName: 'JonnyPlaysLive', tagLine: 'EUW', profileIconUrl: model.missing ? null : `${icon}profileicon/685.png` },
    rank: { tier: 'DIAMOND', division: 'II', lp: 64 }, startedAt: input.startedAt,
    games: model.outcomes.map((win, i) => ({ id: `${model.prefix || 'design'}-${i}`, champion: model.longChampions ? ['Aurelion Sol', 'Nunu & Willump', 'Twisted Fate'][i] : champions[i], win,
      iconUrl: model.missing ? null : `${icon}champion/${champions[i]}.png` })), fetchedAt: Date.now()
  };
} } });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
const errors = [];
const results = { cases: [], minContrast: Infinity, contrastChecks: 0, checks: [] };
try {
  browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}) });
  const page = await browser.newPage({ viewport: { width: 590, height: 360 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  const settings = { accountName: 'jonnyplayslive#euw', region: 'euw', bridgeUrl: base, backgroundColour: '#101722', font: 'Inter' };
  async function loaded(target = page) {
    await target.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
    await target.evaluate(() => document.fonts.ready);
    await target.waitForFunction(() => Array.from(document.querySelectorAll('#league-block img')).every(image => image.complete));
  }
  async function apply(changes = {}, fields = null, waitForImages = true) {
    Object.assign(model, changes);
    if (fields) {
      Object.assign(settings, fields);
      await page.evaluate(fieldData => window.dispatchEvent(new CustomEvent('onWidgetLoad', { detail: { fieldData } })), settings);
    } else await page.evaluate(() => window.LeagueBlockWidget.refresh());
    if (waitForImages) await loaded();
    else await page.waitForFunction(() => document.getElementById('league-status').textContent.startsWith('Updated'));
  }
  async function settled(target = page) {
    await target.waitForFunction(() => !document.querySelector('#league-block .result-arrived'));
  }
  async function screenshot(name) {
    await settled();
    await page.screenshot({ path: path.join(output, `${name}.png`), omitBackground: false });
    results.cases.push(name);
  }
  async function contrastCheck(name) {
    const checks = await page.evaluate(() => {
      const rgb = value => { const channels = value.match(/[\d.]+/g)?.map(Number); return channels?.length >= 3 ? [...channels.slice(0, 3), channels[3] ?? 1] : [0, 0, 0, 0]; };
      const blend = (a, b) => b.slice(0, 3).map((channel, i) => channel * b[3] + a[i] * (1 - b[3]));
      const luminance = values => values.slice(0, 3).map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0);
      const selectors = ['.eyebrow', '#league-region', '.account-name', '#league-tag', '#league-rank', '#league-rank-detail', '.game-sequence', '.game-result', '.champion-name', '.pending-label', '#league-progress', '#league-record span'];
      return Array.from(document.querySelectorAll(selectors.join(','))).filter(node => node.checkVisibility() && node.getClientRects().length).map(node => {
        const chain = [];
        for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) chain.unshift(ancestor);
        const background = chain.reduce((colour, ancestor) => blend(colour, rgb(getComputedStyle(ancestor).backgroundColor)), [255, 255, 255]);
        const style = getComputedStyle(node);
        const foreground = blend(background, rgb(style.color));
        const a = luminance(foreground), b = luminance(background);
        return { text: node.textContent, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), size: parseFloat(style.fontSize) };
      });
    });
    for (const check of checks) {
      assert.ok(check.ratio >= 4.5, `${name}: ${check.text} contrast ${check.ratio.toFixed(2)}:1`);
      assert.ok(check.size >= 11, `${name}: text below 11px`);
      results.minContrast = Math.min(results.minContrast, check.ratio);
    }
    results.contrastChecks += checks.length;
  }
  async function layoutCheck(width) {
    const layout = await page.evaluate(() => {
      const root = document.getElementById('league-block').getBoundingClientRect();
      const cards = Array.from(document.querySelectorAll('.game'), node => node.getBoundingClientRect().toJSON());
      const account = document.querySelector('.account-copy').getBoundingClientRect();
      const rank = document.querySelector('.rank').getBoundingClientRect();
      return { root: root.toJSON(), cards, overlap: account.right > rank.left, scroll: document.documentElement.scrollWidth, rankTop: rank.top, accountTop: account.top, headerHeight: document.querySelector('.account-header').getBoundingClientRect().height };
    });
    assert.ok(layout.scroll <= width, 'no horizontal overflow at '+width);
    assert.ok(!layout.overlap, 'account and rank do not overlap at '+width);
    assert.ok(layout.headerHeight <= 60, 'rank stays in the defined header at '+width);
    for (let i = 1; i < layout.cards.length; i++) assert.ok(layout.cards[i].x >= layout.cards[i - 1].right + 7.5, 'equal non-overlapping card spacing');
    assert.ok(layout.cards.every(card => Math.abs(card.width - layout.cards[0].width) < .1), 'three equal card widths');
  }

  await page.goto(`${base}/overlay`);
  await loaded();
  assert.equal(await page.locator('.next').count(), 1);
  assert.equal(await page.locator('.pending-label').first().textContent(), 'Next game');
  await screenshot('empty-dark');
  await contrastCheck('empty-dark');

  // Actual new-result animation: 220ms once; unchanged refreshes retain the node.
  await apply({ outcomes: [true] }, null, false);
  assert.equal(await page.locator('.result-arrived').count(), 1);
  assert.equal(await page.locator('.result-arrived').evaluate(node => getComputedStyle(node).animationDuration), '0.22s');
  await settled();
  await page.evaluate(() => { window.designResultNode = document.querySelector('.completed'); });
  await apply();
  assert.ok(await page.evaluate(() => window.designResultNode === document.querySelector('.completed')));
  assert.equal(await page.locator('.result-arrived').count(), 0);
  results.checks.push('New results animate once for 220ms; unchanged updates reuse the card and do not replay.');
  await screenshot('one-win');
  await apply({ outcomes: [true, false] });
  await screenshot('partial-dark');
  await contrastCheck('partial-dark');
  await layoutCheck(590);
  assert.equal(await page.locator('.game-result').first().evaluate(node => getComputedStyle(node).fontSize), '14px');
  assert.equal(await page.locator('.portrait').first().evaluate(node => getComputedStyle(node).width), '48px');
  assert.equal(await page.locator('#league-record').evaluate(node => getComputedStyle(node).fontSize), '24px');
  assert.equal(await page.locator('.game-sequence').allTextContents().then(values => values.join(',')), '01,02,03');

  await apply({ outcomes: [true, false, true] });
  await screenshot('complete-mixed');
  assert.equal(await page.locator('#league-progress').textContent(), 'Block complete');
  assert.equal(await page.locator('.next').count(), 0);
  await apply();
  assert.equal(await page.locator('.result-arrived').count(), 0, 'completed block stays still');
  await apply({ outcomes: [true, true, true] });
  await screenshot('all-wins');
  await contrastCheck('all-wins');
  await apply({ outcomes: [false, false, false] });
  await screenshot('all-losses');
  await contrastCheck('all-losses');

  await apply({ outcomes: [true, false], missing: true, longChampions: true }, { accountName: 'LongLeagueName16#LONGTAG' });
  await screenshot('long-names-missing-portraits');
  assert.equal(await page.locator('.portrait img').count(), 0);
  assert.equal(await page.locator('.portrait-fallback').count(), 2);
  assert.equal(await page.locator('.completed').first().getAttribute('aria-label'), 'Game 1, Aurelion Sol, win');
  await layoutCheck(590);

  await apply({ missing: false, longChampions: false }, { accountName: 'jonnyplayslive#euw', backgroundColour: '#ffffff' });
  await screenshot('partial-light');
  await contrastCheck('partial-light');
  await apply({}, { backgroundColour: '#777777' });
  await contrastCheck('custom-grey');
  await screenshot('custom-grey');

  for (const width of [440, 400, 375, 320]) {
    await page.setViewportSize({ width, height: 380 });
    await apply({}, { backgroundColour: '#101722', accountName: 'LongLeagueName16#LONGTAG' });
    await layoutCheck(width);
    await contrastCheck('compact-'+width);
    assert.equal(await page.locator('.champion-name').first().evaluate(node => getComputedStyle(node).display), 'none');
    assert.equal(await page.locator('.game-result').first().evaluate(node => getComputedStyle(node).fontSize), '14px');
    await screenshot('compact-'+width);
  }
  // Container queries must work inside a large OBS/StreamElements viewport too.
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.locator('.widget-frame').evaluate(node => { node.style.width = '366px'; });
  assert.equal(await page.locator('.champion-name').first().evaluate(node => getComputedStyle(node).display), 'none');
  await page.locator('.widget-frame').evaluate(node => { node.style.width = ''; });
  results.checks.push('Compact tiles work at 320/375/400/440 source widths and in a narrow container inside a 1920px viewport.');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await apply({ outcomes: [true, false, true], prefix: 'reduced-motion' });
  assert.equal(await page.locator('.result-arrived').count(), 0);
  results.checks.push('Reduced-motion preference prevents new-result animation.');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await apply();
  assert.equal(await page.locator('.result-arrived').count(), 0, 'old results do not animate when motion is re-enabled');

  if (process.env.GAMEPLAY_FRAME) {
    if (!process.env.FFMPEG_PATH) throw new Error('Set FFMPEG_PATH to the Playwright FFmpeg recording helper for playback-frame verification.');
    const frame = path.resolve(process.env.GAMEPLAY_FRAME);
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: output, size: { width: 1280, height: 720 } } });
    const stream = await context.newPage();
    stream.on('pageerror', error => errors.push(error.message));
    await stream.route('**/design-gameplay.png', route => route.fulfill({ path: frame, contentType: 'image/png' }));
    Object.assign(model, { outcomes: [], missing: false });
    await stream.goto(`${base}/overlay`);
    await loaded(stream);
    await stream.evaluate(base => {
      const image = document.createElement('img');
      image.src = base + '/design-gameplay.png'; image.id = 'design-gameplay'; image.alt = '';
      document.body.prepend(image);
    }, base);
    await stream.addStyleTag({ content: '#design-gameplay{position:absolute;inset:0;width:1920px;height:1080px;object-fit:cover;} .widget-frame{position:absolute;left:12px;bottom:12px;}' });
    await stream.waitForFunction(() => document.getElementById('design-gameplay').complete);
    await stream.waitForTimeout(800);
    for (const outcomes of [[true], [true, false], [true, false, true]]) {
      model.outcomes = outcomes;
      await stream.evaluate(() => window.LeagueBlockWidget.refresh());
      await loaded(stream);
      await settled(stream);
      if (outcomes.length === 2) {
        await stream.screenshot({ path: path.join(output, 'gameplay-bright-1080.png') });
        await stream.screenshot({ path: path.join(output, 'gameplay-widget-detail.png'), clip: { x: 12, y: 1080 - 12 - await stream.locator('.widget-frame').evaluate(node => node.getBoundingClientRect().height), width: 576, height: await stream.locator('.widget-frame').evaluate(node => node.getBoundingClientRect().height) } });
      }
      await stream.waitForTimeout(1000);
    }
    await stream.screenshot({ path: path.join(output, 'gameplay-complete-1080.png') });
    await stream.locator('.widget-frame').evaluate(node => { node.style.bottom = 'auto'; node.style.top = '112px'; });
    await stream.screenshot({ path: path.join(output, 'gameplay-dark-1080.png') });
    await stream.waitForTimeout(800);
    const video = stream.video();
    await context.close();
    await video.saveAs(path.join(output, 'gameplay-preview-720p.webm'));

    // Inspect the encoded playback itself rather than only a scaled screenshot.
    const playback = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await playback.route('**/design-playback.webm', route => route.fulfill({ path: path.join(output, 'gameplay-preview-720p.webm'), contentType: 'video/webm' }));
    await playback.goto(`${base}/overlay`);
    await loaded(playback);
    await playback.evaluate(base => {
      document.body.replaceChildren();
      const video = document.createElement('video');
      video.id = 'playback'; video.src = base + '/design-playback.webm'; video.muted = true;
      video.style.cssText = 'display:block;width:1280px;height:720px;';
      document.body.append(video);
    }, base);
    await playback.waitForFunction(() => document.getElementById('playback').readyState >= 2);
    const dimensions = await playback.evaluate(() => {
      const video = document.getElementById('playback');
      return { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
    });
    assert.equal(dimensions.width, 1280);
    assert.equal(dimensions.height, 720);
    // Extract an actual encoded frame. A paused headless video element can
    // retain its first compositor frame even after a successful seek.
    execFileSync(process.env.FFMPEG_PATH, ['-hide_banner', '-loglevel', 'error', '-ss', String(Math.max(0, dimensions.duration - 1.5)), '-i', path.join(output, 'gameplay-preview-720p.webm'), '-frames:v', '1', '-update', '1', '-y', path.join(output, 'gameplay-playback-720p.png')], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    results.video = dimensions;
    results.checks.push('Reviewed the supplied gameplay frame over bright terrain and dark brush at 530px, and encoded/decoded a 1280×720 playback preview.');
    await playback.close();
  }

  assert.deepEqual(errors, []);
  results.minContrast = Math.floor(results.minContrast * 100) / 100;
  await writeFile(path.join(output, 'report.json'), JSON.stringify(results, null, 2));
  const gallery = results.cases.map(name => `<figure><figcaption>${name.replaceAll('-', ' ')}</figcaption><img src="${name}.png" alt="${name.replaceAll('-', ' ')}"></figure>`).join('');
  await writeFile(path.join(output, 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Widget design review</title><style>body{margin:32px;background:#0b111b;color:#eef2f8;font:16px/1.5 system-ui}h1{font-size:24px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:24px}figure{margin:0}figcaption{margin-bottom:8px}img,video{display:block;max-width:100%;height:auto}section{margin:32px 0}a{color:#accfea}</style><h1>Widget design review</h1><p>Sample match data · minimum checked text contrast ${results.minContrast}:1 across ${results.contrastChecks} text checks.</p><main>${gallery}</main>${results.video ? '<section><h2>Actual gameplay frame · 720p playback</h2><video controls src="gameplay-preview-720p.webm"></video><p>530px widget on a 1920×1080 frame, downscaled to 1280×720.</p><img src="gameplay-playback-720p.png" alt="Decoded 720p playback frame"></section>' : ''}</html>`);
  console.log(JSON.stringify({ pass: true, cases: results.cases.length, minContrast: results.minContrast, contrastChecks: results.contrastChecks, video: results.video, output }));
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
