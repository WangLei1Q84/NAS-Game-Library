import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { extractResources } from '../src/fna-resources.js';

function archive(entries) {
  const chunks = [];
  for (const [name, content] of entries) {
    const data = Buffer.from(content), header = Buffer.alloc(512);
    header.write(name); header.write(data.length.toString(8).padStart(11, '0'), 124);
    header.fill(32, 148, 156); header[156] = 48;
    header.write(header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0') + '\0 ', 148);
    chunks.push(header, data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  return Buffer.concat([...chunks, Buffer.alloc(1024)]);
}

function directory(files = new Map(), prefix = '') {
  return {
    getDirectoryHandle: async name => directory(files, prefix + name + '/'),
    getFileHandle: async name => ({ createWritable: async () => {
      const chunks = [];
      return {
        write: async bytes => chunks.push(Buffer.from(bytes)),
        close: async () => files.set(prefix + name, Buffer.concat(chunks)),
        abort: async () => {},
      };
    } }),
  };
}

function fragmented(bytes) {
  let offset = 0;
  return new ReadableStream({ pull(controller) {
    if (offset === bytes.length) return controller.close();
    const size = Math.min(offset % 509 + 1, bytes.length - offset);
    controller.enqueue(bytes.subarray(offset, offset + size)); offset += size;
  } });
}

test('resource installation streams across arbitrary boundaries and preserves game saves', async () => {
  const files = new Map([['Celeste/Saves/0.celeste', Buffer.from('existing progress')]]);
  const content = '你好'.repeat(8000), exe = 'FNA assembly';
  const bytes = archive([['Content/Dialog/chinese.txt', content], ['Celeste.exe', exe]]);
  const compressed = fragmented(gzipSync(bytes)).pipeThrough(new DecompressionStream('gzip'));
  await extractResources(compressed, directory(files), 'celeste', { files: 2, bytes: Buffer.byteLength(content + exe) });
  assert.equal(files.get('Content/Dialog/chinese.txt').toString(), content);
  assert.equal(files.get('Celeste.exe').toString(), exe);
  assert.equal(files.get('Celeste/Saves/0.celeste').toString(), 'existing progress');
  assert.equal(files.has('.ContentExists'), false);
});

test('resource packages cannot write save directories or escape Content', async () => {
  for (const path of ['tsaves/Players/hero.plr', 'Terraria/Worlds/world.wld', 'Content/../tsaves/hero', '/Content/a', 'Content\\a', 'Celeste.exe']) {
    const files = new Map();
    await assert.rejects(extractResources(fragmented(archive([[path, 'x']])), directory(files), 'terraria', { files: 1, bytes: 1 }), /无效路径/);
    assert.equal(files.size, 0);
  }
});

test('truncation, corrupt headers and incomplete file lists cannot complete installation', async () => {
  const complete = archive([['Content/Images/a.xnb', 'image data']]);
  const corrupt = Buffer.from(complete); corrupt[0] ^= 1;
  for (const bytes of [complete.subarray(0, 518), corrupt]) {
    await assert.rejects(extractResources(fragmented(bytes), directory(), 'terraria', { files: 1, bytes: 10 }));
  }
  await assert.rejects(extractResources(fragmented(complete), directory(), 'terraria', { files: 2, bytes: 10 }), /文件数量不完整/);
  const badGzip = gzipSync(complete).subarray(0, -6);
  await assert.rejects(extractResources(fragmented(badGzip).pipeThrough(new DecompressionStream('gzip')), directory(), 'terraria', { files: 1, bytes: 10 }));
});
