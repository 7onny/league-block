(() => {
  'use strict';

  const root = document.getElementById('league-block');
  if (!root) return;

  // Regional routing is independent of the Riot ID's #tag.
  const routing = Object.freeze({
    euw: ['euw1', 'europe'], eune: ['eun1', 'europe'],
    na: ['na1', 'americas'], br: ['br1', 'americas'],
    lan: ['la1', 'americas'], las: ['la2', 'americas'],
    kr: ['kr', 'asia'], jp: ['jp1', 'asia'],
    oce: ['oc1', 'sea'], tr: ['tr1', 'europe'], ru: ['ru', 'europe'],
    sg: ['sg2', 'sea'], ph: ['ph2', 'sea'], th: ['th2', 'sea'],
    tw: ['tw2', 'sea'], vn: ['vn2', 'sea']
  });
  let connectionSettings = null;
  let fontLink = null;
  let block = null;
  let blockKey = '';
  let generation = 0;
  let requestId = 0;
  let activeRequest = null;
  let timer = null;
  let retryAt = 0;
  let paused = false;
  let lastCommand = '';
  const POLL_MS = 60000;
  let trayVersion = null;
  let trayPollBusy = false;
  setInterval(async () => {
    if (!connectionSettings || trayPollBusy) return;
    trayPollBusy = true;
    const settings = connectionSettings;
    try {
      const response = await fetch(`${settings.bridgeUrl}/api/refresh-version`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(2500) });
      if (!response.ok) return;
      const { version } = await response.json();
      if (settings !== connectionSettings || !Number.isInteger(version)) return;
      const changed = trayVersion !== null && trayVersion !== version;
      trayVersion = version;
      if (changed) command('refresh', false);
    } catch { /* Normal refresh reports connection errors. */ }
    finally { trayPollBusy = false; }
  }, 3000);
  const status = document.getElementById('league-status');
  const refreshButton = document.getElementById('league-refresh');
  const avatar = document.getElementById('league-avatar');
  let failedAvatarUrl = null;
  avatar.addEventListener('error', () => {
    failedAvatarUrl = avatar.getAttribute('src');
    avatar.hidden = true;
  });

  function applyAppearance(fields) {
    const colour = String(fields.backgroundColour || '#101722').trim();
    root.style.setProperty('--surface', CSS.supports('color', colour) ? colour : '#101722');

    // Use the browser's resolved RGB value to keep text readable on light colours too.
    const rgb = getComputedStyle(root).backgroundColor.match(/[\d.]+/g);
    const light = rgb && Number(rgb[3] ?? 1) > 0.5 &&
      (0.2126 * Number(rgb[0]) + 0.7152 * Number(rgb[1]) + 0.0722 * Number(rgb[2])) > 160;
    root.style.setProperty('--ink', light ? '#17253a' : '#edf2f9');
    root.style.setProperty('--muted', light ? '#526276' : '#9baabe');
    root.style.setProperty('--win', light ? '#08724d' : '#8de1ba');
    root.style.setProperty('--loss', light ? '#a8324d' : '#f2a0b0');
    root.style.setProperty('--tile', light ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.055)');
    root.style.setProperty('--rule', light ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.12)');

    const candidate = String(fields.font || 'Inter').trim();
    const font = /^[\p{L}\p{N} _-]{1,80}$/u.test(candidate) ? candidate : 'Inter';
    root.style.setProperty('--widget-font', `"${font}", "Segoe UI", sans-serif`);
    if (!fontLink) {
      fontLink = document.createElement('link');
      fontLink.rel = 'stylesheet';
      document.head.appendChild(fontLink);
    }
    fontLink.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;500;600&display=swap`;
  }

  function londonDay(now = Date.now()) {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'
    });
    const parts = date => Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
    const date = parts(now);
    const midnight = Date.UTC(Number(date.year), Number(date.month) - 1, Number(date.day));
    const offsetHours = Number(parts(midnight).hour);
    return { day: `${date.year}-${date.month}-${date.day}`, startedAt: midnight - offsetHours * 3600000 };
  }

  function newBlock(startedAt = londonDay().startedAt) {
    return { version: 1, day: londonDay().day, startedAt, snapshot: null };
  }

  function storage() {
    if (window.SE_API?.store) return window.SE_API.store;
    return {
      async get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
      set(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
    };
  }

  async function saveBlock() {
    try { await Promise.resolve(storage().set(blockKey, block)); }
    catch { /* Results still work if persistence is temporarily unavailable. */ }
  }

  function validBlock(value) {
    const today = londonDay();
    return value?.version === 1 && value.day === today.day && Number.isFinite(value.startedAt) &&
      value.startedAt >= today.startedAt && value.startedAt <= Date.now() + 60000;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function render() {
    const snapshot = block?.snapshot;
    const avatarUrl = snapshot?.account?.profileIconUrl;
    const validAvatar = typeof avatarUrl === 'string' && /^https:\/\/ddragon\.leagueoflegends\.com\/cdn\/\d+\.\d+\.\d+\/img\/profileicon\/\d+\.png$/.test(avatarUrl);
    avatar.hidden = !validAvatar || avatarUrl === failedAvatarUrl;
    if (validAvatar) {
      avatar.alt = `${document.getElementById('league-account').textContent} profile icon`;
      if (avatar.getAttribute('src') !== avatarUrl) avatar.src = avatarUrl;
    } else {
      avatar.removeAttribute('src');
    }
    const games = snapshot?.games?.slice(0, 3) || [];
    const rank = snapshot?.rank;
    const tier = rank?.tier ? rank.tier[0] + rank.tier.slice(1).toLowerCase() : '';
    document.getElementById('league-rank').textContent = snapshot ?
      (rank ? `${tier}${['MASTER', 'GRANDMASTER', 'CHALLENGER'].includes(rank.tier) ? '' : ` ${rank.division}`}` : 'Unranked') : 'Rank —';
    document.getElementById('league-rank-detail').textContent = rank ? `${rank.lp} LP · Solo/Duo` : 'Solo/Duo';
    const slots = [];
    for (let i = 0; i < 3; i++) {
      const game = games[i];
      if (!game) {
        const slot = element('div', 'game pending');
        slot.setAttribute('aria-label', `Game ${i + 1}, unplayed`);
        slot.append(element('span', 'game-number', String(i + 1)), element('span', '', i === games.length ? 'Up next' : 'Not played'));
        slots.push(slot);
        continue;
      }
      const slot = element('div', `game completed ${game.win ? 'win' : 'loss'}`);
      slot.setAttribute('aria-label', `Game ${i + 1}, ${game.champion}, ${game.win ? 'win' : 'loss'}`);
      const portrait = element('div', 'portrait');
      portrait.append(element('span', 'portrait-fallback', String(game.champion || '?').slice(0, 1)));
      if (typeof game.iconUrl === 'string' && /^https:\/\/ddragon\.leagueoflegends\.com\/cdn\/\d+\.\d+\.\d+\/img\/champion\/[A-Za-z0-9]+\.png$/.test(game.iconUrl)) {
        const image = element('img');
        image.alt = game.champion;
        image.src = game.iconUrl;
        image.addEventListener('error', () => image.remove(), { once: true });
        portrait.append(image);
      }
      const copy = element('div', 'game-copy');
      copy.append(element('span', 'champion-name', game.champion), element('span', 'game-result', game.win ? 'WIN' : 'LOSS'));
      slot.append(portrait, copy);
      slots.push(slot);
    }
    document.getElementById('league-games').replaceChildren(...slots);
    const wins = games.filter(game => game.win).length;
    document.getElementById('league-progress').textContent = games.length === 3 ? 'BLOCK COMPLETE · 3/3' : `${games.length} OF 3 PLAYED`;
    document.getElementById('league-record').replaceChildren(element('span', 'record-win', `${wins}W`), element('span', 'record-separator', ' / '), element('span', 'record-loss', `${games.length - wins}L`));
  }

  function schedule(delay = POLL_MS) {
    clearTimeout(timer);
    if (connectionSettings && !paused) timer = setTimeout(() => refresh(), delay);
  }

  async function refresh(force = false) {
    if (!connectionSettings || !block) return;
    if (Date.now() < retryAt) {
      status.textContent = `Riot rate limit · retry in ${Math.ceil((retryAt - Date.now()) / 1000)}s`;
      schedule(Math.max(1000, retryAt - Date.now()));
      return;
    }
    if (activeRequest && !force) return;
    activeRequest?.abort();
    clearTimeout(timer);
    const current = ++requestId;
    const settingsGeneration = generation;
    const controller = new AbortController();
    activeRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 45000);
    root.setAttribute('aria-busy', 'true');
    refreshButton.textContent = '↻ Updating';
    status.textContent = block.snapshot ? 'Updating · previous results kept' : 'Connecting to Riot…';
    try {
      if (!validBlock(block)) {
        block = newBlock();
        render();
        await saveBlock();
      }
      const headers = { 'Content-Type': 'application/json' };
      if (connectionSettings.apiKey) headers['X-Riot-Token'] = connectionSettings.apiKey;
      const response = await fetch(`${connectionSettings.bridgeUrl}/api/block`, {
        method: 'POST', headers, credentials: 'omit', cache: 'no-store', signal: controller.signal,
        body: JSON.stringify({ accountName: connectionSettings.accountName, region: connectionSettings.region, startedAt: block.startedAt, force })
      });
      let data;
      try { data = await response.json(); }
      catch { throw new Error('The bridge returned an invalid response. Check it is running.'); }
      if (current !== requestId || settingsGeneration !== generation) return;
      if (!response.ok) {
        if (response.status === 429) retryAt = Date.now() + Math.max(1, Number(data.error?.retryAfter) || Number(response.headers.get('Retry-After')) || 120) * 1000;
        if (['RIOT_KEY_REJECTED', 'MISSING_KEY', 'ACCOUNT_NOT_FOUND'].includes(data.error?.code)) paused = true;
        throw new Error(data.error?.message || 'Could not update. Try Refresh now.');
      }
      if (data.startedAt !== block.startedAt || !Array.isArray(data.games) || data.games.some(game => typeof game.win !== 'boolean')) {
        throw new Error('The bridge returned incomplete results. Previous results kept.');
      }
      block.snapshot = data;
      paused = false;
      retryAt = 0;
      render();
      const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' }).format(data.fetchedAt);
      status.textContent = `Updated ${time}`;
      await saveBlock();
    } catch (error) {
      if (current !== requestId || settingsGeneration !== generation) return;
      if (error.name === 'AbortError') status.textContent = 'Update timed out · use Refresh now to retry';
      else if (error instanceof TypeError) status.textContent = 'Bridge unreachable · start start-widget.ps1 and allow local network access';
      else status.textContent = error.message;
    } finally {
      clearTimeout(timeout);
      if (current === requestId && settingsGeneration === generation) {
        activeRequest = null;
        root.setAttribute('aria-busy', 'false');
        refreshButton.textContent = '↻ Refresh';
        schedule(Math.max(POLL_MS, retryAt - Date.now()));
      }
    }
  }

  async function command(kind, broadcast = true) {
    if (!connectionSettings || !block) return;
    const settingsGeneration = generation;
    if (kind === 'new-block') {
      ++requestId;
      activeRequest?.abort();
      activeRequest = null;
      block = newBlock(Date.now());
      render();
      await saveBlock();
    }
    if (settingsGeneration !== generation) return;
    paused = false;
    if (broadcast && window.SE_API?.store) {
      lastCommand = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      try { window.SE_API.store.set(`${blockKey}Command`, { id: lastCommand, kind, at: Date.now() }); }
      catch { /* Local refresh remains available if command sharing fails. */ }
    }
    return refresh(true);
  }

  async function applySettings(fields) {
    trayVersion = null;
    const settingsGeneration = ++generation;
    ++requestId;
    clearTimeout(timer);
    activeRequest?.abort();
    activeRequest = null;
    connectionSettings = null;
    block = null;
    blockKey = '';
    paused = false;
    retryAt = 0;
    root.setAttribute('aria-busy', 'false');
    refreshButton.textContent = '↻ Refresh';
    applyAppearance(fields);
    const accountName = String(fields.accountName || '').trim();
    const separator = accountName.lastIndexOf('#');
    const gameName = accountName.slice(0, separator).trim();
    const tagLine = accountName.slice(separator + 1).trim();
    const region = String(fields.region || 'euw').trim().toLowerCase();
    const apiKey = String(fields.riotApiKey || '').trim();
    let bridgeUrl;
    try {
      bridgeUrl = new URL(fields.bridgeUrl || 'http://127.0.0.1:8787');
      if (bridgeUrl.username || bridgeUrl.password || bridgeUrl.search || bridgeUrl.hash || (bridgeUrl.protocol !== 'https:' && !(bridgeUrl.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(bridgeUrl.hostname)))) bridgeUrl = null;
    } catch { bridgeUrl = null; }

    // Never put field data into HTML, log it, or persist the Riot key in SE_API.store.
    document.getElementById('league-account').textContent = separator > 0 ? gameName : accountName;
    document.getElementById('league-tag').textContent = separator > 0 ? `#${tagLine}` : '';
    document.getElementById('league-region').textContent = region.toUpperCase();

    let message = '';
    if (separator <= 0 || !gameName || !tagLine || gameName.includes('#')) {
      message = 'Enter the account as name#tag in widget settings.';
    } else if (!Object.prototype.hasOwnProperty.call(routing, region)) {
      message = 'Select a supported region in widget settings.';
    } else if (!bridgeUrl) {
      message = 'Enter an HTTPS bridge URL, or a local http://127.0.0.1 address.';
    } else {
      const [platform, regionalRoute] = routing[region];
      connectionSettings = Object.freeze({ accountName, gameName, tagLine, apiKey, region, platform, regionalRoute, bridgeUrl: bridgeUrl.href.replace(/\/$/, '') });
      message = 'Loading block…';
    }
    status.textContent = message;
    render();
    window.dispatchEvent(new CustomEvent('league:settings-changed'));
    if (!connectionSettings) return;
    const identity = `${region}:${gameName.normalize('NFC').toLowerCase()}#${tagLine.normalize('NFC').toLowerCase()}`;
    blockKey = 'leagueBlockV1' + Array.from(identity, char => char.codePointAt(0).toString(16).padStart(6, '0')).join('');
    let saved;
    try { saved = await storage().get(blockKey); } catch { saved = null; }
    if (settingsGeneration !== generation) return;
    block = validBlock(saved) ? saved : newBlock();
    render();
    if (!saved || !validBlock(saved)) await saveBlock();
    if (settingsGeneration === generation) await refresh();
  }

  window.LeagueBlockWidget = Object.freeze({
    getConnectionSettings: () => connectionSettings ? { ...connectionSettings } : null,
    refresh: () => command('refresh'),
    startNewBlock: () => command('new-block')
  });
  refreshButton.addEventListener('click', () => command('refresh'));
  window.addEventListener('onEventReceived', event => {
    const { listener, event: data } = event.detail || {};
    if (listener === 'widget-button') {
      if (data?.field === 'refreshNow') command('refresh');
      if (data?.field === 'startNewBlock') command('new-block');
    }
    if (listener !== 'kvstore:update' || !blockKey) return;
    const update = data?.data;
    if (update?.key === `customWidget.${blockKey}Command` && update.value?.id !== lastCommand && Date.now() - update.value?.at < 30000) {
      lastCommand = update.value.id;
      if (update.value.kind === 'refresh') command('refresh', false);
    }
    if (update?.key === `customWidget.${blockKey}` && validBlock(update.value)) {
      const startChanged = block && block.startedAt !== update.value.startedAt;
      block = update.value;
      render();
      if (startChanged) { activeRequest?.abort(); activeRequest = null; refresh(true); }
    }
  });
  window.addEventListener('onWidgetLoad', event => applySettings(event.detail?.fieldData || {}));
})();
