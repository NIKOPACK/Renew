import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arb, forAll, forAllAsync, loadSrc } from './prop.mjs';

process.env.TZ = 'Asia/Shanghai';

function makeLearningHarness(extraStubs = {}) {
  const deletedFiles = [];
  const fakeFeedEl = {
    children: [],
    append(el) { this.children.push(el); },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const g = loadSrc(
    [
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '020-fsrs.js', '025-derive.js', '027-attempts.js', '028-mastery.js',
      '029-models.js', '086-asks.js', '089-wrongbook.js', '090-session.js',
      '100-new-course.js',
    ],
    {
      document: {
        addEventListener() {},
        activeElement: null,
        querySelector: sel => (sel === '#feed' ? fakeFeedEl : null),
        querySelectorAll: () => [],
        createElement: () => ({ innerHTML: '', content: { firstElementChild: { className: '', textContent: '', dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, remove() {}, style: {}, querySelector: () => null, querySelectorAll: () => [], matches: () => false } } }),
        body: { append() {} },
      },
      IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
      requestAnimationFrame: fn => fn(),
      newId: (p = '') => p + Math.random().toString(36).slice(2, 8),
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      Platform: { writeDoc() {}, dropDoc() {}, saveKeys() {} },
      $: sel => (sel === '#feed' ? fakeFeedEl : null),
      $$: () => [],
      h: html => ({ html, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, remove() {}, style: {}, querySelector: () => null }),
      plain: s => String(s || '').trim(),
      esc: s => String(s ?? ''),
      ico: () => '',
      tileIco: () => '',
      toast() {},
      render() {},
      refresh() {},
      go() {},
      back() {},
      sheet: () => ({ body: {}, close() {} }),
      confirmBox: async () => true,
      Motion: { reveal: el => el, anim() {}, haptic() {}, pop() {}, shake() {}, seal() {}, rise() {}, clarify() {}, confetti() {} },
      AI: { ok: false, A: false, pick: () => ({ fn: null, lim: null }), err: e => String(e?.code || e) },
      Files: { del: ref => deletedFiles.push(ref) },
      Notes: { of: () => [], del() {} },
      homeCfg: () => ({ range: {} }),
      Daily: { pr: null },
      dailyRated() {},
      advance() {},
      postHTML: () => '',
      endCard: () => ({ className: 'endc', remove() {}, matches: () => false }),
      hydrateCourseImgs() {},
      Detail: { warm() {} },
      Chat: { list: [], cur: null, save() {} },
      drawMsgs() {},
      attPayload: () => ({ text: '', images: [] }),
      ...extraStubs,
    },
  );
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS };
  return { g, deletedFiles, fakeFeedEl };
}

test('属性[020-fsrs/fe5a427]：FSRS 调度在任意合法状态/评分/保留率下区间、单调与到期边界成立，非法 fsrsW 回退默认', () => {
  const { g } = makeLearningHarness();
  const T0 = Date.UTC(2026, 0, 1, 2);
  const gen = r => ({
    retention: r.float(0.7, 0.97),
    ratings: arb.array(arb.pick([1, 2, 3, 4]), 1, 10)(r),
    badW: r.pick([[], [1, 2, 3], Array(19).fill(-1), Array(19).fill(NaN), 'bad', null]),
  });

  forAll(gen, ({ retention, ratings, badW }) => {
    g.plan().retention = retention;
    g.plan().fsrsW = badW;
    assert.equal(g.Wp(), g.W, 'invalid fsrsW must fall back to default W');

    let st = null;
    let t = T0;
    for (const r of ratings) {
      const next = g.schedule(st, r, t, g.W);
      assert.ok(Number.isFinite(next.s) && next.s > 0);
      assert.ok(next.d >= 1 && next.d <= 10);
      assert.ok(Number.isInteger(next.ivl) && next.ivl >= 0);
      assert.equal(next.lr, r);
      if (r === 1) {
        assert.equal(next.ivl, 0);
        assert.equal(next.due, t + 600e3);
        if (st) assert.equal(next.lapses, (st.lapses || 0) + 1);
      } else {
        assert.ok(next.ivl >= 1);
        assert.equal(next.due, g.dayStart(t) + next.ivl * g.DAY);
      }
      st = next;
      t = next.due + g.DAY;
    }
  }, { runs: 100 });
});

