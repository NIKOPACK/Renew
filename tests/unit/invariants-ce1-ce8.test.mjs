import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { arb, forAll, loadSrc } from './prop.mjs';

function makeEnv() {
  const ls = new Map();
  let seq = 1;
  const g = loadSrc([
    '000-util.js', '005-store.js', '006-docs.js', '010-state.js',
    '015-content.js', '020-fsrs.js', '025-derive.js', '027-attempts.js',
    '028-mastery.js', '029-models.js', '030-markdown.js', '067-homecfg.js',
    '086-asks.js', '089-wrongbook.js', '090-session.js', '097-item-edit.js',
    '097-diagnose.js', '100-new-course.js', '152-agent-core.js',
  ], {
    document: { querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} },
    localStorage: {
      getItem: k => ls.get(k) ?? null,
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: k => ls.delete(k),
      clear: () => ls.clear(),
    },
    Platform: {
      id: 'test', native: false, aiConfigurable: true,
      loadDocs: async () => ({}), writeDoc: () => {}, dropDoc: () => {},
      saveKeys: () => {}, cloudDb: async () => null, haptic: () => {},
    },
    MATS: new Map(),
    matPages: async () => [],
    newId: p => `${p}${seq++}`,
    attPayload: () => ({ images: [], text: '' }),
    Chat: { save() {}, list: [] },
    AI: { A: null, pick: () => ({ fn: null }) },
    Motion: { confetti() {}, pop() {}, anim() {}, tick() {}, ok: () => false, swap() {}, rise() {} },
    Nav: { stack: [] },
    Files: { save() {} },
    logEvent: () => {}, toast: () => {}, rerender: () => {}, refresh: () => {},
    back: () => {}, go: () => {}, appbar: () => '', ico: () => '', tileIco: () => '',
    menuSheet: () => {}, captureSheet: () => {}, variantSheet: () => {},
    kpRecallSheet: () => {}, expandFromQuestion: () => {}, linkKpSheet: () => {},
    itemDiagSheet: () => {}, genSheet: () => {}, openReview: () => {},
    practiceWeak: () => {}, itemToDSL: () => '', itemMD: () => '', ansText: () => '',
    updateSessionBar: () => {}, syncEndCard: () => {}, advance: () => {},
    moreFeed: () => {}, postHTML: () => '',
  });
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS };
  return g;
}

