import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeReviewEnv() {
  const ls = new Map();
  const docs = new Map();
  let seq = 1;
  const g = load([
    '000-util.js',
    '005-store.js',
    '010-state.js',
    '015-content.js',
    '020-fsrs.js',
    '025-derive.js',
    '027-attempts.js',
    '028-mastery.js',
    '065-today.js',
    '067-homecfg.js',
    '066-home.js',
    '090-session.js',
    '097-item-edit.js',
    '100-new-course.js',
  ], {
    document: {
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: () => ({ innerHTML: '', content: { firstElementChild: { remove() {}, classList: { add() {}, remove() {} } } } }),
      body: { append: () => {} },
    },
    localStorage: {
      getItem: k => ls.get(k) ?? null,
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: k => ls.delete(k),
      clear: () => ls.clear(),
    },
    Platform: {
      id: 'test',
      native: false,
      aiConfigurable: false,
      loadDocs: async () => ({}),
      writeDoc: (k, v) => docs.set(k, structuredClone(v)),
      dropDoc: k => docs.delete(k),
      saveKeys: () => {},
      cloudDb: async () => null,
      haptic: () => {},
    },
    newId: p => `${p}${seq++}`,
    logEvent: () => {},
    toast: () => {},
    rerender: () => {},
    updateSessionBar: () => {},
    syncEndCard: () => {},
    advance: () => {},
    moreFeed: () => {},
    postHTML: () => '',
    askedRows: () => [],
    checkConquer: () => false,
    AI: { A: null },
    Motion: { confetti() {}, pop() {}, anim() {}, tick() {}, ok: () => false },
  });
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS };
  return g;
}

