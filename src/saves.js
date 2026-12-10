/* Named NAS saves. The synchronous game filesystem remains a local cache. */
(function (root) {
  'use strict';
  const ACTIVE = 'atb_balatro_active_save';
  const META = 'atb_balatro_save_metadata';
  const PENDING = 'atb_balatro_pending_save';
  const zh = (navigator.language || '').toLowerCase().startsWith('zh');
  const text = (cn, en) => zh ? cn : en;
  const copy = {
    title: text('NAS 存档', 'NAS saves'),
    local: text('本机进度', 'Local progress'),
    saved: text('已同步', 'Saved to NAS'),
    saving: text('正在同步…', 'Saving…'),
    dirty: text('等待同步', 'Waiting to save'),
    offline: text('未能同步，进度已保留在本机。请检查连接后重试。', 'Could not reach the NAS. Progress is kept on this device. Check your connection and retry.'),
    conflict: text('此存档已在其他设备更新。本机进度已保留，请另存当前进度，或重新载入服务器存档。', 'This save changed on another device. Keep your progress as a new save, or reload the NAS copy.'),
    invalid_name: text('请输入 1–48 个字符的存档名称。', 'Enter a save name with 1–48 characters.'),
    invalid_save: text('存档格式不受支持。请使用本项目导出的 JSON 存档。', 'This save format is not supported. Use a JSON save exported by this game.'),
    save_too_large: text('存档超过 8 MB，无法保存。请先导出备份。', 'This save exceeds 8 MB. Export a backup before continuing.'),
    save_not_found: text('此存档已被删除，请刷新列表。', 'This save was deleted. Refresh the list.'),
    storage_error: text('NAS 暂时无法保存。进度已保留在本机，请稍后重试或导出备份。', 'The NAS could not store this save. Progress is kept locally. Retry later or export a backup.'),
  };
  function element(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'text') node.textContent = value;
      else if (key === 'on') for (const [event, listener] of Object.entries(value)) node.addEventListener(event, listener);
      else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  }
  function storageGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
  function storageSet(key, value) { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* game cache already reports storage failures */ } }

  class SaveManager {
    constructor(rt, restart) {
      this.rt = rt; this.restart = restart;
      this.active = null; this.slots = []; this.dirty = false;
      this.generation = 0; this.suspended = false; this.conflicted = false;
      this.busy = false; this.timer = null; this.inflight = null;
      this.offline = true;
      try {
        const cached = JSON.parse(storageGet(META));
        if (cached && cached.id === storageGet(ACTIVE)) this.active = cached;
        const pending = JSON.parse(storageGet(PENDING));
        if (pending && this.active && pending.id === this.active.id) this.dirty = true;
      } catch { /* start with the existing browser filesystem */ }
      this.store = rt.host.fsStore;
      this.mount();
      this.store.subscribe(() => this.changed());
      root.addEventListener('online', () => { if (this.dirty && !this.conflicted) this.flush().catch(() => {}); });
      document.addEventListener('visibilitychange', () => { if (document.hidden && this.dirty && !this.conflicted) this.flush().catch(() => {}); });
      root.addEventListener('beforeunload', event => {
        this.checkpoint();
        if (this.dirty) { this.backup(); event.preventDefault(); event.returnValue = ''; }
      });
    }
    checkpoint() {
      // Finish queued writes with a positive frame: game movement divides by dt.
      if (!this.rt.lastError) this.rt.host.run('if G and G.FILE_HANDLER and G.FILE_HANDLER.update_queued then G.FILE_HANDLER.force = true; G:update(1/60) end');
    }
    snapshot() {
      return { game_id: 'atb_balatro', version: '1.0.0', timestamp: new Date().toISOString(), data: Object.fromEntries(this.store.map) };
    }
    backup() {
      if (this.active && this.dirty) storageSet(PENDING, JSON.stringify({ id: this.active.id, revision: this.active.revision, save: this.snapshot() }));
    }
    changed() {
      if (this.suspended || !this.active) return;
      this.dirty = true; this.generation++;
      this.backup(); this.updateStatus();
      if (!this.timer && !this.conflicted) this.timer = setTimeout(() => { this.timer = null; this.flush().catch(() => {}); }, 1200);
    }
    async request(path = '', options = {}) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch('/api/saves' + path, { cache: 'no-store', ...options, signal: controller.signal, headers: { 'Content-Type': 'application/json', ...options.headers } });
        this.offline = false;
        const data = await response.json();
        if (!response.ok) { const error = new Error(data.error); error.code = data.error; throw error; }
        return data;
      } finally { clearTimeout(timeout); }
    }
    error(error) {
      if (!error.code) this.offline = true;
      if (error.code === 'save_conflict') { this.conflicted = true; this.message.textContent = copy.conflict; }
      else if (error.code === 'save_not_found') { this.conflicted = true; this.message.textContent = copy.save_not_found; }
      else this.message.textContent = copy[error.code] || copy.offline;
      this.message.hidden = false; this.updateStatus();
    }
    updateStatus() {
      let state = !this.active ? copy.local : this.inflight ? copy.saving : this.conflicted ? text('有更新冲突', 'Save conflict') : this.offline ? text('未连接 NAS', 'NAS unavailable') : this.dirty ? copy.dirty : copy.saved;
      this.status.textContent = state;
      this.current.textContent = this.active ? this.active.name + ' · ' + state : text('当前进度保存在此浏览器。可将它另存到 NAS。', 'Current progress is stored in this browser. Save a copy to the NAS.');
      this.saveButton.disabled = this.busy || !this.active || this.conflicted;
    }
    async flush() {
      clearTimeout(this.timer); this.timer = null;
      if (this.inflight) { await this.inflight; if (this.dirty) return this.flush(); return; }
      if (!this.active || !this.dirty) return;
      if (this.conflicted) { const error = new Error('save_conflict'); error.code = 'save_conflict'; throw error; }
      const generation = this.generation, active = this.active;
      const operation = (async () => {
        try {
          const slot = await this.request('/' + active.id, { method: 'PUT', body: JSON.stringify({ revision: active.revision, save: this.snapshot() }) });
          this.active = slot;
          storageSet(META, JSON.stringify({ id: slot.id, name: slot.name, revision: slot.revision }));
          this.dirty = this.generation !== generation;
          if (this.dirty) this.backup(); else storageSet(PENDING, null);
          this.message.hidden = true;
        } catch (error) { this.backup(); this.error(error); throw error; }
      })();
      this.inflight = operation; this.updateStatus();
      try { await operation; } finally { this.inflight = null; this.updateStatus(); }
      if (this.dirty && !this.conflicted && !this.timer) this.timer = setTimeout(() => { this.timer = null; this.flush().catch(() => {}); }, 1200);
    }
    apply(save) {
      this.suspended = true;
      try {
        if (!root.ATB.ui.importSave(this.rt, JSON.stringify(save), this.restart)) throw new Error('invalid_save');
        if (this.dialog.open) this.rt.stop();
      } finally { this.suspended = false; }
    }
    select(slot) {
      this.active = slot; this.dirty = false; this.conflicted = false;
      storageSet(ACTIVE, slot.id); storageSet(PENDING, null);
      storageSet(META, JSON.stringify({ id: slot.id, name: slot.name, revision: slot.revision }));
      this.updateStatus();
    }
    async refresh() {
      const data = await this.request();
      this.slots = data.saves; this.renderList();
      this.connection.textContent = text('存档保存在 NAS，手机和电脑均可载入。', 'Saves are stored on your NAS and can be loaded on any device.');
    }
    async init() {
      const wasRunning = this.rt.running;
      this.rt.stop();
      try {
        await this.refresh();
        const id = storageGet(ACTIVE);
        let pending;
        try { pending = JSON.parse(storageGet(PENDING)); } catch { /* keep existing browser filesystem */ }
        if (id) {
          const slot = await this.request('/' + id);
          if (pending && pending.id === id) {
            this.active = { ...slot, revision: pending.revision };
            this.dirty = true;
            this.apply(pending.save);
            if (pending.revision !== slot.revision) {
              this.error({ code: 'save_conflict' }); this.open(); return;
            }
            await this.flush();
          } else { this.apply(slot.save); this.select(slot); }
        } else this.open();
      } catch (error) {
        if (error.code === 'save_not_found' && !this.active) storageSet(ACTIVE, null);
        this.error(error);
      } finally {
        if (this.dialog.open) this.resume = wasRunning;
        else if (wasRunning && !this.rt.running && !this.rt.lastError) this.rt.start();
      }
      this.updateStatus();
    }
    async action(fn) {
      if (this.busy) return;
      this.busy = true; this.dialog.setAttribute('aria-busy', 'true');
      this.setControls();
      try { await fn(); } catch (error) { this.error(error); }
      finally { this.busy = false; this.dialog.removeAttribute('aria-busy'); this.setControls(); this.updateStatus(); }
    }
    setControls() {
      for (const button of this.dialog.querySelectorAll('button[data-action]')) button.disabled = this.busy;
      if (!this.busy && this.dialog.open && !this.dialog.contains(document.activeElement)) this.dialog.querySelector('.nas-close').focus({ preventScroll: true });
    }
    async load(id) {
      if (this.conflicted) {
        if (!root.confirm(text('重新载入会替换本机未同步的进度。建议先另存当前进度。仍要载入吗？', 'Reloading replaces unsynced progress on this device. Save a copy first if needed. Continue?'))) return;
      } else await this.flush();
      const slot = await this.request('/' + id);
      if (!this.active && this.store.map.size) await this.request('', { method: 'POST', body: JSON.stringify({ name: text('原浏览器进度', 'Previous browser progress'), save: this.snapshot() }) });
      this.apply(slot.save); this.select(slot); this.message.hidden = true;
      this.close();
    }
    async create(blank) {
      if (!this.name.reportValidity()) return;
      if (blank && this.conflicted) { this.error({ code: 'save_conflict' }); return; }
      // A conflict can always be rescued as a separate save without overwriting it.
      if (!this.conflicted) await this.flush();
      // Keep existing browser progress before replacing it with an empty slot.
      if (blank && !this.active && this.store.map.size) await this.request('', { method: 'POST', body: JSON.stringify({ name: text('原浏览器进度', 'Previous browser progress'), save: this.snapshot() }) });
      const save = blank ? { game_id: 'atb_balatro', version: '1.0.0', data: {} } : this.snapshot();
      const slot = await this.request('', { method: 'POST', body: JSON.stringify({ name: this.name.value, save }) });
      if (blank) {
        this.select(slot); this.apply(slot.save);
        // Boot creates the initial settings/profile; include them in the new slot.
        this.changed(); await this.flush();
      } else this.select(slot);
      this.name.value = ''; this.message.hidden = true;
      await this.refresh(); this.close();
    }
    async remove(slot) {
      if (!root.confirm(text('删除“' + slot.name + '”？服务器会保留删除备份。', 'Delete “' + slot.name + '”? A backup is kept on the NAS.'))) return;
      if (this.active && slot.id === this.active.id) { await this.flush(); slot = this.active; }
      await this.request('/' + slot.id, { method: 'DELETE', body: JSON.stringify({ revision: slot.revision }) });
      if (this.active && this.active.id === slot.id) { this.active = null; this.dirty = false; storageSet(ACTIVE, null); storageSet(META, null); storageSet(PENDING, null); }
      await this.refresh();
    }
    renderList() {
      this.list.replaceChildren();
      if (!this.slots.length) {
        this.list.append(element('p', { class: 'nas-empty', text: text('还没有 NAS 存档。在下方创建一个，或保存当前进度。', 'No NAS saves yet. Create one below or save your current progress.') }));
        return;
      }
      for (const slot of this.slots) {
        const current = this.active && this.active.id === slot.id;
        const description = element('div', { class: 'nas-slot-info' }, [
          element('strong', { text: slot.name }),
          element('span', { text: (current ? text('当前存档 · ', 'Current · ') : '') + new Date(slot.updatedAt).toLocaleString() }),
        ]);
        const actions = element('div', { class: 'nas-slot-actions' }, [
          element('button', { type: 'button', 'data-action': '', text: text('载入', 'Load'), 'aria-label': text('载入 ', 'Load ') + slot.name, on: { click: () => this.action(() => this.load(slot.id)) } }),
          element('button', { type: 'button', class: 'nas-subtle', 'data-action': '', text: text('删除', 'Delete'), 'aria-label': text('删除 ', 'Delete ') + slot.name, on: { click: () => this.action(() => this.remove(slot)) } }),
        ]);
        this.list.append(element('li', { class: 'nas-slot' + (current ? ' is-current' : '') }, [description, actions]));
      }
    }
    open() {
      if (this.dialog.open) return;
      // A native close event can still be queued when the dialog reopens.
      this.resume = this.resume || this.rt.running;
      this.checkpoint();
      this.rt.stop();
      this.dialog.showModal();
      this.updateStatus();
      this.action(async () => { await this.refresh(); if (!this.conflicted) this.message.hidden = true; });
    }
    resumeGame() {
      if (!this.resume) return;
      this.resume = false;
      if (this.rt.lastError) return;
      this.rt.host.resetTimer();
      this.rt.fit(true);
      if (!this.rt.running) this.rt.start();
      this.rt.canvas.focus({ preventScroll: true });
    }
    close() {
      this.dialog.close();
      this.resumeGame();
    }
    mount() {
      this.status = element('span', { class: 'nas-toolbar-status', 'aria-live': 'polite', text: copy.local });
      this.launcher = element('button', { class: 'nas-launcher', type: 'button', 'aria-haspopup': 'dialog', on: { click: () => this.open() } }, [element('span', { text: text('存档', 'Saves') }), this.status]);
      this.launcher.insertAdjacentHTML('afterbegin', '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 4h13l3 3v13H4z"/><path d="M8 4v6h8V4M8 20v-6h8v6"/></svg>');
      this.current = element('p', { class: 'nas-current' });
      this.connection = element('p', { class: 'nas-description', text: text('正在连接 NAS…', 'Connecting to NAS…') });
      this.message = element('p', { class: 'nas-error', role: 'alert', hidden: '' });
      this.list = element('ul', { class: 'nas-list', 'aria-label': text('存档列表', 'Saved games') });
      this.name = element('input', { id: 'nas-save-name', name: 'save-name', type: 'text', required: '', maxlength: '48', autocomplete: 'off', placeholder: text('例如：红色牌组', 'For example: Red deck') });
      const form = element('form', { class: 'nas-create', on: { submit: event => { event.preventDefault(); this.action(() => this.create(false)); } } }, [
        element('label', { for: 'nas-save-name', text: text('新存档名称', 'New save name') }),
        this.name,
        element('div', { class: 'nas-create-actions' }, [
          element('button', { type: 'submit', 'data-action': '', class: 'nas-primary', text: text('另存当前进度', 'Save current progress') }),
          element('button', { type: 'button', 'data-action': '', text: text('新建空白存档', 'Create a fresh save'), on: { click: () => this.action(() => this.create(true)) } }),
        ]),
      ]);
      this.saveButton = element('button', { type: 'button', 'data-action': '', text: text('立即同步', 'Save now'), on: { click: () => this.action(async () => { await this.flush(); await this.refresh(); }) } });
      this.dialog = element('dialog', { class: 'nas-dialog', 'aria-labelledby': 'nas-save-title', on: { keydown: event => event.stopPropagation(), keyup: event => event.stopPropagation(), cancel: event => { event.preventDefault(); if (!this.busy) this.close(); }, close: () => { if (!this.dialog.open) this.resumeGame(); }, click: event => { if (event.target === this.dialog && !this.busy) { const box = this.dialog.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) this.close(); } } } }, [
        element('header', { class: 'nas-heading' }, [element('h2', { id: 'nas-save-title', text: copy.title }), element('button', { type: 'button', class: 'nas-close', 'data-action': '', text: text('关闭', 'Close'), on: { click: () => this.close() } })]),
        this.connection, this.current, this.message,
        element('div', { class: 'nas-list-heading' }, [element('h3', { text: text('选择存档', 'Choose a save') }), element('button', { type: 'button', 'data-action': '', class: 'nas-subtle', text: text('刷新列表', 'Refresh'), on: { click: () => this.action(async () => { await this.refresh(); if (!this.conflicted) this.message.hidden = true; }) } })]),
        this.list, form,
        element('footer', { class: 'nas-footer' }, [element('span', { text: text('游戏存档会自动同步', 'Game saves sync automatically') }), this.saveButton]),
      ]);
      document.body.append(this.launcher, this.dialog);
      this.updateStatus();
    }
  }
  root.ATB.SaveManager = SaveManager;
})(window);
