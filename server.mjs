import http from 'node:http';
import { createReadStream, constants } from 'node:fs';
import { access, mkdir, open, readdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const LIMIT = 8 * 1024 * 1024;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.lua': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };

class ApiError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
function validateName(value) {
  if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > 48 || /[\u0000-\u001f\u007f]/.test(value)) throw new ApiError(400, 'invalid_name');
  return value.trim();
}
function validateSave(value, game = 'balatro') {
  const gameId = game === 'balatro' ? 'atb_balatro' : 'nas_' + game;
  if (!value || value.game_id !== gameId || value.version !== '1.0.0' || !value.data || typeof value.data !== 'object' || Array.isArray(value.data)) throw new ApiError(400, 'invalid_save');
  const entries = Object.entries(value.data);
  if (entries.length > 1024 || entries.some(([key, data]) => !key || key.length > 512 || typeof data !== 'string')) throw new ApiError(400, 'invalid_save');
  if (game !== 'balatro') {
    try {
      const snapshot = JSON.parse(value.data['snapshot.json']);
      if (snapshot.schema !== 1 || !snapshot.localStorage || !Array.isArray(snapshot.databases) || !Array.isArray(snapshot.opfs)) throw new Error();
    } catch { throw new ApiError(400, 'invalid_save'); }
  }
  return { game_id: gameId, version: '1.0.0', timestamp: new Date().toISOString(), data: value.data };
}
async function body(req, limit = LIMIT) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw new ApiError(415, 'json_required');
  const chunks = []; let size = 0, oversized = Number(req.headers['content-length']) > limit;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) oversized = true;
    if (!oversized) chunks.push(chunk);
  }
  if (oversized) throw new ApiError(413, 'save_too_large');
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch { throw new ApiError(400, 'invalid_json'); }
}
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(value));
}
function metadata(slot) {
  return { id: slot.id, name: slot.name, revision: slot.revision, createdAt: slot.createdAt, updatedAt: slot.updatedAt };
}

