import { createHash } from 'node:crypto';

export const ROUTING = Object.freeze({
  euw: ['euw1', 'europe'], eune: ['eun1', 'europe'],
  na: ['na1', 'americas'], br: ['br1', 'americas'],
  lan: ['la1', 'americas'], las: ['la2', 'americas'],
  kr: ['kr', 'asia'], jp: ['jp1', 'asia'], oce: ['oc1', 'sea'],
  tr: ['tr1', 'europe'], ru: ['ru', 'europe'], sg: ['sg2', 'sea'],
  ph: ['ph2', 'sea'], th: ['th2', 'sea'], tw: ['tw2', 'sea'], vn: ['vn2', 'sea']
});

export class ApiError extends Error {
  constructor(status, code, message, retryAfter = 0) {
    super(message);
    Object.assign(this, { status, code, retryAfter });
  }
}

export function validateBlockInput(input, now = Date.now()) {
  const accountName = String(input?.accountName || '').trim();
  const parts = accountName.split('#');
  const region = String(input?.region || 'euw').trim().toLowerCase();
  const startedAt = Number(input?.startedAt);
  if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim() || accountName.length > 100) {
    throw new ApiError(400, 'INVALID_ACCOUNT', 'Enter the account as name#tag.');
  }
  if (!Object.hasOwn(ROUTING, region)) throw new ApiError(400, 'INVALID_REGION', 'Select a supported region.');
  if (!Number.isFinite(startedAt) || startedAt < now - 7 * 86400000 || startedAt > now + 60000) {
    throw new ApiError(400, 'INVALID_BLOCK', 'Start a new block; the saved block start is invalid or too old.');
  }
  return { gameName: parts[0].trim(), tagLine: parts[1].trim(), region, startedAt, force: input.force === true };
}

export function isRemake(match) {
  return match.info?.participants?.some(player => player.gameEndedInEarlySurrender === true) === true;
}

export class RiotClient {
  constructor({ fetchImpl = fetch, now = Date.now } = {}) {
    this.fetch = fetchImpl;
    this.now = now;
    this.cache = new Map();
    this.pending = new Map();
    this.cooldowns = new Map();
    this.assets = null;
    this.assetsPending = null;
  }

  async riot(host, path, apiKey, ttl = 0, force = false) {
    const credential = createHash('sha256').update(apiKey).digest('hex');
    const scope = `${credential}:${host}`;
    const key = `${scope}:${path}`;
    const wait = (this.cooldowns.get(scope) || 0) - this.now();
    if (wait > 0) throw new ApiError(429, 'RATE_LIMITED', 'Riot is rate limiting updates. Please wait before refreshing.', Math.ceil(wait / 1000));
    const cached = this.cache.get(key);
    if (!force && cached?.expires > this.now()) return cached.value;
    if (this.pending.has(key)) return this.pending.get(key);
    const request = (async () => {
      let response;
      try {
        response = await this.fetch(`https://${host}.api.riotgames.com${path}`, {
          headers: { 'X-Riot-Token': apiKey, Accept: 'application/json' },
          signal: AbortSignal.timeout(15000)
        });
      } catch {
        throw new ApiError(502, 'RIOT_UNAVAILABLE', 'Could not reach Riot. Your previous results have been kept.');
      }
      if (!response.ok) {
        if (response.status === 429) {
          const retryAfter = Math.max(1, Number(response.headers.get('Retry-After')) || 120);
          this.cooldowns.set(scope, this.now() + retryAfter * 1000);
          throw new ApiError(429, 'RATE_LIMITED', 'Riot is rate limiting updates. Please wait before refreshing.', retryAfter);
        }
        if ([401, 403].includes(response.status)) throw new ApiError(403, 'RIOT_KEY_REJECTED', 'Riot rejected the API key. Open the preview, paste a fresh key, and press Enter.');
        if (response.status === 404 && path.startsWith('/riot/account/')) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', 'Account not found. Check the full name#tag and region.');
        throw new ApiError(502, 'RIOT_UNAVAILABLE', 'Riot data is temporarily unavailable. Your previous results have been kept.');
      }
      let value;
      try { value = await response.json(); }
      catch { throw new ApiError(502, 'INVALID_RIOT_RESPONSE', 'Riot returned incomplete data. Try refreshing shortly.'); }
      // Match results can briefly be incomplete after a game. Do not freeze an
      // unfinished result in the long-lived completed-match cache.
      const matchDetail = /^\/lol\/match\/v5\/matches\/[^/]+$/.test(path);
      const complete = !matchDetail || (Array.isArray(value.info?.participants) && value.info.participants.length > 0 &&
        value.info.participants.every(player => typeof player.win === 'boolean') && Number.isFinite(value.info.gameStartTimestamp));
      if (ttl > 0 && complete) {
        if (this.cache.size >= 512) this.cache.delete(this.cache.keys().next().value);
        this.cache.set(key, { expires: this.now() + ttl, value });
      }
      return value;
    })();
    this.pending.set(key, request);
    try { return await request; }
    finally { this.pending.delete(key); }
  }