test('属性[0db559c/64a2907]：错题本只收题目、手动移出不算攻克、变式题不影响小节进度、checkConquer 以 lastFail 为起点', () => {
  const gen = r => ({
    hideCourse: r.bool(0.3),
    kpLapsed: r.bool(0.6),
    qManualRemoved: r.bool(0.4),
    forgotAfterCorrect: r.bool(),
    extraOkDaysAfterFail: r.int(0, 3),
    variantCount: r.int(0, 4),
  });

  forAll(gen, ({ hideCourse, kpLapsed, qManualRemoved, forgotAfterCorrect, extraOkDaysAfterFail, variantCount }) => {
    const { g } = makeLearningHarness();
    const course = {
      id: 'c1',
      title: '测试课',
      color: '#2f5bea',
      cat: '测试',
      chapters: [{
        id: 'c1c1',
        title: '第1章',
        sections: [{
          id: 'c1c1s1',
          title: '1.1',
          items: [
            { id: 'kp1', t: 'kp', title: '概念1', q: '- 要点' },
            { id: 'q1', t: 'choice', q: '题目1', o: ['A', 'B'], a: 0, pr: 1 },
            { id: 'q2', t: 'tf', q: '题目2', a: true, pr: 1 },
          ],
        }],
      }],
    };
    g.addCourse(course, false);
    const sec = g.SECS.get('c1c1s1');

    // 先记录变式题未加入前的小节状态与进度
    const stBefore = g.secStatus(sec);
    const progBefore = g.secProg(sec);

    for (let i = 0; i < variantCount; i++) {
      g.addItem({ id: `v_${i}`, t: 'choice', q: '变式' + i, o: ['A', 'B'], a: 0, pr: 1, src: 'variant', of: 'q1' }, sec, false);
    }
    assert.equal(g.secStatus(sec), stBefore);
    assert.deepEqual(g.secProg(sec), progBefore);

    if (hideCourse) g.S().hiddenCourses.c1 = 1;
    const kp1 = g.ITEMS.get('kp1');
    const q1 = g.ITEMS.get('q1');
    const q2 = g.ITEMS.get('q2');

    if (kpLapsed) g.setSt(kp1, { s: 1, d: 5, reps: 1, lapses: 1, last: 1000, due: 2000, lr: 1, ivl: 0 });
    g.setSt(q2, { s: 1, d: 5, reps: 2, lapses: 1, last: 1000, due: 2000, lr: 1, ivl: 0, ...(qManualRemoved ? { cl: 1 } : {}) });

    // 错题本与已攻克均不得包含知识点卡，也不得包含隐藏课程，手动移出（无 won）两处都不出现
    const wrongs = g.wrongItems();
    const conqs = g.conqueredItems();
    assert.ok(wrongs.every(it => g.isQ(it) && !g.S().hiddenCourses[it.course]));
    assert.ok(conqs.every(it => g.isQ(it) && !g.S().hiddenCourses[it.course] && g.getSt(it).won));
    assert.equal(wrongs.includes(kp1), false);
    assert.equal(conqs.includes(kp1), false);
    if (qManualRemoved) {
      assert.equal(wrongs.includes(q2), false);
      assert.equal(conqs.includes(q2), false);
    } else if (!hideCourse) {
      assert.equal(wrongs.includes(q2), true);
    }

    // 攻克判定：如果先答对了2天，中间评了「忘了」(g=1, ok=true)，攻克必须以这次 g=1 为起点重算
    const baseT = Date.UTC(2026, 4, 1, 2);
    g.setSt(q1, { s: 1, d: 5, reps: 1, lapses: 1, last: baseT, due: baseT + g.DAY, lr: 1, ivl: 0 });
    g.attAdd({ id: 'q1', c: 'c1', s: 'c1c1s1', t: baseT, m: 'practice', g: 1, ok: false, first: true });
    // 两天答对
    g.attAdd({ id: 'q1', c: 'c1', s: 'c1c1s1', t: baseT + 1 * g.DAY, m: 'review', g: 3, ok: true, first: true });
    if (forgotAfterCorrect) {
      // 这天虽然客观题答对（或自评）但选了 g=1「忘了」
      g.attAdd({ id: 'q1', c: 'c1', s: 'c1c1s1', t: baseT + 2 * g.DAY, m: 'review', g: 1, ok: true, first: true });
      for (let d = 1; d <= extraOkDaysAfterFail; d++) {
        g.attAdd({ id: 'q1', c: 'c1', s: 'c1c1s1', t: baseT + (2 + d) * g.DAY, m: 'review', g: 3, ok: true, first: true });
      }
      assert.equal(g.checkConquer(q1), extraOkDaysAfterFail >= 2);
    } else {
      g.attAdd({ id: 'q1', c: 'c1', s: 'c1c1s1', t: baseT + 2 * g.DAY, m: 'review', g: 3, ok: true, first: true });
      assert.equal(g.checkConquer(q1), true);
    }
  }, { runs: 80 });
});

