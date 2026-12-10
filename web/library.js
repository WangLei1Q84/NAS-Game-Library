export async function api(url, method = 'GET', data) {
  const response = await fetch(url, { cache: 'no-store', method, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  const value = await response.json();
  if (!response.ok) throw new Error(({ save_conflict: '存档已被其他设备更新，请重新打开列表。', invalid_save: '存档格式不匹配，请选择这款游戏的存档文件。', invalid_name: '名称须为 1–48 个字。', save_too_large: '存档文件过大。' })[value.error] || '无法连接存档服务：' + value.error);
  return value;
}
export function element(tag, className, text) {
  const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node;
}
export const savesUrl = game => `/api/games/${game.id}/saves`;
export function blankSave(game) {
  return { game_id: game.id === 'balatro' ? 'atb_balatro' : 'nas_' + game.id, version: '1.0.0', data: game.id === 'balatro' ? {} : { 'snapshot.json': JSON.stringify({ schema: 1, localStorage: {}, databases: [], opfs: [] }) } };
}
export const playUrl = (game, slot) => `/play/${game.id}?slot=${encodeURIComponent(slot.id)}`;
export function toast(message) {
  const node = document.getElementById('toast'); node.textContent = message; node.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { node.hidden = true; }, 4500);
}
export function downloadSave(game, save, name = game.subtitle) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(save, null, 2)], { type: 'application/json' }));
  const link = element('a'); link.href = url; link.download = `${game.id}-${name.replace(/[<>:"/\\|?*]/g, '_')}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const date = value => new Date(value).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
export function chooseSave(game, onSelect, { manage = false, games, activeId } = {}) {
  const dialog = element('dialog');
  const head = element('div', 'dialog-head'), title = element('div'), heading = element('h2', '', manage ? '服务器存档' : game.title);
  title.append(heading, element('p', '', '每个存档独立保存，可在其他设备载入。'));
  const close = element('button', 'close-dialog', '×'); close.setAttribute('aria-label', '关闭'); close.onclick = () => dialog.close(); head.append(title, close);
  const body = element('div', 'dialog-body'); dialog.append(head, body); document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true }); dialog.addEventListener('click', event => { if (event.target === dialog && (event.clientX < dialog.getBoundingClientRect().left || event.clientX > dialog.getBoundingClientRect().right || event.clientY < dialog.getBoundingClientRect().top || event.clientY > dialog.getBoundingClientRect().bottom)) dialog.close(); });
  async function render() {
    body.replaceChildren();
    if (games) {
      const select = element('select'); select.setAttribute('aria-label', '选择游戏');
      games.forEach(item => { const option = element('option', '', item.title); option.value = item.id; option.selected = item.id === game.id; select.append(option); });
      select.onchange = () => { game = games.find(item => item.id === select.value); render(); }; body.append(select);
    }
    body.append(element('p', 'save-hint', game.saveHint));
    const list = element('div'), error = element('p', 'error'); error.setAttribute('role', 'alert'); body.append(list);
    list.append(element('p', 'loading-message', '正在读取存档…'));
    const guarded = fn => async event => { const button = event.currentTarget; button.disabled = true; error.textContent = ''; try { await fn(); } catch (e) { error.textContent = e.message; } finally { button.disabled = false; } };
    const launch = async slot => { await onSelect(game, slot); dialog.close(); };
    const form = element('form', 'new-save'), input = element('input'); input.placeholder = '新存档名称'; input.setAttribute('aria-label', '新存档名称'); input.maxLength = 48; input.required = true;
    const create = element('button', 'primary', '新建存档'); create.type = 'submit'; form.append(input, create);
    form.onsubmit = async event => { event.preventDefault(); create.disabled = true; error.textContent = ''; try { const slot = await api(savesUrl(game), 'POST', { name: input.value, save: blankSave(game) }); if (manage) await render(); else await launch(slot); } catch (e) { error.textContent = e.message; } finally { create.disabled = false; } };
    const imports = element('div', 'import-row'), importButton = element('button', 'text-button', '导入 JSON 存档'), file = element('input', 'file-import'); file.type = 'file'; file.accept = '.json,application/json'; importButton.onclick = () => file.click();
    file.onchange = async () => { if (!file.files[0]) return; error.textContent = ''; try { if (file.files[0].size > 128 * 1024 * 1024) throw new Error('存档文件超过大小限制'); let save = JSON.parse(await file.files[0].text()); save = save.save || save; const slot = await api(savesUrl(game), 'POST', { name: file.files[0].name.replace(/\.json$/i, '').slice(0, 48) || '导入的存档', save }); if (manage) await render(); else await launch(slot); } catch (e) { error.textContent = e.message; } };
    imports.append(importButton, file);
    if (game.id === 'balatro' && Object.keys(localStorage).some(key => key.startsWith('atb_balatro_fs:'))) {
      const migrate = element('button', 'text-button', '迁移本浏览器旧版进度');
      migrate.onclick = guarded(async () => { const save = blankSave(game); for (const key of Object.keys(localStorage)) if (key.startsWith('atb_balatro_fs:')) save.data[key.slice(15)] = localStorage.getItem(key); const slot = await api(savesUrl(game), 'POST', { name: '旧版小丑牌进度', save }); if (manage) await render(); else await launch(slot); }); imports.append(migrate);
    }
    body.append(form, imports, error);
    try {
      const { saves } = await api(savesUrl(game)); list.replaceChildren();
      if (!saves.length) list.append(element('p', 'loading-message', '还没有存档。取个名字，开始第一局。'));
      for (const slot of saves) {
        const row = element('div', 'save-row'), info = element('div', 'save-info'), actions = element('div', 'save-actions');
        info.append(element('strong', '', slot.name), element('small', '', date(slot.updatedAt) + ' · 第 ' + slot.revision + ' 版'));
        const enter = element('button', 'primary', '载入'); enter.onclick = guarded(() => launch(slot));
        const exp = element('button', '', '导出'); exp.setAttribute('aria-label', '导出 ' + slot.name); exp.onclick = guarded(async () => downloadSave(game, (await api(savesUrl(game) + '/' + slot.id)).save, slot.name));
        const rename = element('button', '', '改名'); rename.onclick = guarded(async () => { const name = prompt('存档名称', slot.name); if (name !== null && name !== slot.name) { await api(savesUrl(game) + '/' + slot.id, 'PATCH', { revision: slot.revision, name }); await render(); } });
        const remove = element('button', 'danger', '删除'); remove.setAttribute('aria-label', '删除 ' + slot.name); remove.onclick = guarded(async () => { if (confirm(`删除「${slot.name}」？服务器会保留回收备份。`)) { await api(savesUrl(game) + '/' + slot.id, 'DELETE', { revision: slot.revision }); await render(); } });
        actions.append(enter, exp);
        if (slot.id !== activeId) actions.append(rename, remove);
        else info.append(element('small', '', '正在使用 · 返回游戏库后可改名或删除'));
        row.append(info, actions); list.append(row);
      }
    } catch (e) { list.replaceChildren(); error.textContent = e.message; }
  }
  render(); dialog.showModal(); return dialog;
}
async function home() {
  const grid = document.getElementById('games'); if (!grid) return;
  try {
    const { games } = await api('/api/games');
    let filter = 'all', query = '';
    const latest = new Map();
    const select = (game, slot) => { localStorage.setItem('nas:last', JSON.stringify({ game: game.id, slot: slot.id })); location.href = playUrl(game, slot); };
    function render() {
      const visible = games.filter(game => (!query || (game.title + game.subtitle).toLowerCase().includes(query)) && (filter === 'all' || Boolean(game.requiresData) === (filter === 'data')));
      grid.replaceChildren(); document.getElementById('empty').hidden = Boolean(visible.length); document.getElementById('game-count').textContent = visible.length + ' 款';
      visible.forEach((game, i) => {
        const card = element('article', 'game-card'), launch = element('button', 'game-launch'); card.style.animationDelay = i * 25 + 'ms'; launch.disabled = !game.installed;
        const art = element('div', 'game-art'), image = element('img'); image.src = game.cover; image.alt = game.title + '封面'; image.width = 600; image.height = 900; if (i > 3) image.loading = 'lazy';
        art.append(image, element('span', 'art-action', game.installed ? '选择存档，开始游戏  →' : '资源尚未安装'));
        const title = element('div', 'game-title'); title.append(element('h3', '', game.title), element('span', 'arrow', '↗'));
        launch.append(art, title, element('div', 'game-subtitle', game.subtitle)); launch.setAttribute('aria-label', '进入' + game.title); launch.onclick = () => chooseSave(game, select);
        const details = element('div', 'game-details'), saveCount = element('button', '', latest.has(game.id) ? latest.get(game.id).length + ' 个存档' : '管理存档'); saveCount.onclick = () => chooseSave(game, select, { manage: true });
        details.append(element('span', game.requiresData ? 'data-note' : '', game.requiresData ? '需原版文件 · HTTPS' : game.engine === 'fna' ? '资源已就绪 · HTTPS' : game.genre), saveCount); card.append(launch, details); grid.append(card);
      });
    }
    document.getElementById('search').oninput = event => { query = event.target.value.trim().toLowerCase(); render(); };
    document.querySelectorAll('[data-filter]').forEach(button => { button.onclick = () => { filter = button.dataset.filter; document.querySelectorAll('[data-filter]').forEach(item => { item.classList.toggle('selected', item === button); item.setAttribute('aria-pressed', String(item === button)); }); render(); }; });
    document.getElementById('manage-saves').onclick = () => chooseSave(games[0], select, { manage: true, games }); render();
    await Promise.all(games.map(async game => { try { latest.set(game.id, (await api(savesUrl(game))).saves); } catch {} })); render();
    let last; try { last = JSON.parse(localStorage.getItem('nas:last')); } catch {}
    const game = games.find(game => game.id === last?.game), slot = latest.get(game?.id)?.find(slot => slot.id === last?.slot);
    if (game && slot) {
      const section = document.getElementById('continue'), image = element('img'); image.src = game.cover; image.alt = ''; const copy = element('div', 'continue-copy'); copy.append(element('p', '', '继续上次的冒险'), element('h2', '', game.title), element('span', '', slot.name + ' · ' + date(slot.updatedAt)));
      const link = element('a', 'primary', '继续游戏 →'); link.href = playUrl(game, slot); section.append(image, copy, link); section.hidden = false;
    }
  } catch (error) { const node = document.getElementById('page-error'); node.textContent = error.message; node.hidden = false; }
}
home();