  async championAssets() {
    if (this.assets?.expires > this.now()) return this.assets;
    if (this.assetsPending) return this.assetsPending;
    this.assetsPending = (async () => {
      try {
        const versionsResponse = await this.fetch('https://ddragon.leagueoflegends.com/api/versions.json', { signal: AbortSignal.timeout(8000) });
        if (!versionsResponse.ok) throw new Error('Assets unavailable');
        const versions = await versionsResponse.json();
        const version = versions[0];
        if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid version');
        const championsResponse = await this.fetch(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`, { signal: AbortSignal.timeout(8000) });
        if (!championsResponse.ok) throw new Error('Assets unavailable');
        const champions = await championsResponse.json();
        const byId = new Map(Object.values(champions.data).map(champion => [Number(champion.key), champion]));
        this.assets = { version, byId, expires: this.now() + 86400000 };
      } catch {
        // Portrait availability must never prevent results from updating.
        this.assets = { version: '16.23.1', byId: new Map(), expires: this.now() + 300000 };
      }
      return this.assets;
    })();
    try { return await this.assetsPending; }
    finally { this.assetsPending = null; }
  }

  async validateKey(apiKey, region = 'euw') {
    if (!/^RGAPI-[a-zA-Z0-9-]+$/.test(apiKey)) throw new ApiError(400, 'INVALID_KEY', 'Paste a complete Riot API key.');
    const [platform] = ROUTING[region] || ROUTING.euw;
    await this.riot(platform, '/lol/status/v4/platform-data', apiKey, 0, true);
  }

  async block(input, apiKey) {
    if (!apiKey || !/^RGAPI-[a-zA-Z0-9-]+$/.test(apiKey)) {
      throw new ApiError(400, 'MISSING_KEY', 'Open the preview, paste a Riot API key, and press Enter.');
    }
    const settings = validateBlockInput(input, this.now());
    const [platform, regionalRoute] = ROUTING[settings.region];
    const name = encodeURIComponent(settings.gameName);
    const tag = encodeURIComponent(settings.tagLine);
    // Account-v1 accepts the account cluster nearest the platform.
    const accountRoute = regionalRoute === 'sea' ? 'asia' : regionalRoute;
    const account = await this.riot(accountRoute, `/riot/account/v1/accounts/by-riot-id/${name}/${tag}`, apiKey, 300000, settings.force);
    if (!account.puuid) throw new ApiError(502, 'INVALID_RIOT_RESPONSE', 'Riot returned incomplete account data.');
    const puuid = encodeURIComponent(account.puuid);
    const assetsPromise = this.championAssets();
    // Profile icons are summoner metadata, not part of the Riot account record.
    // A missing icon must not prevent rank and match updates.
    const profilePromise = this.riot(platform, `/lol/summoner/v4/summoners/by-puuid/${puuid}`, apiKey, 300000, settings.force).catch(() => null);
    const ranks = await this.riot(platform, `/lol/league/v4/entries/by-puuid/${puuid}`, apiKey, 30000, settings.force);
    if (!Array.isArray(ranks)) throw new ApiError(502, 'INVALID_RIOT_RESPONSE', 'Riot returned incomplete rank data.');
    const solo = ranks.find(rank => rank.queueType === 'RANKED_SOLO_5x5');

    // Read all IDs since the block started, then walk oldest first. Taking only
    // the latest three would replace game 1 when a fourth game was played.
    const ids = [];
    const pageSize = 100;
    for (let start = 0; ; start += pageSize) {
      const page = await this.riot(regionalRoute, `/lol/match/v5/matches/by-puuid/${puuid}/ids?queue=420&startTime=${Math.floor(settings.startedAt / 1000)}&start=${start}&count=${pageSize}`, apiKey, 15000, settings.force);
      if (!Array.isArray(page)) throw new ApiError(502, 'INVALID_RIOT_RESPONSE', 'Riot returned incomplete match history.');
      ids.push(...page);
      if (page.length < pageSize) break;
      if (start >= 900) throw new ApiError(400, 'BLOCK_TOO_LARGE', 'Start a new block to narrow the match history.');
    }
    const games = [];
    let ignoredRemakes = 0;
    for (const id of [...new Set(ids)].reverse()) {
      const match = await this.riot(regionalRoute, `/lol/match/v5/matches/${encodeURIComponent(id)}`, apiKey, 86400000);
      if (match.info?.queueId !== 420 || Number(match.info.gameStartTimestamp) < settings.startedAt) continue;
      if (isRemake(match)) { ignoredRemakes++; continue; }
      const player = match.info?.participants?.find(participant => participant.puuid === account.puuid);
      if (!player || typeof player.win !== 'boolean') throw new ApiError(502, 'INVALID_RIOT_RESPONSE', 'A match result is not ready yet. Try refreshing shortly.');
      games.push({ id, championId: player.championId, champion: player.championName, win: player.win, startedAt: match.info.gameStartTimestamp });
      if (games.length === 3) break;
    }
    games.sort((a, b) => a.startedAt - b.startedAt);
    const assets = await assetsPromise;
    const profile = await profilePromise;
    const profileIconId = Number.isInteger(profile?.profileIconId) && profile.profileIconId >= 0 ? profile.profileIconId : null;
    for (const game of games) {
      const champion = assets.byId.get(Number(game.championId));
      const file = champion?.image?.full || `${game.champion}.png`;
      game.champion = champion?.name || game.champion;
      game.iconUrl = /^[A-Za-z0-9]+\.png$/.test(file)
        ? `https://ddragon.leagueoflegends.com/cdn/${assets.version}/img/champion/${file}` : null;
    }
    return {
      account: {
        gameName: account.gameName || settings.gameName, tagLine: account.tagLine || settings.tagLine,
        profileIconId,
        profileIconUrl: profileIconId === null ? null : `https://ddragon.leagueoflegends.com/cdn/${assets.version}/img/profileicon/${profileIconId}.png`
      },
      region: settings.region,
      rank: solo ? { tier: solo.tier, division: solo.rank, lp: solo.leaguePoints ?? 0 } : null,
      startedAt: settings.startedAt,
      games,
      ignoredRemakes,
      fetchedAt: this.now()
    };
  }
}