export async function createServer({ savesDir = process.env.SAVES_DIR || path.join(ROOT, 'saves'), root = ROOT } = {}) {
  await mkdir(savesDir, { recursive: true, mode: 0o700 });
  await access(savesDir, constants.W_OK);
  const catalog = JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8'));
  const games = new Map(catalog.map(game => [game.id, game]));
  const pending = new Map();
  async function serial(key, fn) {
    const previous = pending.get(key) || Promise.resolve();
    const current = previous.catch(() => {}).then(fn);
    pending.set(key, current);
    try { return await current; } finally { if (pending.get(key) === current) pending.delete(key); }
  }
  const filename = (id, directory) => path.join(directory, id + '.json');
  async function load(id, directory) {
    try { return JSON.parse(await readFile(filename(id, directory), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') throw new ApiError(404, 'save_not_found'); throw error; }
  }
  async function atomicWrite(target, value) {
    const temporary = target + '.' + randomUUID() + '.tmp';
    let file;
    try {
      file = await open(temporary, 'wx', 0o600);
      await file.writeFile(JSON.stringify(value));
      await file.sync();
      await file.close(); file = null;
      await rename(temporary, target);
    } finally {
      if (file) await file.close().catch(() => {});
      await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  async function preserve(slot, store) {
    const directory = path.join(store, '.history', slot.id);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await atomicWrite(path.join(directory, slot.revision + '.json'), slot);
    const revisions = (await readdir(directory)).filter(name => /^\d+\.json$/.test(name)).sort((a, b) => parseInt(b) - parseInt(a));
    await Promise.all(revisions.slice(10).map(name => unlink(path.join(directory, name))));
  }
  function matchRevision(slot, revision) {
    if (!Number.isSafeInteger(revision) || revision !== slot.revision) throw new ApiError(409, 'save_conflict');
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
      if (url.pathname === '/healthz' && ['GET', 'HEAD'].includes(req.method)) {
        await access(savesDir, constants.W_OK);
        return json(res, 200, { status: 'ok' });
      }
      if (url.pathname === '/api/games' && req.method === 'GET') {
        const entries = await Promise.all(catalog.map(async game => {
          let installed = game.id === 'balatro';
          if (!installed) { try { await access(path.join(root, 'games', game.id, 'installed.json')); installed = true; } catch {} }
          let requiresData = Boolean(game.requiresData);
          if (requiresData) {
            try {
              await access(path.join(root, 'games', game.id, 'resources.json'));
              await access(path.join(root, 'games', game.id, 'resources.tar.gz'));
              requiresData = false;
            } catch {}
          }
          const saveHint = game.requiresData && !requiresData ? '原版资源已就绪，首次进入自动准备。请通过 HTTPS 游玩，游戏保存后进度同步到服务器。' : game.saveHint;
          return { ...game, installed, requiresData, saveHint, cover: '/web/covers/' + game.id + '.jpg' };
        }));
        return json(res, 200, { games: entries });
      }
      const saveRoute = /^\/api\/games\/([a-z0-9-]+)\/saves(?:\/(.*))?$/.exec(url.pathname);
      const legacyRoute = /^\/api\/saves(?:\/(.*))?$/.exec(url.pathname);
      if (saveRoute || legacyRoute) {
        const game = saveRoute ? saveRoute[1] : 'balatro';
        if (!games.has(game)) throw new ApiError(404, 'game_not_found');
        const directory = game === 'balatro' ? savesDir : path.join(savesDir, 'games', game);
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const limit = game === 'balatro' ? LIMIT : 128 * 1024 * 1024;
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) throw new ApiError(403, 'origin_denied');
        if (!['GET', 'HEAD'].includes(req.method) && req.headers['sec-fetch-site'] === 'cross-site') throw new ApiError(403, 'origin_denied');
        const slotId = saveRoute ? saveRoute[2] : legacyRoute[1];
        if (slotId === undefined) {
          if (req.method === 'GET') {
            const names = (await readdir(directory)).filter(name => name.endsWith('.json') && ID.test(name.slice(0, -5)));
            const slots = await Promise.all(names.map(async name => {
              try { return metadata(await load(name.slice(0, -5), directory)); }
              catch (error) { if (error.status === 404) return null; throw error; }
            }));
            return json(res, 200, { saves: slots.filter(Boolean).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) });
          }
          if (req.method === 'POST') {
            const input = await body(req, limit);
            const name = validateName(input.name), save = validateSave(input.save, game);
            const now = new Date().toISOString();
            const slot = { id: randomUUID(), name, revision: 1, createdAt: now, updatedAt: now, save };
            await atomicWrite(filename(slot.id, directory), slot);
            return json(res, 201, slot);
          }
          throw new ApiError(405, 'method_not_allowed');
        }
        const id = slotId;
        if (!ID.test(id)) throw new ApiError(404, 'save_not_found');
        if (req.method === 'GET') return json(res, 200, await load(id, directory));
        if (!['PUT', 'PATCH', 'DELETE'].includes(req.method)) throw new ApiError(405, 'method_not_allowed');
        const input = await body(req, limit);
        return await serial(game + ':' + id, async () => {
          const previous = await load(id, directory);
          matchRevision(previous, input.revision);
          if (req.method === 'DELETE') {
            const trash = path.join(directory, '.trash');
            await mkdir(trash, { recursive: true, mode: 0o700 });
            await rename(filename(id, directory), path.join(trash, id + '-' + Date.now() + '.json'));
            return json(res, 200, { deleted: true });
          }
          const slot = { ...previous, revision: previous.revision + 1, updatedAt: new Date().toISOString() };
          if (req.method === 'PUT') slot.save = validateSave(input.save, game);
          else slot.name = validateName(input.name);
          await preserve(previous, directory);
          await atomicWrite(filename(id, directory), slot);
          return json(res, 200, slot);
        });
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw new ApiError(405, 'method_not_allowed');
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); } catch { throw new ApiError(400, 'invalid_path'); }
      if (pathname.split(/[\\/]/).includes('..') || pathname.includes('\0')) throw new ApiError(404, 'not_found');
      const play = /^\/play\/([a-z0-9-]+)\/?$/.exec(pathname);
      const gamePath = /^\/games\/([a-z0-9-]+)\/(.*)$/.exec(pathname);
      let relative = '.' + pathname;
      if (['/', '/index.html'].includes(pathname)) relative = 'web/library.html';
      else if (play && games.has(play[1])) relative = 'web/player.html';
      else if (gamePath && games.has(gamePath[1])) {
        const game = games.get(gamePath[1]);
        const entry = !gamePath[2] || gamePath[2] === game.entry;
        if (entry && !url.searchParams.has('__raw')) {
          const slot = url.searchParams.get('slot');
          if (!ID.test(slot || '')) throw new ApiError(400, 'slot_required');
          const context = { game: game.id, slot, engine: game.engine };
          const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>body{background:#101115;color:#eee;font:16px system-ui;padding:32px}</style><p id="bridge-status">正在恢复服务器存档…</p><script>window.NAS_CONTEXT=' + JSON.stringify(context) + '</script><script src="/src/storage-shim.js"></script><script type="module" src="/src/game-bridge.js"></script></html>';
          res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
          return res.end(html);
        }
        if (game.id === 'balatro') {
          if (!entry) throw new ApiError(404, 'not_found');
          relative = 'web/index.html';
        } else relative = path.join('games', game.id, gamePath[2] || game.entry);
      } else if (!/^\/(?:assets|src)\//.test(pathname) && !/^\/web\/(?:index\.html|library\.(?:css|js)|player\.(?:css|js)|covers\/[a-z0-9-]+\.jpg)$/.test(pathname)) throw new ApiError(404, 'not_found');
      if (pathname.split(/[\\/]/).some(part => part.startsWith('.') || part === 'installed.json')) throw new ApiError(404, 'not_found');
      const target = path.resolve(root, relative);
      if (!target.startsWith(path.resolve(root) + path.sep)) throw new ApiError(404, 'not_found');
      let info;
      try { info = await stat(target); } catch (error) { if (error.code === 'ENOENT') throw new ApiError(404, 'not_found'); throw error; }
      if (!info.isFile()) throw new ApiError(404, 'not_found');
      if (path.extname(target) === '.html') {
        let html = await readFile(target, 'utf8');
        if (target.endsWith(path.join('web', 'index.html'))) html = html.replace('<head>', '<head><base href="/">');
        if (gamePath && games.get(gamePath[1]).engine === 'unity') html = html.replace('</head>', '<link rel="stylesheet" href="/src/game-frame.css"></head>');
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
        return res.end(req.method === 'HEAD' ? undefined : html);
      }
      if (gamePath && /\.(?:js|mjs)$/.test(target) && url.searchParams.has('__nas_slot')) {
        const slot = url.searchParams.get('__nas_slot');
        if (!ID.test(slot || '')) throw new ApiError(400, 'invalid_slot');
        const context = JSON.stringify({ game: gamePath[1], slot, engine: games.get(gamePath[1]).engine });
        const raw = new URL(url); raw.searchParams.delete('__nas_slot'); raw.searchParams.delete('__nas_module');
        const module = url.searchParams.get('__nas_module') === '1';
        const source = module
          ? 'import "/src/storage-shim.js"; NASStorage.install(' + context + '); await import(' + JSON.stringify(raw.pathname + raw.search) + ');'
          : 'importScripts("/src/storage-shim.js"); NASStorage.install(' + context + ');\n' + await readFile(target, 'utf8');
        res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
        return res.end(req.method === 'HEAD' ? undefined : source);
      }
      if (req.headers.range) {
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        let start = range?.[1] ? Number(range[1]) : Math.max(0, info.size - Number(range?.[2]));
        let end = range?.[1] && range[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1;
        if (!range || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= info.size) {
          res.writeHead(416, { 'Content-Range': 'bytes */' + info.size }); return res.end();
        }
        res.writeHead(206, { 'Content-Type': MIME[path.extname(target)] || 'application/octet-stream', 'Content-Range': `bytes ${start}-${end}/${info.size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
        if (req.method === 'HEAD') return res.end();
        return createReadStream(target, { start, end }).on('error', () => res.destroy()).pipe(res);
      }
      res.setHeader('Accept-Ranges', 'bytes');
      res.writeHead(200, { 'Content-Type': MIME[path.extname(target)] || 'application/octet-stream', 'Content-Length': info.size, 'Cache-Control': /\.(?:png|ogg|ttf|woff2)$/.test(target) ? 'public, max-age=86400' : 'no-cache' });
      if (req.method === 'HEAD') return res.end();
      createReadStream(target).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      if (error.status === 413) { req.resume(); res.setHeader('Connection', 'close'); }
      if (!(error instanceof ApiError)) console.error('Request failed:', error);
      json(res, error.status || 500, { error: error instanceof ApiError ? error.code : 'storage_error' });
    }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 10000;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await createServer();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, process.env.HOST || '0.0.0.0', () => console.log('NAS game library listening on port ' + port));
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)));
}
