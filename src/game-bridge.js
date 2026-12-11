import { ensureFnaResources } from './fna-resources.js';
const context = window.NAS_CONTEXT;
const storage = window.NASStorage;
// FNA launchers replace window.fetch for game networking. Save requests must
// continue going directly to this server after the launcher takes over.
const serverFetch = window.fetch.bind(window);
storage.install(context);
const endpoint = `/api/games/${context.game}/saves/${context.slot}`;
let slot, lastData, syncing, conflict = false, timer, dirty = false, booted = false, changedDuringSync = false;
let releaseLock;
let journal = Promise.resolve();
const journalWrite = value => { journal = journal.catch(() => {}).then(() => storage.pending(value)); return journal; };
const send = (state, extra = {}) => parent.postMessage({ type: 'nas-save', game: context.game, slot: context.slot, state, ...extra }, location.origin);
const api = async (url, method = 'GET', data) => {
  const response = await serverFetch(url, { method, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  const value = await response.json();
  if (!response.ok) { const error = new Error(value.error); error.status = response.status; throw error; }
  return value;
};
function balatroData() {
  const data = {};
  for (const key of Object.keys(localStorage).sort()) if (key.startsWith('atb_balatro_fs:')) data[key.slice(15)] = localStorage.getItem(key);
  return data;
}
async function snapshot() {
  return context.game === 'balatro' ? balatroData() : { 'snapshot.json': JSON.stringify(await storage.snapshot()) };
}
async function restore(save) {
  if (context.game === 'balatro') {
    localStorage.clear();
    for (const [key, value] of Object.entries(save.data)) localStorage.setItem('atb_balatro_fs:' + key, value);
  } else await storage.restore(JSON.parse(save.data['snapshot.json']));
}
async function checkpoint() {
  const runtime = window.ATB_RT;
  if (runtime) runtime.host.run('if G and G.FILE_HANDLER and G.FILE_HANDLER.update_queued then G.FILE_HANDLER.force = true; G:update(1/60) end');
  const fs = window.Module?.FS || window.NAS_UNITY?.Module?.NAS_FS || window.NAS_UNITY?.Module?.FS;
  if (fs?.syncfs) await new Promise((resolve, reject) => fs.syncfs(false, error => error ? reject(error) : resolve()));
}
async function sync(force = false) {
  if (conflict || !booted) return false;
  if (syncing) { changedDuringSync = true; return syncing; }
  syncing = (async () => {
    try {
      await journalWrite({ revision: slot.revision, name: slot.name, localDirty: true });
      if (force) await checkpoint();
      const data = await snapshot(), serialized = JSON.stringify(data);
      if (serialized === lastData) { dirty = false; await journalWrite(null); send('synced', { updatedAt: slot.updatedAt }); return true; }
      dirty = true;
      const save = { game_id: context.game === 'balatro' ? 'atb_balatro' : 'nas_' + context.game, version: '1.0.0', data };
      // Keep an independent browser copy until the server confirms this revision.
      await journalWrite({ revision: slot.revision, save, name: slot.name });
      send('syncing');
      slot = await api(endpoint, 'PUT', { revision: slot.revision, save });
      lastData = serialized; dirty = false;
      await journalWrite(null);
      send('synced', { updatedAt: slot.updatedAt, revision: slot.revision });
      return true;
    } catch (error) {
      if (error.status === 409) { conflict = true; send('conflict', { message: '另一台设备更新了这个存档。本机进度已保留，请选择处理方式。' }); }
      else send('offline', { message: error.message === 'save_too_large' ? '存档超过 128 MB，请先导出本机备份。' : '暂时无法同步，本机进度已保留。' });
      return false;
    } finally {
      syncing = null;
      if (changedDuringSync && !conflict) { changedDuringSync = false; schedule(); }
    }
  })();
  return syncing;
}
function schedule() {
  dirty = true;
  journalWrite({ revision: slot.revision, name: slot.name, localDirty: true }).catch(() => send('offline', { message: '浏览器存储空间不足，请导出备份。' }));
  if (syncing) changedDuringSync = true;
  send('pending'); clearTimeout(timer); timer = setTimeout(() => sync(), 1500);
}
async function onMessage(event) {
  if (event.source !== parent || event.origin !== location.origin || event.data?.type !== 'nas-command') return;
  const { command, requestId } = event.data;
  try {
    let result;
    if (command === 'sync') result = await sync(true);
    if (command === 'export') { await checkpoint(); result = { game_id: context.game === 'balatro' ? 'atb_balatro' : 'nas_' + context.game, version: '1.0.0', data: await snapshot() }; }
    if (command === 'use-server') { await journalWrite(null); dirty = false; conflict = false; booted = false; location.reload(); return; }
    if (command === 'fork') {
      const pending = await storage.pending();
      const save = booted || !pending.save ? { game_id: context.game === 'balatro' ? 'atb_balatro' : 'nas_' + context.game, version: '1.0.0', data: await snapshot() } : pending.save;
      const created = await api(endpoint.slice(0, endpoint.lastIndexOf('/')), 'POST', { name: (slot?.name || pending.name || '存档').slice(0, 36) + ' · 本机副本', save });
      await journalWrite(null); dirty = false; conflict = false; booted = false; result = { id: created.id };
    }
    parent.postMessage({ type: 'nas-result', requestId, result }, location.origin);
  } catch (error) { parent.postMessage({ type: 'nas-result', requestId, error: error.message }, location.origin); }
}
function attach() {
  window.addEventListener('pagehide', () => releaseLock?.(), { once: true });
  window.addEventListener('message', onMessage);
  window.addEventListener('nas-storage-change', schedule);
  storage.channel?.addEventListener('message', schedule);
  document.addEventListener('visibilitychange', () => { if (document.hidden) sync(true); });
  window.addEventListener('online', () => sync(true));
  window.addEventListener('beforeunload', event => { if (dirty || syncing || conflict) { event.preventDefault(); event.returnValue = ''; } });
}
async function boot() {
  try {
    if (navigator.locks) {
      let acquired;
      const check = new Promise(resolve => { acquired = resolve; });
      navigator.locks.request('nas-game:' + context.game + ':' + context.slot, { ifAvailable: true }, async lock => {
        acquired(Boolean(lock));
        if (lock) await new Promise(resolve => { releaseLock = resolve; });
      });
      if (!await check) throw new Error('这个存档已在另一个标签页中打开，请先关闭它。');
    } else if (storage.native.local) {
      const native = storage.native.local, key = 'nas-lease:' + context.game + ':' + context.slot;
      const token = Date.now() + ':' + Math.random();
      let previous; try { previous = JSON.parse(native.getItem(key)); } catch {}
      if (previous?.until > Date.now()) throw new Error('这个存档已在另一个标签页中打开，请先关闭它。');
      const renew = () => native.setItem(key, JSON.stringify({ token, until: Date.now() + 120000 }));
      renew(); await new Promise(resolve => setTimeout(resolve, 100));
      if (JSON.parse(native.getItem(key))?.token !== token) throw new Error('这个存档已在另一个标签页中打开。');
      const heartbeat = setInterval(renew, 30000);
      releaseLock = () => { clearInterval(heartbeat); if (JSON.parse(native.getItem(key))?.token === token) native.removeItem(key); };
    }
    slot = await api(endpoint);
    const pending = await storage.pending();
    if (pending && pending.revision !== slot.revision) {
      conflict = true; attach();
      send('conflict', { message: '本机有尚未同步的进度，服务器也已更新。请选择保留本机副本或载入服务器。' });
      document.getElementById('bridge-status').textContent = '请在上方处理存档冲突。'; return;
    }
    if (pending?.localDirty) pending.save = { ...slot.save, data: await snapshot() };
    await restore(pending?.save || slot.save);
    lastData = JSON.stringify(slot.save.data);
    if (context.engine === 'fna') await ensureFnaResources(context);
    const raw = new URL(location.href); raw.searchParams.set('__raw', '1');
    const response = await serverFetch(raw);
    if (!response.ok) throw new Error('游戏资源未安装完整');
    const html = await response.text();
    // Restore is complete before any engine script can access browser storage.
    document.open(); document.write(html); document.close();
    booted = true; attach();
    if (pending) { dirty = true; await sync(); }
    else send('synced', { updatedAt: slot.updatedAt, ready: true });
    setInterval(() => sync(), 15000); // Also catches worker/OPFS writes.
  } catch (error) {
    releaseLock?.();
    send('error', { message: error.message });
    const element = document.getElementById('bridge-status');
    if (element) element.textContent = '无法启动：' + error.message;
  }
}
boot();