test('属性[64a2907/0db559c/QA#4]：单次会话连续答错重排最多 2 次、今日统计单卡只计 1 次、未全部评分时 sessionCompleted 必为 false', () => {
  const gen = r => ({
    kind: r.pick(['section', 'review', 'star']),
    qCount: r.int(1, 4),
    failCounts: Array.from({ length: 4 }, () => r.int(1, 5)),
  });

  forAll(gen, ({ kind, qCount, failCounts }) => {
    const { g } = makeLearningHarness();
    g.moreFeed = () => {};
    g.toast = () => {};
    const items = Array.from({ length: qCount }, (_, i) => ({
      id: `q_${i}`, t: 'choice', q: `题${i}`, o: ['A', 'B'], a: 0, pr: 1, course: 'c1', sec: 'c1c1s1',
    }));
    g.addCourse({
      id: 'c1', title: '测试', color: '#2f5bea', cat: '测试',
      chapters: [{ id: 'c1c1', title: '章', sections: [{ id: 'c1c1s1', title: '节', items }] }],
    }, false);

    g.Feed.params = { kind, sid: 'c1c1s1', step: 'practice' };
    g.Feed.queue = [...items];
    g.Feed.posts = new Map();
    g.Feed.rendered = 0;
    g.Feed.results = new Map();

    // 每次加载并作答当前队列里的卡片
    for (let idx = 0; idx < g.Feed.queue.length; idx++) {
      assert.equal(g.sessionCompleted(), false, 'session cannot be completed while unrated cards remain');
      const it = g.Feed.queue[idx];
      const pk = 'p' + idx;
      let p = g.Feed.posts.get(pk);
      if (!p) {
        p = { pk, it, review: false, phase: 'back', picks: new Set([1]), pick: null, rev: new Set(), step: 0, g: null, snap: undefined, requeued: false, auto: null, open: false, sol: false, made: Date.now(), t0: 0, att: null };
        g.Feed.posts.set(pk, p);
        g.Feed.rendered = Math.max(g.Feed.rendered, idx + 1);
      }
      p.phase = 'back';
      p.picks = new Set([1]);

      const cardIdx = Number(it.id.split('_')[1]);
      const seenSoFar = g.Feed.queue.slice(0, idx + 1).filter(x => x.id === it.id).length;
      const shouldFail = seenSoFar <= failCounts[cardIdx];
      p.auto = !shouldFail;
      g.rate(p, shouldFail ? 1 : 3, false);
    }

    assert.equal(g.sessionCompleted(), true, 'once all queued & requeued items are rated, session is completed');
    for (let i = 0; i < qCount; i++) {
      const id = `q_${i}`;
      const appearances = g.Feed.queue.filter(x => x.id === id).length;
      if (kind === 'star') assert.equal(appearances, 1, 'star review never requeues');
      else assert.ok(appearances <= 3, `card ${id} appeared ${appearances} times (> 3)`);
      // 若第一次答错，哪怕后面答对，Feed.results 也应标记为未通过（需加强）
      assert.equal(g.Feed.results.get(id).ok, false);
    }
    // 今日统计每张卡当天只计一次
    const t = g.todayStats();
    assert.equal(t.n + t.r, qCount);
    assert.equal(t.ok + t.bad, qCount);
  }, { runs: 80 });
});