describe('Knowledge-Point-Centric Spaced Repetition & Fresh-Question Review', () => {
  it('excludes individual questions from dueItems() and courseStats().due so questions never pile up', () => {
    const g = makeReviewEnv();
    const c = g.createCourse({
      title: '学习科学',
      chapters: [{ title: '第一章', sections: [{ title: '1.1 间隔重复' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp1', t: 'kp', title: '间隔效应', q: '分散学习优于集中突击' },
      { id: 'q1', t: 'tf', q: '集中突击更好', a: false, pr: 1, kps: ['kp1'] },
      { id: 'q2', t: 'choice', q: '关于间隔重复', o: ['A', 'B'], a: 0, pr: 1, kps: ['kp1'] },
    ]);
    const past = Date.now() - 2 * g.DAY;
    // Even if questions have past due timestamps, dueItems() and courseStats().due only track KPs
    g.setSt(g.ITEMS.get('q1'), { s: 1, d: 5, reps: 1, lapses: 0, last: past, due: past, ivl: 1, lr: 3 });
    g.setSt(g.ITEMS.get('q2'), { s: 1, d: 5, reps: 1, lapses: 0, last: past, due: past, ivl: 1, lr: 3 });
    assert.equal(g.dueItems().length, 0);
    assert.equal(g.courseStats(c).due, 0);

    // Making the KP itself due surfaces exactly 1 due item
    g.setSt(g.ITEMS.get('kp1'), { s: 4, d: 5, reps: 1, lapses: 0, last: past, due: past, ivl: 4, lr: 3 });
    assert.deepEqual([...g.dueItems().map(x => x.id)], ['kp1']);
    assert.equal(g.courseStats(c).due, 1);
  });

  it('gives generous KP review intervals on correct answers and never shortens existing intervals', () => {
    const g = makeReviewEnv();
    const c = g.createCourse({
      title: '学习科学',
      chapters: [{ title: '第一章', sections: [{ title: '1.1 间隔重复' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp1', t: 'kp', title: '间隔效应', q: '要点' },
      { id: 'q1', t: 'tf', q: '判断题', a: false, pr: 1, kps: ['kp1'] },
    ]);
    const now = Date.now();
    const kp1 = g.ITEMS.get('kp1');
    const q1 = g.ITEMS.get('q1');

    // Case 1: Fresh KP verified by answering a question right -> generous interval (>= 10 days, not 4 days)
    const r1 = g.syncKpFromQuestion(q1, true, now);
    assert.equal(r1.primary.id, 'kp1');
    assert.ok(g.getSt(kp1).ivl >= 10, `expected generous interval >= 10d, got ${g.getSt(kp1).ivl}`);

    // Case 2: KP already scheduled 25 days out -> answering another question right must NOT shorten it
    const farDue = g.dayStart(now) + 25 * g.DAY;
    g.setSt(kp1, { s: 25, d: 4.5, reps: 3, lapses: 0, last: now - 5 * g.DAY, due: farDue, ivl: 25, lr: 3 });
    g.syncKpFromQuestion(q1, true, now);
    assert.equal(g.getSt(kp1).due, farDue);
    assert.equal(g.getSt(kp1).ivl, 25);

    // Case 3: KP was just studied (ivl 4d) and user passes practice question -> extends to >= 10d
    g.setSt(kp1, { s: 3.7, d: 5, reps: 1, lapses: 0, last: now - 1000, due: g.dayStart(now) + 4 * g.DAY, ivl: 4, lr: 3 });
    g.syncKpFromQuestion(q1, true, now);
    assert.ok(g.getSt(kp1).ivl >= 10, `expected extended interval >= 10d, got ${g.getSt(kp1).ivl}`);

    // Case 4: Answering wrong pulls KP back to near-term review (lapse)
    g.syncKpFromQuestion(q1, false, now);
    assert.equal(g.getSt(kp1).lr, 1);
    assert.ok(g.getSt(kp1).due <= now + g.DAY);
  });

  it('prefers fresh unseen questions when reviewing due KPs and falls back to KP card when no questions exist', () => {
    const g = makeReviewEnv();
    const c = g.createCourse({
      title: '学习科学',
      chapters: [{ title: '第一章', sections: [{ title: '1.1 间隔重复' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp1', t: 'kp', title: '间隔效应', q: '要点1' },
      { id: 'kp2', t: 'kp', title: '纯概念无题', q: '要点2' },
      { id: 'q_old', t: 'tf', q: '做过且高正确率的旧题', a: false, pr: 1, kps: ['kp1'] },
      { id: 'q_new', t: 'choice', q: '从未做过的新题', o: ['A', 'B'], a: 0, pr: 1, kps: ['kp1'] },
    ]);
    const now = Date.now();
    // Mark q_old as done twice with 100% accuracy
    g.attAdd({ id: 'q_old', c: c.id, s: sid, t: now - 5 * g.DAY, m: 'practice', g: 3, ok: true, first: true });
    g.attAdd({ id: 'q_old', c: c.id, s: sid, t: now - 2 * g.DAY, m: 'practice', g: 3, ok: true, first: true });

    const kp1 = g.ITEMS.get('kp1');
    const kp2 = g.ITEMS.get('kp2');
    const built = g.buildKpReviewQueue([kp1, kp2], { rand: () => 0.1 });

    assert.equal(built.items.length, 2);
    assert.equal(built.items[0].id, 'q_new', 'must pick unseen fresh question over old high-accuracy question');
    assert.deepEqual({ ...built.reviewKpMap.get('q_new') }, { kpId: 'kp1', isFresh: true });
    assert.equal(built.items[1].id, 'kp2', 'KP without linked questions falls back to KP card');
  });

  it('completes KP review when fresh review question is answered right and removes KP from dueItems()', () => {
    const g = makeReviewEnv();
    const c = g.createCourse({
      title: '学习科学',
      chapters: [{ title: '第一章', sections: [{ title: '1.1 间隔重复' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp1', t: 'kp', title: '间隔效应', q: '要点' },
      { id: 'q_fresh', t: 'tf', q: '新检验题', a: true, pr: 1, kps: ['kp1'] },
    ]);
    const now = Date.now();
    const kp1 = g.ITEMS.get('kp1');
    g.setSt(kp1, { s: 4, d: 5, reps: 1, lapses: 0, last: now - 5 * g.DAY, due: now - g.DAY, ivl: 4, lr: 3 });

    const pr = { kind: 'review' };
    g.Feed.params = pr;
    g.Feed.queue = g.buildQueue(pr);
    assert.equal(g.Feed.queue.length, 1);
    assert.equal(g.Feed.queue[0].id, 'q_fresh');
    assert.equal(pr.reviewKpMap.get('q_fresh')?.kpId, 'kp1');

    const p = {
      pk: 'p1', it: g.Feed.queue[0], review: true, reviewKpId: 'kp1', isFreshReview: true,
      kpSync: null, kpSnaps: null, causeOpen: false,
      phase: 'back', picks: new Set(), pick: true, rev: new Set(), step: 0, g: null,
      snap: undefined, requeued: false, auto: true, open: false, sol: false, made: now, t0: now - 2000, att: null,
    };
    g.Feed.posts.set('p1', p);
    g.Feed.rendered = 1;
    g.rate(p, 3, false);

    // Due KP is now cleared and scheduled comfortably in the future (>= 7 days)
    assert.equal(g.dueItems().length, 0);
    assert.ok(g.getSt(kp1).ivl >= 7, `expected >= 7d interval after review pass, got ${g.getSt(kp1).ivl}`);
    // Counted as a review (t.r), not new (t.n), even though q_fresh had never been seen before
    assert.equal(g.todayStats().r, 1);
    assert.equal(g.todayStats().n, 0);
  });
});
