// Keep the Unity build and its font/icon repair in the same browser cache.
window.NAS20 = (() => {
  const manifest = fetch('/src/20minutes-resources.json', { cache: 'no-store' }).then(async response => {
    if (!response.ok) throw new Error('无法读取游戏资源清单');
    return response.json();
  });
  async function merge(parts, key, fetchPart) {
    const build = await manifest;
    const files = parts.map(part => {
      const file = build.files.find(file => part.endsWith(file.path));
      if (!file) throw new Error('未知的游戏资源：' + part);
      return file;
    });
    const type = key.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
    const size = files.reduce((sum, file) => sum + file.size, 0);
    // Browser storage can be disabled or full; the downloaded game still runs.
    const cache = window.caches ? await caches.open('nas-20minutes-' + build.version).catch(() => null) : null;
    const cached = await cache?.match(key);
    if (cached && Number(cached.headers.get('Content-Length')) === size) {
      return URL.createObjectURL(new Blob([await cached.arrayBuffer()], { type }));
    }
    const buffers = await Promise.all(parts.map(async (part, index) => {
      const buffer = await fetchPart(part);
      if (buffer.byteLength !== files[index].size) throw new Error('游戏资源不完整，请刷新重试：' + part);
      if (crypto.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', buffer);
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        if (hash !== files[index].sha256) throw new Error('游戏资源校验失败，请刷新重试：' + part);
      }
      return buffer;
    }));
    const blob = new Blob(buffers, { type });
    if (cache) await cache.put(key, new Response(blob, { headers: { 'Content-Type': type, 'Content-Length': String(size) } })).catch(() => {});
    return URL.createObjectURL(blob);
  }
  return { merge };
})();