test('属性[0db559c/2f9248e]：evidence() 缓存随 ITEMS 变更失效、askFromCard 10分钟内去重、askStats 忽略隐藏课/跳过节、deleteCourse 清空 att/ask 与 assets、pfaRows 线性有界', async () => {
  const gen = r => ({
    hideCourse: r.bool(),
    skipSec: r.bool(),
    asksCount: r.int(2, 5),
    kinds: Array.from({ length: 5 }, () => r.pick(['出道类似题', '记忆方法', '我错在哪', '讲透它'])),
  });

  await forAllAsync(gen, async ({ hideCourse, skipSec, asksCount, kinds }) => {
    const { g, deletedFiles } = makeLearningHarness();
    const course = {
      id: 'c1', title: '测试', color: '#2f5bea', cat: '测试',
      assets: { cov: { l: 'blob_cov' } },
      chapters: [{
        id: 'c1c1', title: '章',
        sections: [{
          id: 'c1c1s1', title: '节',
          items: [
            { id: 'k1', t: 'kp', title: '概念', q: '- 要点' },
            { id: 'q1', t: 'choice', q: '问', o: ['A', 'B'], a: 0, pr: 1, kps: ['k1'] },
          ],
        }],
      }],
    };
    g.Store.put('course/c1', course);
    g.addCourse(course, false);

    // 1) evidence() 随 ITEMS 删除/新增失效
    g.attAdd({ id: 'q1', c: 'c1', s: 'c1c1s1', t: Date.now(), m: 'practice', g: 1, ok: false, first: true });
    const e1 = g.evidence();
    g.ITEMS.delete('q1');
    const e2 = g.evidence();
    assert.notEqual(e1, e2, 'evidence cache must invalidate when ITEMS.size changes');
    g.ITEMS.set('q1', g.SECS.get('c1c1s1').items[1]);

    // 2) askFromCard 10 分钟内连续追问同一张卡只记 1 条，并保留较高权重类型
    const q1 = g.ITEMS.get('q1');
    for (let i = 0; i < asksCount; i++) {
      g.askFromCard(q1, `追问${i}`, kinds[i], [], kinds[i] === '我错在哪');
    }
    assert.equal(g.askAll().length, 1);

    // 3) askStats 忽略隐藏课程与 skip 小节
    if (hideCourse) g.S().hiddenCourses.c1 = 1;
    if (skipSec) g.S().sec.c1c1s1 = 'skip';
    const as = g.askStats('c1');
    if (hideCourse || skipSec) assert.equal(as.sec.size, 0);
    else assert.equal(as.sec.get('c1c1s1')?.n, 1);

    // 4) deleteCourse 清掉所有 att/*、ask/* 与课程 assets
    await g.deleteCourse(g.COURSES.get('c1'));
    assert.equal(g.Store.keys('att/').length, 0);
    assert.equal(g.Store.keys('ask/').length, 0);
    assert.equal(g.attAll().length, 0);
    assert.equal(g.askAll().length, 0);
    assert.deepEqual(deletedFiles, [{ l: 'blob_cov' }]);
  }, { runs: 40 });

  // 5) PFA 在大量作答（10000 条）下保持线性复杂度与 <= 6000 行截断
  const { g } = makeLearningHarness();
  g.addCourse({
    id: 'c1', title: '测试', color: '#2f5bea', cat: '测试',
    chapters: [{ id: 'c1c1', title: '章', sections: [{ id: 'c1c1s1', title: '节', items: [{ id: 'q1', t: 'choice', q: 'q', o: ['a', 'b'], a: 0, pr: 1 }] }] }],
  }, false);
  const t0 = Date.now() - 100 * g.DAY;
  for (let i = 0; i < 10000; i++) {
    g.attAdd({ id: 'q1', c: 'c1', s: 'c1c1s1', t: t0 + i * 1000, m: 'review', g: i % 2 ? 3 : 1, ok: !!(i % 2), first: true });
  }
  const start = performance.now();
  const rows = g.pfaRows('c1');
  const dt = performance.now() - start;
  assert.ok(rows.length === 6000);
  assert.ok(dt < 1000, `pfaRows(10000) took too long: ${dt}ms`);
});
