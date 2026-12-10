import { api, element, chooseSave, savesUrl, playUrl, toast, downloadSave } from '/web/library.js';
let frame, game, slot, state = 'loading';
const pending = new Map();
function command(command) {
  if (!frame) return Promise.resolve(true);
  if (state === 'loading') { toast('正在恢复存档，请稍候。'); return Promise.resolve(false); }
  const requestId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { pending.delete(requestId); reject(new Error('存档处理未完成，请稍后重试。')); }, 90000);
    pending.set(requestId, { resolve, reject, timeout });
    frame.contentWindow.postMessage({ type: 'nas-command', command, requestId }, location.origin);
  });
}
function showError(message) {
  document.getElementById('player-message').textContent = message;
  document.getElementById('player-placeholder').hidden = false;
}
async function flush() {
  try { return await command('sync'); } catch (error) { toast(error.message); return false; }
}
async function select(selected, save) {
  if (frame && !await flush()) { toast('请先处理同步问题，再切换存档。'); throw new Error('当前进度尚未同步，请先处理上方提示。'); }
  location.href = playUrl(selected, save);
}
function picker() { chooseSave(game, select); }
const help = {
  'hollow-knight': {
    text: '先用鼠标点击游戏画面，再使用键盘。原版支持修改按键：主菜单 Options（选项）→ Keyboard（键盘）；游戏中按 Esc 暂停，也可进入选项。选中要修改的动作后按确认，再按想使用的按键。',
    keys: [['方向键', '移动 / 菜单选择'], ['Enter / Esc', '确认 / 返回或暂停'], ['Z / X', '跳跃 / 攻击'], ['C / A', '冲刺 / 聚集或施法'], ['S / D / F', '超级冲刺 / 梦之钉 / 快速施法'], ['Tab / I', '快速地图 / 物品栏']],
    note: '以上为默认按键；冲刺、超级冲刺、梦之钉等能力需要在游戏中解锁。改键后退出设置，等待服务器同步。',
  },
  'buckshot-roulette': {
    text: '请通过 HTTPS 进入。先点击游戏画面，使用方向键选择菜单，Enter 确认，Esc 返回。进入游戏后按画面提示使用鼠标和键盘。',
    keys: [['Options → Language', '选择 简体中文（SIMPLIFIED）']],
    note: '选择语言后返回主菜单，等待「已同步到服务器」。语言和原生设置会随当前存档保存。',
  },
};
document.getElementById('help').onclick = () => {
  const info = help[game.id]; if (!info) return;
  const dialog = element('dialog'), head = element('div', 'dialog-head'), body = element('div', 'dialog-body controls-help');
  const title = element('h2', '', game.title + ' · 操作说明'), close = element('button', 'close-dialog', '×');
  title.id = 'controls-title'; dialog.setAttribute('aria-labelledby', title.id); close.setAttribute('aria-label', '关闭操作说明'); close.onclick = () => dialog.close(); head.append(title, close);
  body.append(element('p', '', info.text));
  const table = element('table');
  for (const [key, action] of info.keys) { const row = element('tr'); row.append(element('th', '', key), element('td', '', action)); table.append(row); }
  body.append(table, element('p', '', info.note)); dialog.append(head, body); document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true }); dialog.showModal();
};
window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.source !== frame?.contentWindow) return;
  if (event.data?.type === 'nas-result') {
    const entry = pending.get(event.data.requestId); if (!entry) return;
    clearTimeout(entry.timeout); pending.delete(event.data.requestId);
    if (event.data.error) entry.reject(new Error(event.data.error)); else entry.resolve(event.data.result); return;
  }
  if (event.data?.type !== 'nas-save' || event.data.game !== game.id || event.data.slot !== slot.id) return;
  state = event.data.state;
  const node = document.getElementById('sync-status'); node.dataset.state = state;
  const states = { synced: '已同步到服务器', syncing: '正在同步…', pending: '等待同步…', offline: '暂未同步 · 本机已保留', conflict: '存档冲突 · 本机已保留', error: '无法载入存档' };
  node.textContent = states[state] || state;
  if (state === 'synced' && event.data.updatedAt) node.title = '同步时间：' + new Date(event.data.updatedAt).toLocaleString('zh-CN');
  if (state === 'conflict') { document.getElementById('conflict-message').textContent = event.data.message; document.getElementById('conflict').hidden = false; }
  if (state === 'error') showError(event.data.message);
});
document.getElementById('sync').onclick = async event => { const button = event.currentTarget; button.disabled = true; try { if (await flush()) toast('游戏已保存的进度已同步到服务器。'); } finally { button.disabled = false; } };
document.getElementById('back').onclick = async event => { if (!frame) return; event.preventDefault(); if (await flush() || confirm('当前进度尚未同步到服务器。本机副本会保留，仍然离开吗？')) location.href = '/'; };
document.getElementById('saves').onclick = async () => { if (await flush()) chooseSave(game, select, { manage: true, activeId: slot.id }); else toast('请先处理同步问题，或导出本机进度。'); };
document.getElementById('choose').onclick = picker;
document.getElementById('fullscreen').onclick = async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.getElementById('game-stage').requestFullscreen(); } catch { toast('当前浏览器不支持全屏。'); } };
document.getElementById('fork').onclick = async event => { const button = event.currentTarget; button.disabled = true; try { const result = await command('fork'); location.href = playUrl(game, result); } catch (error) { toast(error.message); button.disabled = false; } };
document.getElementById('use-server').onclick = () => { if (confirm('载入服务器版本？本机尚未同步的进度将被替换，建议先导出备份。')) command('use-server').catch(error => toast(error.message)); };
document.getElementById('local-export').onclick = async () => { try { downloadSave(game, await command('export'), '本机进度'); } catch (error) { toast(error.message); } };
async function start() {
  try {
    const id = location.pathname.split('/')[2];
    const { games } = await api('/api/games'); game = games.find(item => item.id === id);
    if (!game) throw new Error('找不到这款游戏');
    document.getElementById('help').hidden = !help[game.id];
    document.title = game.title + ' · 游匣'; document.getElementById('game-title').textContent = game.title; document.getElementById('placeholder-title').textContent = game.title; document.getElementById('player-cover').src = game.cover;
    if (!game.installed) throw new Error('游戏资源尚未安装完整，请先运行资源安装脚本。');
    if (game.engine === 'godot' && !window.isSecureContext) {
      throw new Error('恶魔轮盘需要通过 HTTPS 打开。请使用现有的 HTTPS 游戏库地址，再进入游戏。');
    }
    if (game.engine === 'fna' && (!window.isSecureContext || !navigator.storage?.getDirectory || !window.crossOriginIsolated)) {
      throw new Error('这款游戏需要通过 HTTPS 打开，并启用浏览器文件存储和跨源隔离。可通过现有的 HTTPS 反向代理访问；本机 localhost 也可以运行。');
    }
    const slotId = new URLSearchParams(location.search).get('slot');
    if (!slotId) { document.getElementById('choose').hidden = false; picker(); return; }
    slot = await api(savesUrl(game) + '/' + encodeURIComponent(slotId));
    localStorage.setItem('nas:last', JSON.stringify({ game: game.id, slot: slot.id }));
    document.getElementById('slot-name').textContent = slot.name;
    frame = element('iframe'); frame.title = game.title; frame.allow = 'fullscreen; autoplay; gamepad; cross-origin-isolated'; frame.src = `/games/${game.id}/index.html?slot=${slot.id}`;
    document.getElementById('game-stage').append(frame); document.getElementById('player-placeholder').hidden = true;
  } catch (error) { showError(error.message); document.getElementById('sync-status').textContent = '未启动'; }
}
start();
