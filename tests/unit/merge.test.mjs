import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const g = load(['000-util.js', '005-store.js', '010-state.js'], { document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, Platform: {} });
test('mergeLog：同一条记录保留字段更多的那份，按时间排序，_t 取较大值', () => {
  const a = { a: [{ id: 'x', t: 2, g: 3 }, { id: 'y', t: 1 }], _t: 5 }, b = { a: [{ id: 'x', t: 2, g: 3, ms: 900 }], _t: 9 };
  const m = g.mergeLog(a, b);
  assert.deepEqual([...m.a.map(r => r.id)], ['y', 'x']); assert.equal(m.a[1].ms, 900); assert.equal(m._t, 9);
});
test('migrateState：书签并入收藏并删除 bookmarks', () => {
  const m = { ...g.defaultState(), bookmarks: { c1: [{ it: 'i1' }, { it: 'i2' }] } };
  assert.equal(g.migrateState(m), true); assert.deepEqual(structuredClone(m.stars), { i1: 1, i2: 1 }); assert.ok(!('bookmarks' in m));
  assert.equal(g.migrateState(m), false);
});
