import http from 'node:http';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { ApiError, RiotClient } from './riot-client.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

export async function localApiKey(directory = projectRoot) {
  if (process.env.RIOT_API_KEY) return process.env.RIOT_API_KEY.trim();
  try {
    const content = await readFile(path.join(directory, '.env'), 'utf8');
    const line = content.split(/\r?\n/).find(value => /^\s*RIOT_API_KEY\s*=/.test(value));
    return line?.replace(/^\s*RIOT_API_KEY\s*=\s*/, '').trim().replace(/^(["'])(.*)\1$/, '$2') || '';
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

export function allowedOrigin(origin) {
  if (!origin) return true; // Native local tools do not send an Origin header.
  try {
    const url = new URL(origin);
    return (url.protocol === 'https:' && (url.hostname === 'streamelements.com' || url.hostname.endsWith('.streamelements.com'))) ||
      (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  } catch { return false; }
}

async function jsonBody(request) {
  let length = 0;
  const chunks = [];
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 4096) throw new ApiError(413, 'BODY_TOO_LARGE', 'Request too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new ApiError(400, 'INVALID_JSON', 'Invalid JSON request.'); }
}

export function createWidgetServer({ client = new RiotClient(), apiKey = '', directory = projectRoot } = {}) {
  let refreshVersion = 0;
  let keyVersion = 0;
  let keyTask = Promise.resolve();
  function updateApiKey(value, region = 'euw') {
    const newKey = typeof value === 'string' ? value.trim() : '';
    if (!/^RGAPI-[a-zA-Z0-9-]+$/.test(newKey) || newKey.length > 200) throw new ApiError(400, 'INVALID_KEY', 'Paste a complete Riot API key.');
    const update = keyTask.then(async () => {
      await client.validateKey(newKey, region);
      const envPath = path.join(directory, '.env');
      let content = '';
      try { content = await readFile(envPath, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const newline = content.includes('\r\n') ? '\r\n' : '\n';
      let replaced = false;
      const lines = content.split(/\r?\n/).filter(line => {
        if (!/^\s*RIOT_API_KEY\s*=/.test(line)) return true;
        if (replaced) return false;
        replaced = true;
        return true;
      }).map(line => /^\s*RIOT_API_KEY\s*=/.test(line) ? `RIOT_API_KEY=${newKey}` : line);
      while (lines.at(-1) === '') lines.pop();
      if (!replaced) lines.push(`RIOT_API_KEY=${newKey}`);
      await writeFile(`${envPath}.tmp`, lines.join(newline) + newline, { encoding: 'utf8', mode: 0o600 });
      await rename(`${envPath}.tmp`, envPath);
      apiKey = newKey;
      keyVersion++;
      refreshVersion++;
    });
    // A failed update must not block the next attempt or replace the active key.
    keyTask = update.catch(() => {});
    return update;
  }
  const settingsPath = path.join(directory, '.local-widget-settings.json');
  let settingsTask = readFile(settingsPath, 'utf8').then(JSON.parse).catch(error => {
    if (error.code === 'ENOENT') return {};
    throw error;
  });
  return http.createServer(async (request, response) => {
    const origin = request.headers.origin;
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    function json(status, data, extra = {}) {
      response.writeHead(status, { ...headers, ...extra, 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(data));
    }
    try {
      const host = new URL(`http://${request.headers.host || ''}`).hostname;
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(host) || !allowedOrigin(origin)) {
        return json(403, { error: { code: 'ORIGIN_DENIED', message: 'This local bridge accepts only local previews and StreamElements overlays.' } });
      }
      if (origin) headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Content-Type, X-Riot-Token';
      headers['Access-Control-Allow-Private-Network'] = 'true';
      headers['Access-Control-Expose-Headers'] = 'Retry-After';
      const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
      if (request.method === 'OPTIONS') { response.writeHead(204, headers); return response.end(); }
      if (request.method === 'GET' && pathname === '/health') return json(200, { ok: true, configured: Boolean(apiKey), service: 'league-block-bridge' });
      if (request.method === 'POST' && pathname === '/api/key') {
        if (origin && origin !== `http://${request.headers.host}`) return json(403, { error: { code: 'LOCAL_CONTROL_ONLY', message: 'Update your key in the local preview.' } });
        if (!request.headers['content-type']?.startsWith('application/json')) throw new ApiError(415, 'INVALID_CONTENT_TYPE', 'Use application/json.');
        const input = await jsonBody(request);
        const settings = await settingsTask.catch(() => ({}));
        await updateApiKey(input?.apiKey, settings.region);
        return json(200, { updated: true });
      }
      if (request.method === 'GET' && pathname === '/api/settings') return json(200, await settingsTask);
      if (request.method === 'POST' && pathname === '/api/settings') {
        if (origin && origin !== `http://${request.headers.host}`) return json(403, { error: { code: 'LOCAL_CONTROL_ONLY', message: 'Change settings in the local preview.' } });
        if (!request.headers['content-type']?.startsWith('application/json')) throw new ApiError(415, 'INVALID_CONTENT_TYPE', 'Use application/json.');
        const input = await jsonBody(request);
        const newKey = String(input?.riotApiKey || '').trim();
        if (newKey && !/^RGAPI-[a-zA-Z0-9-]+$/.test(newKey)) throw new ApiError(400, 'INVALID_KEY', 'Enter a valid Riot API key.');
        const settings = {};
        for (const field of ['accountName', 'region', 'backgroundColour', 'font']) {
          if (typeof input?.[field] !== 'string' || input[field].length > 100) throw new ApiError(400, 'INVALID_SETTINGS', 'Invalid preview settings.');
          settings[field] = input[field];
        }
        const save = settingsTask.catch(() => ({})).then(async () => {
          if (newKey) {
            await updateApiKey(newKey, settings.region);
          }
          await writeFile(`${settingsPath}.tmp`, JSON.stringify(settings), 'utf8');
          await rename(`${settingsPath}.tmp`, settingsPath);
          return settings;
        });
        settingsTask = save.catch(() => ({}));
        return json(200, await save);
      }
      if (request.method === 'GET' && pathname === '/api/refresh-version') return json(200, { version: refreshVersion, keyVersion });
      if (request.method === 'POST' && pathname === '/api/refresh') {
        if (origin) return json(403, { error: { code: 'LOCAL_CONTROL_ONLY', message: 'Use the local tray menu.' } });
        refreshVersion++;
        return json(200, { version: refreshVersion });
      }
      if (request.method === 'POST' && pathname === '/api/block') {
        if (!request.headers['content-type']?.startsWith('application/json')) throw new ApiError(415, 'INVALID_CONTENT_TYPE', 'Use application/json.');
        const input = await jsonBody(request);
        const key = String(request.headers['x-riot-token'] || apiKey).trim();
        return json(200, await client.block(input, key));
      }
      if (request.method === 'GET') {
        const publicFiles = {
          '/widget.js': ['widget.js', 'text/javascript'],
          '/widget.css': ['widget.css', 'text/css'],
          '/fields.json': ['fields.json', 'application/json'],
          '/preview.js': ['preview.js', 'text/javascript'],
          '/preview.css': ['preview.css', 'text/css']
        };
        if (pathname === '/' || pathname === '/overlay') {
          const [template, widget] = await Promise.all([
            readFile(path.join(directory, 'streamelements', 'preview.html'), 'utf8'),
            readFile(path.join(directory, 'streamelements', 'widget.html'), 'utf8')
          ]);
          const page = template.replace('<!-- WIDGET_HTML -->', widget).replace('__OVERLAY_ONLY__', pathname === '/overlay' ? 'true' : 'false');
          response.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' });
          return response.end(page);
        }
        if (Object.hasOwn(publicFiles, pathname)) {
          const [file, type] = publicFiles[pathname];
          const content = await readFile(path.join(directory, 'streamelements', file));
          response.writeHead(200, { ...headers, 'Content-Type': `${type}; charset=utf-8` });
          return response.end(content);
        }
      }
      return json(404, { error: { code: 'NOT_FOUND', message: 'Not found.' } });
    } catch (error) {
      const known = error instanceof ApiError;
      const status = known ? error.status : 500;
      return json(status, { error: {
        code: known ? error.code : 'BRIDGE_ERROR',
        message: known ? error.message : 'The local bridge could not complete this update.',
        retryAfter: known ? error.retryAfter : 0
      } }, known && error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {});
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT.');
  const apiKey = await localApiKey();
  const server = createWidgetServer({ apiKey });
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. The bridge may already be running.` : 'The bridge could not start.');
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`League widget bridge: http://127.0.0.1:${port}`);
    console.log(apiKey ? 'Local Riot key loaded (not displayed).' : 'Enter your Riot key in widget settings, or add RIOT_API_KEY to .env and restart.');
  });
}
