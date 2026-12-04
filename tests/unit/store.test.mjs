import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
// 假云端：doc(p).get/set/delete，collection(c).get；记录写入
function fakeDb(cloud) {
  const writes = [];
  const snap = (id, v) => ({ id, exists: v !== undefined, data: () => structuredClone(v) });
  return { writes,
    doc: p => ({ get: async () => snap(p.split('/')[1], cloud[p]), set: async v => { writes.push(p); cloud[p] = v; }, delete: async () => { delete cloud[p]; } }),
    collection: c => ({ get: async () => ({ docs: Object.keys(cloud).filter(k => k.startsWith(c + '/')).map(k => snap(k.slice(c.length + 1), cloud[k])) }) }) };
}
test('Store.init：本机较新的文档排队上传，云端较新的覆盖本机，作答记录按条合并', async () => {
  const local = { 'app/state': { v: 2, _t: 20 }, 'srs/a': { c: {}, _t: 1 }, 'att/2026-01': { a: [{ id: 'x', t: 1 }], _t: 1 } };
  const cloud = { 'app/state': { v: 2, _t: 10 }, 'srs/a': { c: { k: 1 }, _t: 5 }, 'att/2026-01': { a: [{ id: 'y', t: 2 }], _t: 2 } };
  const db = fakeDb(cloud), written = {};
  const g = load(['000-util.js', '005-store.js'], {
    document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Platform: { loadDocs: async () => structuredClone(local), cloudDb: async () => db, writeDoc: (p, o) => { written[p] = o; }, saveKeys() {}, dropDoc() {} },
  });
  mock.timers.enable({ apis: ['setTimeout'] }); const p = g.Store.init(); await p; mock.timers.reset();
  assert.equal(g.Store.mode, 'cloud');
  assert.equal(g.Store.docs['srs/a'].c.k, 1);                       // 云端较新
  assert.equal(g.Store.docs['app/state']._t, 20);                   // 本机较新，保留并排队
  assert.deepEqual(g.Store.docs['att/2026-01'].a.map(r => r.id).join(), 'x,y'); // 按条合并
  assert.ok(g.Store.timers['app/state'] && g.Store.timers['att/2026-01']);
  await g.Store.flushAll(); assert.deepEqual([...db.writes].sort(), ['app/state', 'att/2026-01']);
});
