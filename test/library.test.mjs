import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from '../server.mjs';

const save = (game, local = {}) => ({ game_id: game === 'balatro' ? 'atb_balatro' : 'nas_' + game, version: '1.0.0', data: game === 'balatro' ? local : { 'snapshot.json': JSON.stringify({ schema: 1, localStorage: local, databases: [], opfs: [] }) } });
async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'nas-library-test-'));
  const server = await createServer({ savesDir: directory });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const api = async (route, method = 'GET', data) => {
    const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, data: await response.json() };
  };
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); assert.ok(path.basename(directory).startsWith('nas-library-test-')); await rm(directory, { recursive: true, force: true }); });
  return { directory, base, api };
}
test('all games have separate stores and Balatro shares the original API without migration', async t => {
  const { directory, api } = await fixture(t);
  const games = (await api('/api/games')).data.games;
  assert.equal(games.length, 8);
  for (const game of games) {
    const route = `/api/games/${game.id}/saves`;
    const slot = (await api(route, 'POST', { name: '独立进度', save: save(game.id, { progress: game.id }) })).data;
    assert.equal((await api(route)).data.saves.length, 1);
    const file = path.join(directory, ...(game.id === 'balatro' ? [] : ['games', game.id]), slot.id + '.json');
    assert.equal(JSON.parse(await readFile(file)).save.game_id, slot.save.game_id);
    for (const other of games.filter(other => other.id !== game.id)) assert.equal((await api(`/api/games/${other.id}/saves/${slot.id}`)).status, 404);
    if (game.id === 'balatro') assert.deepEqual((await api('/api/saves/' + slot.id)).data, slot);
    else assert.equal((await api('/api/saves/' + slot.id)).status, 404);
    const changed = await api(route + '/' + slot.id, 'PUT', { revision: 1, save: save(game.id, { progress: 'updated' }) });
    assert.equal(changed.status, 200);
    assert.equal((await api(route + '/' + slot.id, 'PUT', { revision: 1, save: save(game.id) })).status, 409);
    assert.equal((await api(route, 'POST', { name: 'wrong game', save: save(game.id === 'balatro' ? 'pvz' : 'balatro') })).status, 400);
  }
});
test('large world saves exceed the legacy limit while remaining game-specific', async t => {
  const { api } = await fixture(t);
  const world = save('terraria');
  world.data['snapshot.json'] = JSON.stringify({ schema: 1, localStorage: {}, databases: [], opfs: [{ path: 'tsaves/Worlds/a.wld', data: 'A'.repeat(9 * 1024 * 1024) }] });
  const created = await api('/api/games/terraria/saves', 'POST', { name: '世界', save: world });
  assert.equal(created.status, 201);
  assert.deepEqual((await api('/api/games/terraria/saves/' + created.data.id)).data.save.data, world.data);
  assert.equal((await api('/api/games/unknown/saves')).status, 404);
});
test('launcher, isolated worker bootstraps and binary ranges preserve hosting boundaries', async t => {
  const { base, api } = await fixture(t);
  assert.match(await (await fetch(base)).text(), /你的游戏库/);
  assert.match(await (await fetch(base + '/play/pvz')).text(), /game-stage/);
  const slot = (await api('/api/games/balatro/saves', 'POST', { name: 'test', save: save('balatro') })).data;
  const boot = await fetch(base + '/games/balatro/index.html?slot=' + slot.id);
  assert.match(await boot.text(), /game-bridge.js/);
  assert.equal(boot.headers.get('Cross-Origin-Opener-Policy'), 'same-origin');
  assert.equal(boot.headers.get('Cross-Origin-Embedder-Policy'), 'require-corp');
  const cover = await fetch(base + '/web/covers/balatro.jpg', { headers: { Range: 'bytes=0-15' } });
  assert.equal(cover.status, 206); assert.equal((await cover.arrayBuffer()).byteLength, 16);
  assert.equal((await fetch(base + '/web/covers/balatro.jpg', { headers: { Range: 'bytes=999999999-' } })).status, 416);
  for (const route of ['/games/balatro/../../server.mjs', '/games/pvz/installed.json', '/games/pvz/%2e%2e%5c%2e%2e%5cserver.mjs', '/web/player.html']) assert.equal((await fetch(base + route)).status, 404);
});
