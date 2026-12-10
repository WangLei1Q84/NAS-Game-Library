import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from '../server.mjs';

const envelope = (value = 'return {round=1}') => ({ game_id: 'atb_balatro', version: '1.0.0', data: { '1/save.jkr': value, 'settings.jkr': 'return {profile=1}' } });

async function fixture(t) {
  const parent = await realpath(tmpdir());
  const directory = await mkdtemp(path.join(parent, 'balatro-web-saves-tests-'));
  const server = await createServer({ savesDir: directory });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function api(route = '', method = 'GET', data, headers = {}) {
    const response = await fetch(base + '/api/saves' + route, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, data: await response.json() };
  }
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(await realpath(directory)), parent);
    assert.ok(path.basename(directory).startsWith('balatro-web-saves-tests-'));
    await rm(directory, { recursive: true, force: true });
  });
  return { directory, server, base, api };
}

test('named saves preserve the existing JSON envelope and persist on disk', async t => {
  const { directory, api } = await fixture(t);
  const created = await api('', 'POST', { name: '红色牌组「一」', save: envelope() });
  assert.equal(created.status, 201);
  assert.equal(created.data.revision, 1);
  const id = created.data.id;
  const stored = JSON.parse(await readFile(path.join(directory, id + '.json')));
  assert.deepEqual(stored.save.data, envelope().data);
  assert.equal(stored.name, '红色牌组「一」');
  assert.equal((await api()).data.saves[0].id, id);
  assert.deepEqual((await api('/' + id)).data, stored);
  const restarted = await createServer({ savesDir: directory });
  await new Promise(resolve => restarted.listen(0, '127.0.0.1', resolve));
  const response = await fetch('http://127.0.0.1:' + restarted.address().port + '/api/saves/' + id);
  assert.deepEqual((await response.json()).save.data, envelope().data);
  restarted.closeAllConnections();
  await new Promise(resolve => restarted.close(resolve));
});

test('concurrent updates reject stale revisions and retain a recovery copy', async t => {
  const { directory, api } = await fixture(t);
  const slot = (await api('', 'POST', { name: 'Concurrent', save: envelope() })).data;
  const results = await Promise.all(['round=2', 'round=3'].map(value => api('/' + slot.id, 'PUT', { revision: 1, save: envelope(value) })));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const current = (await api('/' + slot.id)).data;
  assert.equal(current.revision, 2);
  const history = JSON.parse(await readFile(path.join(directory, '.history', slot.id, '1.json')));
  assert.deepEqual(history.save, slot.save);
  assert.equal((await api('/' + slot.id, 'PUT', { revision: 1, save: envelope('stale') })).status, 409);
  assert.deepEqual((await api('/' + slot.id)).data, current);
});

test('independent slots do not share progress', async t => {
  const { api } = await fixture(t);
  const first = (await api('', 'POST', { name: 'A', save: envelope('A') })).data;
  const second = (await api('', 'POST', { name: 'B', save: envelope('B') })).data;
  await api('/' + first.id, 'PUT', { revision: 1, save: envelope('A2') });
  assert.equal((await api('/' + second.id)).data.save.data['1/save.jkr'], 'B');
});

test('invalid input, foreign sites and oversized uploads cannot change saves', async t => {
  const { api, base } = await fixture(t);
  for (const input of [
    { name: '', save: envelope() },
    { name: 'a'.repeat(49), save: envelope() },
    { name: 'Bad', save: { ...envelope(), game_id: 'other' } },
    { name: 'Bad', save: { ...envelope(), data: [] } },
    { name: 'Bad', save: { ...envelope(), data: { a: 42 } } },
  ]) assert.equal((await api('', 'POST', input)).status, 400);
  assert.equal((await api('', 'POST', { name: 'Foreign', save: envelope() }, { Origin: 'https://unrelated.example' })).status, 403);
  assert.equal((await api('', 'POST', { name: 'Large', save: envelope('x'.repeat(8 * 1024 * 1024)) })).status, 413);
  const invalid = await fetch(base + '/api/saves', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken' });
  assert.equal(invalid.status, 400);
  assert.deepEqual((await api()).data.saves, []);
});

test('save files and server source are never served as static assets', async t => {
  const { base } = await fixture(t);
  for (const route of ['/server.mjs', '/saves/anything.json', '/package.json', '/src/%2e%2e/server.mjs', '/src/%2e%2e%2fserver.mjs']) {
    assert.equal((await fetch(base + route)).status, 404);
  }
  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/src/saves.js')).status, 200);
});

test('deleting requires the current revision and retains a recoverable backup', async t => {
  const { directory, api } = await fixture(t);
  const slot = (await api('', 'POST', { name: 'Delete', save: envelope() })).data;
  assert.equal((await api('/' + slot.id, 'DELETE', { revision: 0 })).status, 409);
  assert.equal((await api('/' + slot.id, 'DELETE', { revision: 1 })).status, 200);
  assert.equal((await api('/' + slot.id)).status, 404);
  assert.equal((await readdir(path.join(directory, '.trash'))).length, 1);
  assert.deepEqual((await api()).data.saves, []);
});
