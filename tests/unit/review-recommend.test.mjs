import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeEnv(extraGlobals = {}) {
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
    '086-asks.js',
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
    ...extraGlobals,
  });
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS };
  return g;
}

describe('Multi-Signal Review Recommendation Engine (No Fixed Due Countdown)', () => {
  it('ignores expired SRS due timestamps when multi-question practice proves solid mastery', () => {
    const g = makeEnv();
    const c = g.createCourse({
      title: '计算机网络',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 TCP 拥塞控制' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_solid', t: 'kp', title: '慢开始与拥塞避免', q: '要点' },
      { id: 'q_s1', t: 'choice', q: '慢开始门限', o: ['A', 'B'], a: 0, pr: 1, kps: ['kp_solid'] },
      { id: 'q_s2', t: 'tf', q: '超时后门限减半', a: true, pr: 1, kps: ['kp_solid'] },
    ]);
    const now = Date.now();
    const kp = g.ITEMS.get('kp_solid');
    // Legacy due timestamp is 5 days overdue, but user answered both linked questions right 100%
    g.setSt(kp, { s: 4, d: 5, reps: 2, lapses: 0, last: now - 6 * g.DAY, due: now - 5 * g.DAY, ivl: 1, lr: 3 });
    g.attAdd({ id: 'q_s1', c: c.id, s: sid, t: now - 6 * g.DAY, m: 'practice', g: 3, ok: true, ms: 6000, first: true });
    g.attAdd({ id: 'q_s1', c: c.id, s: sid, t: now - 4 * g.DAY, m: 'review', g: 3, ok: true, ms: 5000, first: true });
    g.attAdd({ id: 'q_s2', c: c.id, s: sid, t: now - 4 * g.DAY, m: 'review', g: 3, ok: true, ms: 5500, first: true });

    const prof = g.kpReviewProfile(kp, now);
    assert.equal(prof.qAcc, 100);
    assert.equal(prof.recommended, false, '100% mastered KP should not be forced into review just because st.due passed');
    assert.equal(prof.level, 'good');
    assert.equal(g.dueItems().length, 0);
  });

  it('ranks KPs by accuracy/error rate, cognitive error cause (concept > slip), behavioral latency/hints, and AI asks', () => {
    const g = makeEnv();
    const c = g.createCourse({
      title: '操作系统',
      chapters: [{ title: '第 2 章', sections: [{ title: '2.1 进程同步' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_concept', t: 'kp', title: '信号量 PV 操作', q: '要点' },
      { id: 'kp_slip', t: 'kp', title: '互斥锁基础', q: '要点' },
      { id: 'kp_unver', t: 'kp', title: '管程机制', q: '要点' },
      { id: 'q_c1', t: 'choice', q: 'PV 顺序题', o: ['A', 'B', 'C'], a: 0, pr: 1, kps: ['kp_concept'] },
      { id: 'q_sl1', t: 'choice', q: '互斥题', o: ['A', 'B'], a: 0, pr: 1, kps: ['kp_slip'] },
      { id: 'q_u1', t: 'tf', q: '管程条件变量', a: true, pr: 1, kps: ['kp_unver'] },
    ]);
    const now = Date.now();
    const tPast = now - 3 * g.DAY;
    g.setSt(g.ITEMS.get('kp_concept'), { s: 4, d: 6, reps: 1, lapses: 1, last: tPast, due: now + 10 * g.DAY, ivl: 13, lr: 3 });
    g.setSt(g.ITEMS.get('kp_slip'), { s: 4, d: 5, reps: 1, lapses: 1, last: tPast, due: now + 10 * g.DAY, ivl: 13, lr: 3 });
    g.setSt(g.ITEMS.get('kp_unver'), { s: 4, d: 5, reps: 1, lapses: 0, last: tPast, due: now + 10 * g.DAY, ivl: 13, lr: 3 });

    // kp_concept: repeated wrong option + concept cause + AI question asked (even though due is 10 days in the future!)
    g.setSt(g.ITEMS.get('q_c1'), { s: 1, d: 7, reps: 2, lapses: 2, last: tPast + 2000, due: now + 5 * g.DAY, ivl: 5, lr: 1 });
    g.attAdd({ id: 'q_c1', c: c.id, s: sid, t: tPast, m: 'practice', g: 1, ok: false, ans: 1, cause: 'concept', by: 'me', first: true });
    g.attAdd({ id: 'q_c1', c: c.id, s: sid, t: tPast + 2000, m: 'review', g: 1, ok: false, ans: 1, cause: 'concept', by: 'me', first: true });
    g.Store.put('ask/' + c.id, {
      v: 1,
      list: [{ id: 'a1', t: tPast + 3000, c: c.id, s: sid, kps: ['kp_concept'], kind: 'concept', q: '为什么先 P 空闲再 P 互斥？' }],
    });

    // kp_slip: 1 wrong (slip) + 1 right
    g.attAdd({ id: 'q_sl1', c: c.id, s: sid, t: tPast, m: 'practice', g: 1, ok: false, ans: 1, cause: 'slip', by: 'me', first: true });
    g.attAdd({ id: 'q_sl1', c: c.id, s: sid, t: tPast + 2000, m: 'review', g: 3, ok: true, ans: 0, first: true });

    const recs = g.recommendReviewKps({ course: c.id, now });
    assert.ok(recs.length >= 2);
    assert.equal(recs[0].kp.id, 'kp_concept', 'concept error + fail streak + AI ask must rank #1 regardless of future due date');
    assert.equal(recs[0].profile.level, 'urgent');
    assert.ok(recs[0].profile.reasons.some(r => r.includes('连错') || r.includes('错因')));

    const pConcept = g.kpReviewProfile(g.ITEMS.get('kp_concept'), now);
    const pSlip = g.kpReviewProfile(g.ITEMS.get('kp_slip'), now);
    const pUnver = g.kpReviewProfile(g.ITEMS.get('kp_unver'), now);
    assert.ok(pConcept.score > pSlip.score, `expected concept failure (${pConcept.score}) > slip (${pSlip.score})`);
    assert.equal(pUnver.unverified, true);
    assert.ok(pUnver.reasons.includes('待做题检验'));
  });

  it('cools down items answered right today while keeping items failed today urgent', () => {
    const g = makeEnv();
    const c = g.createCourse({
      title: '数据结构',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 栈与队列' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_ok_today', t: 'kp', title: '循环队列判满', q: '要点' },
      { id: 'kp_bad_today', t: 'kp', title: '共享栈边界', q: '要点' },
      { id: 'q_ok', t: 'tf', q: '(rear+1)%N == front', a: true, pr: 1, kps: ['kp_ok_today'] },
      { id: 'q_bad', t: 'tf', q: 'top0 + 1 == top1', a: true, pr: 1, kps: ['kp_bad_today'] },
    ]);
    const now = Date.now();
    g.setSt(g.ITEMS.get('kp_ok_today'), { s: 4, d: 5, reps: 1, lapses: 0, last: now - 1000, due: now + 7 * g.DAY, ivl: 7, lr: 3 });
    g.attAdd({ id: 'q_ok', c: c.id, s: sid, t: now - 500, m: 'review', g: 3, ok: true, first: true });

    g.setSt(g.ITEMS.get('kp_bad_today'), { s: 1, d: 7, reps: 1, lapses: 1, last: now - 1000, due: now + g.DAY, ivl: 1, lr: 1 });
    g.attAdd({ id: 'q_bad', c: c.id, s: sid, t: now - 500, m: 'review', g: 1, ok: false, cause: 'method', first: true });

    const pOk = g.kpReviewProfile(g.ITEMS.get('kp_ok_today'), now);
    const pBad = g.kpReviewProfile(g.ITEMS.get('kp_bad_today'), now);
    assert.equal(pOk.recommended, false, 'verified right today cools down below threshold');
    assert.equal(pBad.level, 'urgent', 'failed today stays urgent');
    assert.ok(pBad.score >= 68);
  });
});

describe('Date-Based Review & Free Review Modes', () => {
  it('retrieves items by specific date and date range and builds date-review queues', () => {
    const g = makeEnv();
    const c = g.createCourse({
      title: '线性代数',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 行列式' }, { title: '1.2 矩阵秩' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    const s2 = c.chapters[0].sections[1].id;
    g.saveItems(s1, [
      { id: 'kp_d1', t: 'kp', title: '逆序数', q: '要点' },
      { id: 'q_d1', t: 'choice', q: '求逆序数', o: ['1', '2'], a: 1, pr: 1, kps: ['kp_d1'] },
    ]);
    g.saveItems(s2, [
      { id: 'kp_d2', t: 'kp', title: '初等行变换', q: '要点' },
      { id: 'q_d2', t: 'tf', q: '初等变换不改变秩', a: true, pr: 1, kps: ['kp_d2'] },
    ]);
    const now = Date.now();
    const t3DaysAgo = now - 3 * g.DAY;
    const day3 = g.dayKey(t3DaysAgo);
    const today = g.dayKey(now);

    // Day -3: studied kp_d1 and failed q_d1
    g.attAdd({ id: 'kp_d1', c: c.id, s: s1, t: t3DaysAgo, m: 'learn', g: 3, ok: true, first: true });
    g.attAdd({ id: 'q_d1', c: c.id, s: s1, t: t3DaysAgo + 1000, m: 'practice', g: 1, ok: false, first: true });

    // Today: studied kp_d2 and passed q_d2
    g.attAdd({ id: 'kp_d2', c: c.id, s: s2, t: now - 2000, m: 'learn', g: 3, ok: true, first: true });
    g.attAdd({ id: 'q_d2', c: c.id, s: s2, t: now - 1000, m: 'practice', g: 3, ok: true, first: true });

    // Custom reversed range auto-normalizes
    const swapped = g.resolveDateRange('custom', today, day3, now);
    assert.equal(swapped.from, day3);
    assert.equal(swapped.to, today);

    // Single day query for 3 days ago
    const onlyDay3 = g.itemsForDateRange({ from: day3, to: day3, now });
    assert.deepEqual([...onlyDay3.kps.map(x => x.id)], ['kp_d1']);
    assert.deepEqual([...onlyDay3.questions.map(x => x.id)], ['q_d1']);
    assert.deepEqual([...onlyDay3.wrongQuestions.map(x => x.id)], ['q_d1']);
    assert.equal(onlyDay3.acc, 0);

    // 7d range includes both days
    const range7 = g.itemsForDateRange({ from: day3, to: today, now });
    assert.equal(range7.kps.length, 2);
    assert.equal(range7.questions.length, 2);
    assert.equal(range7.acc, 50);

    // studyDateRows lists both active dates newest-first
    const rows = g.studyDateRows({ course: c.id, now });
    assert.deepEqual([...rows.map(r => r.day)], [today, day3]);

    // Session buildQueue for date-review modes
    assert.deepEqual([...g.buildQueue({ kind: 'date-review', from: day3, to: today, qMode: 'wrong' }).map(x => x.id)], ['q_d1']);
    assert.equal(g.buildQueue({ kind: 'date-review', from: day3, to: day3, qMode: 'kp' }).length, 1);
  });

  it('supports unrestricted free review modes and course review fallback even when 0 items are recommended', () => {
    const g = makeEnv();
    const c = g.createCourse({
      title: '高等数学',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 极限定义' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_f1', t: 'kp', title: '数列极限', q: '要点1' },
      { id: 'kp_f2', t: 'kp', title: '函数极限', q: '要点2' },
      { id: 'q_f1', t: 'tf', q: '收敛必有界', a: true, pr: 1, kps: ['kp_f1'] },
      { id: 'q_f2', t: 'tf', q: '有界必收敛', a: false, pr: 1, kps: ['kp_f2'] },
    ]);

    // 0 items learned yet -> dueItems() is empty
    assert.equal(g.dueItems().length, 0);

    // Free review works in order, cards, random, and smart modes
    const cardsOnly = g.buildQueue({ kind: 'free-review', course: c.id, freeMode: 'cards' });
    assert.deepEqual([...cardsOnly.map(x => x.id)], ['kp_f1', 'kp_f2']);

    const orderQ = g.buildQueue({ kind: 'free-review', course: c.id, freeMode: 'order' });
    assert.equal(orderQ.length, 2);
    assert.ok(orderQ.every(x => g.isQ(x)));

    // Scoped course review falls back to free review instead of returning an empty queue
    const scopedRev = g.buildQueue({ kind: 'review', course: c.id });
    assert.equal(scopedRev.length, 2);
  });
});
