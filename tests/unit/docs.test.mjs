import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const g = load(['000-util.js', '005-store.js', '006-docs.js', '010-state.js'], {
  document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, Platform: {},
});
const XSS = 'x"><img src=x onerror=alert(1)>';

test('docProblem：App 自己写出的各类文档都能通过', () => {
  const ok = {
    'app/state': g.defaultState(), 'app/prefs': { fs: 17 },
    'course/c1': { id: 'c1', title: '课', cover: 'asset:cover', assets: { cover: { l: 'b1' } }, chapters: [{ id: 'ch1', sections: [{ id: 's1', points: ['要点'] }] }] },
    'sec/s1': { items: [{ id: 'k1', t: 'kp', kps: ['k0'] }], order: ['k1'] },
    'srs/c1': { c: { k1: { reps: 1, lapses: 0 } } },
    'note/n1': { id: 'n1', course: 'c1', sec: null, imgs: { i1: { l: 'f1' } } },
    'mat/m1': { id: 'm1', course: '' }, 'job/j1': { id: 'j1' },
    'att/2026-12': { a: [{ id: 'k1', s: 's1', c: 'c1', t: 1 }] }, 'ask/2026-12': { a: [{ id: 'q1', item: 'k1', kps: ['k0'] }] },
  };
  for (const [k, v] of Object.entries(ok)) assert.equal(g.docProblem(k, v), '', k);
});

test('docProblem：不误拦 App 写出的长 id、带点号的 id、课程列表形式的 c', () => {
  const L = 'L'.repeat(70), ok = {
    ['course/' + L]: { id: L, chapters: [{ id: L + 'c1', sections: [{ id: L + 'c1s1', points: [1, '要点'] }] }] },
    ['sec/' + L + 'c1s1']: { items: [{ id: L + 'c1s1-h36', t: 'kp', kps: ['k.1'] }], order: [L + 'c1s1-h36'] },
    ['srs/' + L]: { c: { [L + 'c1s1-h36']: { reps: 1 } } },
    'course/math.101': { id: 'math.101', chapters: [{ id: 'math.101c1', sections: [{ id: 'math.101c1s1' }] }] },
    'ask/2026-12': { a: [{ id: 'q1', c: ['c1', 'c2'], s: '', kps: [] }, { id: 'q2', c: [], s: '' }] },
    'att/2026-12': { a: [{ id: L + 'c1s1-h36', s: L + 'c1s1', c: L, kps: ['k.1'] }] },
  };
  for (const [k, v] of Object.entries(ok)) assert.equal(g.docProblem(k, v), '', k);
});

test('docProblem：id 里带 HTML、类型不对的文档被拦下', () => {
  const bad = {
    ['course/' + XSS]: { id: XSS },
    'course/c1': { id: 'c2' },
    'course/c3': { id: 'c3', assets: [] },
    'course/c4': { id: 'c4', cover: 123 },
    'sec/s1': { items: [{ id: XSS }] },
    'sec/s2': { items: 5 },
    'srs/c1': { c: { [XSS]: {} } },
    'note/n1': { id: 'n1', course: XSS },
    'note/n2': { id: 'n2', imgs: [] },
    'att/2026-12': { a: [{ id: 'k1', s: XSS }] },
    'ask/2026-12': { a: [{ id: 'q1', c: ['c1', XSS] }] },
    'course/c2': { id: 'c2', chapters: [{ id: 'ch1', sections: [{ id: 'a\\b' }] }] },
    'sec/s3': { items: [{ id: 'k\n1' }] },
    'app/state': { stats: [], log: {} },
  };
  for (const [k, v] of Object.entries(bad)) assert.notEqual(g.docProblem(k, v), '', k);
  assert.notEqual(g.docProblem('sec/s1', null), '');
});

test('setAsideBadDocs：有问题的文档移到 Store.aside，好的留下，app/ 文档不动', () => {
  const S = g.Store;
  Object.assign(S.docs, { 'sec/a': { items: [{ id: 'k1' }] }, 'sec/b': { items: 'x' }, 'app/state': { stats: [] }, 'other/x': 5 });
  g.setAsideBadDocs();
  assert.ok(S.docs['sec/a']); assert.ok(!S.docs['sec/b']); assert.deepEqual(Object.keys(S.aside), ['sec/b']);
  assert.ok(S.docs['app/state'] && S.docs['other/x'] === 5);
});