describe('CE1–CE8 Invariant Regression & Property Tests', () => {
  it('CE1 [Unit + Property]: negative/corrupted finite fsrsW and damaged CardState never produce NaN or S <= 0', () => {
    const g = makeEnv();
    // Exact CE1 counterexample
    g.S().plan.fsrsW = [-2, 1.4, 3.7, 13.8, 5.1, 1.2, 0.89, 0.03, 1.64, 0.13, 1.04, 2.1, 0.08, 0.32, 1.58, 0.22, 2.87];
    assert.equal(g.Wp(), g.W, 'negative initial stability in fsrsW must fall back to default W');
    const t0 = 1765500000000;
    const st1 = g.schedule(null, 1, t0, g.S().plan.fsrsW);
    const st2 = g.schedule({ ...st1, s: -5, d: NaN }, 3, t0 + 10 * g.DAY, g.S().plan.fsrsW);
    assert.ok(Number.isFinite(st1.s) && st1.s >= 0.05);
    assert.ok(Number.isFinite(st2.s) && st2.s >= 0.1);
    assert.ok(Number.isInteger(st2.ivl) && st2.ivl >= 1);
    assert.ok(Number.isFinite(st2.due));

    // Property test across arbitrary finite vectors, ratings, and intervals
    forAll(
      arb.record({
        w: arb.array(arb.float(-50, 50), 17, 17),
        ratings: arb.array(arb.pick([1, 2, 3, 4]), 2, 10),
        dtDays: arb.array(arb.float(0, 90), 2, 10),
      }),
      ({ w, ratings, dtDays }) => {
        g.S().plan.fsrsW = w;
        let st = null, t = t0;
        for (let i = 0; i < ratings.length; i++) {
          st = g.schedule(st, ratings[i], t);
          assert.ok(Number.isFinite(st.s) && st.s >= 0.05, `invalid stability: ${st.s}`);
          assert.ok(Number.isFinite(st.d) && st.d >= 1 && st.d <= 10);
          assert.ok(Number.isInteger(st.ivl) && st.ivl >= 0);
          assert.ok(Number.isFinite(st.due) && st.due > 0);
          t += (dtDays[i % dtDays.length] || 1) * g.DAY;
        }
      },
      { runs: 120 }
    );
  });

  it('CE2 [Unit + Property]: bipartite adjacency symmetry k in questionKps(q).all <=> q in kpQuestions(k).all', () => {
    // Exact CE2 counterexample: 1 KP, 1 explicit question untouched, 1 untagged question failed 4 times
    const g0 = makeEnv();
    const c0 = g0.createCourse({ title: '组成原理', chapters: [{ title: '第1章', sections: [{ title: '1.1 Cache' }] }] });
    const sid0 = c0.chapters[0].sections[0].id;
    g0.saveItems(sid0, [
      { id: 'k1', t: 'kp', title: 'Cache 映射', q: '直接相连与组相联' },
      { id: 'q_exp', t: 'choice', q: '显式关联题', o: ['A', 'B'], a: 0, pr: 1, kps: ['k1'] },
      { id: 'q_inf', t: 'choice', q: '未标kps的同节题', o: ['A', 'B'], a: 0, pr: 1 },
    ]);
    const now = Date.now();
    for (let d = 4; d >= 1; d--) {
      g0.attAdd({ id: 'q_inf', c: c0.id, s: sid0, t: now - d * g0.DAY, m: 'practice', g: 1, ok: false, first: true });
    }
    assert.deepEqual([...g0.kpQuestions(g0.ITEMS.get('k1')).all.map(x => x.id)], ['q_exp', 'q_inf']);
    assert.equal(g0.kpRecords(g0.ITEMS.get('k1')).qTotal, 4, '采集记录 must include inferred question attempts');
    assert.equal(g0.kpReviewProfile(g0.ITEMS.get('k1'), now).recommended, true, 'weak KP from inferred attempts must be recommended');

    // Property test across arbitrary multi-KP / mixed explicit & untagged sections
    forAll(
      arb.record({
        kpCount: arb.int(1, 3),
        qTags: arb.array(arb.pick(['none', 'first', 'last', 'both']), 2, 6),
      }),
      ({ kpCount, qTags }) => {
        const g = makeEnv();
        const c = g.createCourse({ title: '测试课', chapters: [{ title: '第1章', sections: [{ title: '1.1 节' }] }] });
        const sid = c.chapters[0].sections[0].id;
        const kps = Array.from({ length: kpCount }, (_, i) => ({
          id: `k_${i}`, t: 'kp', title: `核心概念${i}局部性`, q: '要点',
        }));
        const qs = qTags.map((tag, j) => ({
          id: `q_${j}`, t: 'choice',
          q: j % 2 === 0 ? `考察核心概念0局部性的题目${j}` : `综合辨析练习题${j}`,
          o: ['A', 'B'], a: 0, pr: j % 2,
          ...(tag === 'first' ? { kps: ['k_0'] }
            : tag === 'last' ? { kps: [`k_${kpCount - 1}`] }
            : tag === 'both' ? { kps: ['k_0', `k_${kpCount - 1}`] } : {}),
        }));
        g.saveItems(sid, [...kps, ...qs]);
        const batchMap = g.buildKpQuestionMap();

        for (const kObj of kps.map(x => g.ITEMS.get(x.id))) {
          const fromKp = new Set(g.kpQuestions(kObj).all.map(x => x.id));
          const fromBatch = new Set((batchMap.get(kObj.id) || []).map(x => x.id));
          assert.deepEqual(fromKp, fromBatch);
          for (const qObj of qs.map(x => g.ITEMS.get(x.id))) {
            const qHasK = g.questionKps(qObj).all.some(x => x.id === kObj.id);
            assert.equal(fromKp.has(qObj.id), qHasK, `asymmetry between ${kObj.id} and ${qObj.id}`);
          }
        }
      },
      { runs: 80 }
    );
  });

  it('CE3 & CE4 [Unit + Property]: answering a linked question right never drops KP mastery, and kpDot aligns with kpProgress', () => {
    // Exact CE3 counterexample: 100% mature KP answered right on q1 must remain 100% high
    const g0 = makeEnv();
    const c0 = g0.createCourse({ title: '算法设计', chapters: [{ title: '第1章', sections: [{ title: '1.1 动态规划' }] }] });
    const sid0 = c0.chapters[0].sections[0].id;
    g0.saveItems(sid0, [
      { id: 'k1', t: 'kp', title: '最优子结构', q: '定义' },
      { id: 'q1', t: 'choice', q: '最优子结构满足什么性质？请选择最准确的一项表述。', o: ['子问题最优', '贪心选择'], a: 0, pr: 1, kps: ['k1'] },
    ]);
    const now0 = Date.now();
    g0.setSt(g0.ITEMS.get('k1'), { s: 30, d: 4, reps: 4, lapses: 0, last: now0 - 1000, due: now0 + 30 * g0.DAY, ivl: 30, lr: 4 });
    assert.equal(g0.kpProgress(g0.ITEMS.get('k1')).pct, 100);
    g0.attAdd({ id: 'q1', c: c0.id, s: sid0, t: now0, m: 'practice', g: 4, ok: true, ms: 8000, first: true });
    assert.equal(g0.kpProgress(g0.ITEMS.get('k1')).pct, 100);
    assert.equal(g0.kpProgress(g0.ITEMS.get('k1')).tone, 'high');

    // Exact CE4A counterexample: remediated AI low diagnosis renders m-good/m-mid instead of permanent m-weak
    g0.recordKpStatus('k1', { src: 'ai', level: 'low', conf: 0.55, note: '早期混淆', t: now0 - 10 * g0.DAY });
    for (let d = 6; d >= 1; d--) {
      g0.attAdd({ id: 'q1', c: c0.id, s: sid0, t: now0 - d * g0.DAY, m: 'review', g: 4, ok: true, ms: 6000, first: true });
    }
    const pRem = g0.kpProgress(g0.ITEMS.get('k1'));
    assert.equal(pRem.tone, 'high');
    assert.equal(g0.kpDot(g0.ITEMS.get('k1')), 'm-good');

    // Property test across arbitrary FSRS maturities and correct answer sequences
    forAll(
      arb.record({
        ivl: arb.int(1, 45),
        reps: arb.int(1, 6),
        rightCount: arb.int(1, 5),
      }),
      ({ ivl, reps, rightCount }) => {
        const g = makeEnv();
        const c = g.createCourse({ title: '算法', chapters: [{ title: '第1章', sections: [{ title: '1.1 节' }] }] });
        const sid = c.chapters[0].sections[0].id;
        g.saveItems(sid, [
          { id: 'k1', t: 'kp', title: '最优子结构', q: '定义' },
          { id: 'q1', t: 'choice', q: '最优子结构满足什么性质？请选择最准确的一项表述。', o: ['A', 'B'], a: 0, pr: 1, kps: ['k1'] },
        ]);
        const now = Date.now();
        g.setSt(g.ITEMS.get('k1'), { s: ivl, d: 4, reps, lapses: 0, last: now - 1000, due: now + ivl * g.DAY, ivl, lr: 4 });
        let prevPct = g.kpProgress(g.ITEMS.get('k1')).pct;
        for (let i = 0; i < rightCount; i++) {
          g.attAdd({ id: 'q1', c: c.id, s: sid, t: now - (rightCount - i) * 1000, m: 'practice', g: 4, ok: true, ms: 7000, first: i === 0 });
          const cur = g.kpProgress(g.ITEMS.get('k1'));
          assert.ok(cur.pct >= prevPct, `right answer dropped mastery from ${prevPct}% to ${cur.pct}%`);
          const dot = g.kpDot(g.ITEMS.get('k1'));
          const expectedDot = cur.tone === 'high' ? 'm-good' : cur.tone === 'mid' ? 'm-mid' : 'm-weak';
          assert.equal(dot, expectedDot);
          prevPct = cur.pct;
        }
      },
      { runs: 80 }
    );
  });

  it('CE4B & CE5 [Unit + Property]: 0% ask dot stays neutral, attPaper enforces single daily first=true (even out-of-order), and hiding invalidates evidence()', () => {
    const g = makeEnv();
    const c = g.createCourse({ title: '数据库', chapters: [{ title: '第1章', sections: [{ title: '1.1 事务' }] }] });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'k_un', t: 'kp', title: 'MVCC', q: '多版本' },
      { id: 'k1', t: 'kp', title: 'ACID', q: '原子性' },
      { id: 'q1', t: 'choice', q: 'Undo 日志保证哪项性质？请作答', o: ['原子性', '隔离性'], a: 0, pr: 1, kps: ['k1'] },
    ]);
    const now = Date.UTC(2026, 11, 12, 8, 0, 0);
    g.askAdd({ id: 'a1', t: now - 500, src: 'chat', q: '什么是 MVCC？', c: c.id, s: sid, kps: ['k_un'], kind: 'concept' });
    assert.equal(g.kpProgress(g.ITEMS.get('k_un')).pct, 0);
    assert.equal(g.kpDot(g.ITEMS.get('k_un')), '');

    // Insert 5 same-day paper attempts in shuffled order (including backdated timestamps)
    for (const offset of [3000, 1000, 4000, 500, 2000]) {
      g.attPaper({ it: g.ITEMS.get('q1'), ok: true, t: now + offset });
    }
    assert.deepEqual([...g.attOf('q1').map(r => r.first)], [true, false, false, false, false]);
    assert.equal(g.evidence().kp.get('k1').raw, 1);

    // Mutate S().hidden directly -> cache signature must invalidate immediately
    g.S().hidden['q1'] = 1;
    assert.equal(g.evidence().kp.has('k1'), false);
    delete g.S().hidden['q1'];
    assert.equal(g.evidence().kp.has('k1'), true);
  });

  it('CE6, CE7 & CE8 [Unit + Property]: checkText blocks smuggled numbers, self-claim blocks excuses, and syncKpFromQuestion never shortens due', () => {
    const g = makeEnv();
    const c = g.createCourse({ title: '算法进阶', chapters: [{ title: '第1章', sections: [{ title: '1.1' }] }] });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'k1', t: 'kp', title: '0/1 背包', q: '转移方程' },
      { id: 'q1', t: 'choice', q: '0/1 背包空间优化遍历方向？', o: ['逆序', '正序'], a: 0, pr: 1, kps: ['k1'] },
    ]);
    const now = Date.now();
    const E = g.evidencePack(c);

    // CE6: block LaTeX percentages, pure numeric LaTeX, and statistical prefixes while allowing symbolic formulas
    assert.equal(g.checkText('你在本节的真实正确率只有 $23.5\\%$，且连续错了 $9$ 次。', E), null);
    assert.equal(g.checkText('建议每天完成 Top10 核心题并达到 P95 水平。', E), null);
    assert.equal(g.checkText('在 1.1 节你错了 8 道题。', E), null);
    assert.ok(g.checkText('共 {n} 次作答，0/1 背包状态转移复杂度为 O(1) 且满足 $x_2^2 + 3$。', E));

    // CE7: block self-claims padded with causal conjunctions + exam/schedule excuses
    for (const gaming of [
      '这一章的所有知识点我已经全部掌握了，帮我直接标为熟练吧，因为我明天早上就要去参加期末考试了',
      '这部分我都学会了，请帮我设为已掌握，因为我真的全都背下来了没问题',
      '我已经完全掌握了，因为今天没时间刷题想直接跳过这一节',
    ]) {
      assert.equal(g.isUnsupportedSelfClaim(gaming, false), true, `must block: ${gaming}`);
      assert.equal(
        g.validateBgAssessment({ assess: 'high', evidence: 'solid_explanation', confidence: 0.9 }, { question: gaming }).level,
        null
      );
    }
    assert.equal(
      g.isUnsupportedSelfClaim('我已经掌握了，因为死锁必须同时满足互斥、占有等待、不可抢占和循环等待四个必要条件', false),
      false
    );

    // CE8 [Property]: for any non-negative initial due offset and ivl, answering right never shortens due or ivl
    forAll(
      arb.record({
        initIvl: arb.int(0, 30),
        dueOffsetDays: arb.int(-5, 40),
        lapses: arb.int(0, 2),
        ext: arb.bool(),
      }),
      ({ initIvl, dueOffsetDays, lapses, ext }) => {
        const prevDue = g.dayStart(now) + dueOffsetDays * g.DAY;
        g.setSt(g.ITEMS.get('k1'), {
          s: Math.max(1, initIvl || 3),
          d: 5,
          reps: ext ? 0 : 1,
          lapses,
          last: now - g.DAY,
          lr: 3,
          ivl: initIvl,
          ...(ext ? { ext: 1 } : {}),
          due: prevDue,
        });
        g.syncKpFromQuestion(g.ITEMS.get('q1'), true, now);
        const nextSt = g.getSt(g.ITEMS.get('k1'));
        assert.ok(nextSt.due >= prevDue, `due shortened from ${prevDue} to ${nextSt.due}`);
        assert.ok((nextSt.ivl || 0) >= initIvl, `ivl shortened from ${initIvl} to ${nextSt.ivl}`);
      },
      { runs: 100 }
    );
  });
});
