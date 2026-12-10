/* Loaded before the game, in both its window and its workers. */
(function (root) {
  'use strict';
  if (root.NASStorage) return;
  const factory = root.indexedDB;
  const native = {
    open: factory?.open.bind(factory), deleteDatabase: factory?.deleteDatabase.bind(factory),
    databases: factory?.databases?.bind(factory),
    directory: root.navigator.storage?.getDirectory?.bind(root.navigator.storage),
    local: typeof Window !== 'undefined' ? root.localStorage : null
  };
  let context, prefix, channel, muted = false;
  const dirty = () => { if (!muted) { channel?.postMessage('dirty'); root.dispatchEvent(new Event('nas-storage-change')); } };
  function install(value) {
    if (context) return;
    context = value;
    prefix = `nas:v1:${value.game}:${value.slot}:`;
    if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(prefix);
    // CacheStorage on HTTP LAN origins is optional; it only caches downloads.
    if (!root.caches) root.caches = { open: async () => ({ match: async () => undefined, put: async () => {} }) };
    if (native.local) {
      const keys = () => Object.keys(native.local).filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
      const methods = {
        getItem: key => native.local.getItem(prefix + key),
        setItem: (key, value) => { native.local.setItem(prefix + key, String(value)); dirty(); },
        removeItem: key => { native.local.removeItem(prefix + key); dirty(); },
        clear: () => { keys().forEach(key => native.local.removeItem(prefix + key)); dirty(); },
        key: index => keys()[index] ?? null
      };
      const storage = new Proxy(Object.create(null), {
        get: (_, key) => key === 'length' ? keys().length : key === Symbol.toStringTag ? 'Storage' : Object.hasOwn(methods, key) ? methods[key] : (typeof key === 'string' ? methods.getItem(key) ?? undefined : undefined),
        set: (_, key, value) => { methods.setItem(key, value); return true; },
        deleteProperty: (_, key) => { methods.removeItem(key); return true; },
        ownKeys: keys,
        has: (_, key) => key in methods || methods.getItem(key) !== null,
        getOwnPropertyDescriptor: (_, key) => methods.getItem(key) === null ? undefined : { configurable: true, enumerable: true, writable: true, value: methods.getItem(key) }
      });
      Object.defineProperty(root, 'localStorage', { configurable: true, value: storage });
    }
    if (factory) {
      factory.open = (name, ...args) => native.open(prefix + name, ...args);
      factory.deleteDatabase = name => native.deleteDatabase(prefix + name);
      if (native.databases) factory.databases = async () => (await native.databases()).filter(db => db.name.startsWith(prefix)).map(db => ({ ...db, name: db.name.slice(prefix.length) }));
      const transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (...args) {
        const result = transaction.apply(this, args);
        if (this.name.startsWith(prefix) && args[1] === 'readwrite') result.addEventListener('complete', dirty, { once: true });
        return result;
      };
    }
    if (native.directory) {
      navigator.storage.getDirectory = async () => {
        let directory = await native.directory();
        for (const part of ['nas-games', value.game, value.slot]) directory = await directory.getDirectoryHandle(part, { create: true });
        return directory;
      };
      for (const [type, method] of [[root.FileSystemWritableFileStream, 'close'], [root.FileSystemSyncAccessHandle, 'flush']]) {
        if (!type?.prototype[method]) continue;
        const original = type.prototype[method];
        type.prototype[method] = function (...args) {
          const result = original.apply(this, args);
          if (result?.then) return result.then(value => { dirty(); return value; });
          dirty(); return result;
        };
      }
    }
    const NativeWorker = root.Worker;
    if (NativeWorker) {
      root.Worker = class extends NativeWorker {
        constructor(script, options = {}) {
          const url = new URL(String(script), root.location.href);
          if (url.origin === root.location.origin && /^\/games\//.test(url.pathname)) {
            url.searchParams.set('__nas_slot', value.slot);
            if (options.type === 'module') url.searchParams.set('__nas_module', '1');
            super(url.href, options);
          } else if (url.protocol === 'blob:') {
            const init = options.type === 'module'
              ? `import '/src/storage-shim.js';NASStorage.install(${JSON.stringify(value)});await import(${JSON.stringify(url.href)});`
              : `importScripts('/src/storage-shim.js');NASStorage.install(${JSON.stringify(value)});importScripts(${JSON.stringify(url.href)});`;
            const wrapper = URL.createObjectURL(new Blob([init], { type: 'text/javascript' }));
            super(wrapper, options);
            // Keep wrapper alive while the worker may still be booting.
            setTimeout(() => URL.revokeObjectURL(wrapper), 60000);
          } else super(script, options);
        }
      };
    }
  }
  const request = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); req.onblocked = () => reject(new Error('存储被另一个游戏窗口占用，请关闭后重试')); });
  const complete = tx => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error || new Error('浏览器存储事务失败')); });
  function base64(bytes) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  }
  function unbase64(value) { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }
  async function encode(value) {
    if (value === undefined) return { $type: 'undefined' };
    if (typeof value === 'bigint') return { $type: 'BigInt', value: String(value) };
    if (typeof value === 'number' && !Number.isFinite(value)) return { $type: 'Number', value: String(value) };
    if (value === null || typeof value !== 'object') return value;
    if (value instanceof Date) return { $type: 'Date', value: value.toISOString() };
    if (value instanceof ArrayBuffer) return { $type: 'ArrayBuffer', value: base64(new Uint8Array(value)) };
    if (ArrayBuffer.isView(value)) return { $type: value.constructor.name, value: base64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
    if (value instanceof Blob) return { $type: 'Blob', value: base64(new Uint8Array(await value.arrayBuffer())), mime: value.type };
    if (Array.isArray(value)) return { $type: 'Array', value: await Promise.all(value.map(encode)) };
    if (value instanceof Map) return { $type: 'Map', value: await encode([...value]) };
    if (value instanceof Set) return { $type: 'Set', value: await encode([...value]) };
    return { $type: 'Object', value: await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await encode(item)])) };
  }
  function decode(value) {
    if (!value || typeof value !== 'object') return value;
    switch (value.$type) {
      case 'undefined': return undefined;
      case 'BigInt': return BigInt(value.value);
      case 'Number': return Number(value.value);
      case 'Date': return new Date(value.value);
      case 'ArrayBuffer': return unbase64(value.value).buffer;
      case 'Blob': return new Blob([unbase64(value.value)], { type: value.mime });
      case 'Array': return value.value.map(decode);
      case 'Map': return new Map(decode(value.value));
      case 'Set': return new Set(decode(value.value));
      case 'Object': return Object.fromEntries(value.value.map(([key, item]) => [key, decode(item)]));
      default: {
        const types = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array, DataView };
        if (!types[value.$type]) throw new Error('未知存档数据类型');
        return new types[value.$type](unbase64(value.value).buffer);
      }
    }
  }
  const persistent = name => !/(?:unitycache|unity-cache|download|asset.?cache|^cache)/i.test(name);
  const opfsPaths = () => context.game === 'celeste' ? ['Celeste/Saves'] : context.game === 'terraria' ? ['tsaves', 'Terraria'] : [];
  const validPath = value => typeof value === 'string' && value.split('/').every(part => part && part !== '.' && part !== '..' && !/[\\\0]/.test(part));
  const savePath = value => validPath(value) && opfsPaths().some(prefix => value.startsWith(prefix + '/'));
  async function directoryAt(directory, parts, create) {
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create });
    return directory;
  }
  async function snapshot() {
    const local = {};
    // The FNA loader's options may contain Steam credentials; only its save files sync.
    if (native.local && context.engine !== 'fna') for (const key of Object.keys(root.localStorage).sort()) local[key] = root.localStorage.getItem(key);
    const databases = [];
    if (!native.databases) throw new Error('此浏览器不支持存档数据库枚举，请使用新版 Chrome、Edge 或 Firefox');
    for (const descriptor of (await factory.databases()).filter(db => persistent(db.name)).sort((a, b) => a.name.localeCompare(b.name))) {
      const db = await request(factory.open(descriptor.name));
      try {
        const stores = [];
        for (const name of [...db.objectStoreNames].sort()) {
          const tx = db.transaction(name, 'readonly'), done = complete(tx), store = tx.objectStore(name);
          const schema = { name, keyPath: store.keyPath, autoIncrement: store.autoIncrement, indexes: [...store.indexNames].map(name => { const index = store.index(name); return { name, keyPath: index.keyPath, unique: index.unique, multiEntry: index.multiEntry }; }) };
          const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
          await done;
          stores.push({ ...schema, records: await Promise.all(values.map(async (value, i) => ({ key: await encode(keys[i]), value: await encode(value) }))) });
        }
        databases.push({ name: descriptor.name, version: db.version, stores });
      } finally { db.close(); }
    }
    const opfs = [];
    if (opfsPaths().length) {
      if (!native.directory) throw new Error('此游戏需要 HTTPS 下的浏览器文件存储');
      const directory = await navigator.storage.getDirectory();
      async function walk(handle, prefix) {
        const entries = []; for await (const entry of handle.values()) entries.push(entry);
        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
          const filePath = prefix + '/' + entry.name;
          if (entry.kind === 'directory') await walk(entry, filePath);
          else { const file = await entry.getFile(); opfs.push({ path: filePath, data: base64(new Uint8Array(await file.arrayBuffer())) }); }
        }
      }
      for (const prefix of opfsPaths()) {
        try { await walk(await directoryAt(directory, prefix.split('/'), false), prefix); }
        catch (error) { if (error.name !== 'NotFoundError') throw error; }
      }
    }
    return { schema: 1, localStorage: local, databases, opfs };
  }
  async function restore(snapshot) {
    if (snapshot.schema !== 1 || !snapshot.localStorage || !Array.isArray(snapshot.databases) || !Array.isArray(snapshot.opfs)) throw new Error('存档格式无效');
    if (snapshot.opfs.some(file => !savePath(file.path))) throw new Error('存档含有无效的文件路径');
    muted = true;
    try {
      root.localStorage?.clear();
      for (const [key, value] of Object.entries(snapshot.localStorage)) if (context.engine !== 'fna') root.localStorage.setItem(key, value);
      if (!native.databases) throw new Error('请使用支持 IndexedDB.databases 的新版浏览器');
      for (const db of await factory.databases()) if (persistent(db.name)) await request(factory.deleteDatabase(db.name));
      for (const item of snapshot.databases) {
        if (!item.name || !persistent(item.name) || !Array.isArray(item.stores)) throw new Error('存档数据库格式无效');
        const opening = factory.open(item.name, item.version);
        opening.onupgradeneeded = () => {
          for (const schema of item.stores) {
            const store = opening.result.createObjectStore(schema.name, { keyPath: schema.keyPath, autoIncrement: schema.autoIncrement });
            for (const index of schema.indexes) store.createIndex(index.name, index.keyPath, index);
          }
        };
        const db = await request(opening);
        try {
          if (item.stores.length) {
            const tx = db.transaction(item.stores.map(store => store.name), 'readwrite'), done = complete(tx);
            for (const schema of item.stores) {
              const store = tx.objectStore(schema.name);
              for (const record of schema.records) {
                if (schema.keyPath !== null) store.put(decode(record.value));
                else store.put(decode(record.value), decode(record.key));
              }
            }
            await done;
          }
        } finally { db.close(); }
      }
      if (opfsPaths().length) {
        const directory = await navigator.storage.getDirectory();
        for (const prefix of opfsPaths()) {
          const parts = prefix.split('/'), name = parts.pop();
          try { await (await directoryAt(directory, parts, false)).removeEntry(name, { recursive: true }); }
          catch (error) { if (error.name !== 'NotFoundError') throw error; }
        }
        for (const file of snapshot.opfs) {
          const parts = file.path.split('/'), name = parts.pop(), parent = await directoryAt(directory, parts, true);
          const handle = await parent.getFileHandle(name, { create: true });
          const writer = await handle.createWritable();
          await writer.write(unbase64(file.data)); await writer.close();
        }
      }
    } finally { muted = false; }
  }
  async function pending(value) {
    const opening = native.open('nas-library-pending', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('saves');
    const db = await request(opening);
    try {
      const tx = db.transaction('saves', value === undefined ? 'readonly' : 'readwrite'), done = complete(tx), store = tx.objectStore('saves');
      const operation = value === undefined ? store.get(prefix) : value === null ? store.delete(prefix) : store.put(value, prefix);
      const result = await request(operation); await done; return result;
    } finally { db.close(); }
  }
  root.NASStorage = { install, snapshot, restore, pending, native, request, complete, get channel() { return channel; } };
})(globalThis);
