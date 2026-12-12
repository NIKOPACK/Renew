import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeAnalyticsEnv(extraStubs = {}) {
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
    '029-models.js',
    '030-markdown.js',
    '067-homecfg.js',
    '086-asks.js',
    '090-session.js',
    '097-item-edit.js',
    '100-new-course.js',
    '152-agent-core.js',
  ], {
    document: { querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} },
    localStorage: {
      getItem: k => ls.get(k) ?? null,
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: k => ls.delete(k),
      clear: () => ls.clear(),
    },
    Platform: {
      id: 'test',
      native: false,
      aiConfigurable: true,
      loadDocs: async () => ({}),
      writeDoc: (k, v) => docs.set(k, structuredClone(v)),
      dropDoc: k => docs.delete(k),
      saveKeys: () => {},
      cloudDb: async () => null,
      haptic: () => {},
    },
    MATS: new Map(),
    matPages: async () => [],
    newId: p => `${p}${seq++}`,
    attPayload: () => ({ images: [], text: '' }),
    Chat: { save() {} },
    AI: { A: null, pick: () => ({ fn: null }) },
    Motion: { confetti() {}, pop() {}, anim() {}, tick() {}, ok: () => false },
    logEvent: () => {},
    toast: () => {},
    rerender: () => {},
    updateSessionBar: () => {},
    syncEndCard: () => {},
    advance: () => {},
    moreFeed: () => {},
    postHTML: () => '',
    checkConquer: () => false,
    ...extraStubs,
  });
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS };
  return g;
}

describe('Learning Analytics Algorithmic Accuracy Across Real-World Scenarios', () => {
  it('attributes inferred questions (single-KP section & inline quizzes) into evidence().kp and kpProgress()', () => {
    const g = makeAnalyticsEnv();
    const c = g.createCourse({
      title: '计算机组成原理',
      chapters: [{ title: '第 1 章 存储系统', sections: [{ title: '1.1 高速缓冲存储器' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    // Note: q1 and q2 have NO explicit kps field; single-KP section inference links them to kp_cache
    g.saveItems(sid, [
      { id: 'kp_cache', t: 'kp', title: 'Cache 局部性原理', q: '时间局部性与空间局部性' },
      { id: 'q_inf1', t: 'choice', q: '循环访问同一变量体现了什么局部性？', o: ['时间', '空间'], a: 0, pr: 1 },
      { id: 'q_inf2', t: 'cloze', q: '顺序遍历数组体现了{{空间}}局部性。', pr: 1 },
    ]);
    const now = Date.now();
    g.attAdd({ id: 'q_inf1', c: c.id, s: sid, t: now - 2000, m: 'practice', g: 3, ok: true, ms: 8000, first: true });
    g.attAdd({ id: 'q_inf2', c: c.id, s: sid, t: now - 1000, m: 'practice', g: 3, ok: true, ms: 9000, first: true });

    assert.equal(g.evidence().kp.has('kp_cache'), true, 'inferred questions must populate KP evidence');
    const prog = g.kpProgress(g.ITEMS.get('kp_cache'));
    assert.ok(prog.pct >= 45, `expected inferred quiz success to lift kpProgress above 45%, got ${prog.pct}%`);
  });

  it('calibrates item discrimination (cloze > tf), blind rapid taps, slip vs concept error, and caps same-day retry spam', () => {
    const g = makeAnalyticsEnv();
    const c = g.createCourse({
      title: '概率论',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 条件概率' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_tf', t: 'kp', title: '独立事件判定', q: 'P(AB)=P(A)P(B)' },
      { id: 'q_tf', t: 'tf', q: '互斥事件一定相互独立吗？请仔细判断该命题真假。', a: false, pr: 1, kps: ['kp_tf'] },
      { id: 'kp_cz', t: 'kp', title: '贝叶斯后验公式', q: '先验乘似然' },
      { id: 'q_cz', t: 'cloze', q: '后验概率正比于先验乘以{{似然}}函数。', pr: 1, kps: ['kp_cz'] },
      { id: 'kp_slip', t: 'kp', title: '全概率公式', q: '完备事件组' },
      { id: 'q_slip', t: 'choice', q: '全概率分解要求划分满足什么条件？', o: ['不重不漏', '等可能'], a: 0, pr: 1, kps: ['kp_slip'] },
      { id: 'kp_con', t: 'kp', title: '极大似然估计', q: '对数似然求导' },
      { id: 'q_con', t: 'choice', q: '极大似然估计求解参数的核心步骤是？', o: ['对数似然求极值', '直接求均值'], a: 0, pr: 1, kps: ['kp_con'] },
    ]);
    const now = Date.now();

    // 1) T/F blind 500ms tap vs thoughtful Cloze solve
    g.attAdd({ id: 'q_tf', c: c.id, s: sid, t: now - 1000, m: 'practice', g: 3, ok: true, ms: 500, first: true });
    g.attAdd({ id: 'q_cz', c: c.id, s: sid, t: now - 1000, m: 'practice', g: 3, ok: true, ms: 9000, first: true });
    assert.ok(g.kpProgress(g.ITEMS.get('kp_cz')).pct > g.kpProgress(g.ITEMS.get('kp_tf')).pct, 'thoughtful cloze > rapid T/F tap');

    // 2) Careless slip after prior correct answer penalizes less than deep concept error
    g.attAdd({ id: 'q_slip', c: c.id, s: sid, t: now - 2 * g.DAY, m: 'practice', g: 3, ok: true, ms: 8000, first: true });
    g.attAdd({ id: 'q_slip', c: c.id, s: sid, t: now - 1000, m: 'review', g: 1, ok: false, cause: 'slip', first: true });

    g.attAdd({ id: 'q_con', c: c.id, s: sid, t: now - 2 * g.DAY, m: 'practice', g: 3, ok: true, ms: 8000, first: true });
    g.attAdd({ id: 'q_con', c: c.id, s: sid, t: now - 1000, m: 'review', g: 1, ok: false, cause: 'concept', first: true });

    assert.ok(g.kpProgress(g.ITEMS.get('kp_slip')).pct > g.kpProgress(g.ITEMS.get('kp_con')).pct, 'careless slip retains higher mastery than concept misconception');

    // 3) Same-day retry: 1st retry lifts modestly, 10 spam retries in one sitting saturate and cannot fake 80%+ mastery
    const afterFailPct = g.kpProgress(g.ITEMS.get('kp_con')).pct;
    g.attAdd({ id: 'q_con', c: c.id, s: sid, t: now - 500, m: 'practice', g: 3, ok: true, ms: 6000, first: false });
    const after1Retry = g.kpProgress(g.ITEMS.get('kp_con')).pct;
    assert.ok(after1Retry >= afterFailPct, 'first same-day remediation provides partial recovery');

    for (let i = 0; i < 10; i++) {
      g.attAdd({ id: 'q_con', c: c.id, s: sid, t: now - 400 + i * 10, m: 'practice', g: 3, ok: true, ms: 4000, first: false });
    }
    const afterSpam = g.kpProgress(g.ITEMS.get('kp_con')).pct;
    assert.ok(afterSpam < 65, `same-day spam on 1 question must not inflate to high mastery, got ${afterSpam}%`);
  });

  it('prevents 1 AI chat assessment from overriding 5 failed quizzes and keeps unstudied definition asks at 0%', () => {
    const g = makeAnalyticsEnv();
    const c = g.createCourse({
      title: '操作系统',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 虚拟内存' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_vm', t: 'kp', title: '缺页中断与页面置换', q: 'LRU / Clock' },
      { id: 'q_vm1', t: 'choice', q: 'Belady 异常出现在哪种算法？', o: ['FIFO', 'LRU'], a: 0, pr: 1, kps: ['kp_vm'] },
      { id: 'kp_fresh', t: 'kp', title: '工作集模型', q: '窗口大小' },
    ]);
    const now = Date.now();

    // Asking a pure question on an unstudied KP keeps mastery at 0% (no fake 38%)
    g.askAdd({ id: 'a_fresh', t: now - 1000, src: 'chat', q: '什么是工作集模型？', c: c.id, s: sid, kps: ['kp_fresh'], kind: 'concept', topic: '工作集' });
    assert.equal(g.kpProgress(g.ITEMS.get('kp_fresh')).pct, 0, 'merely asking what a concept is must keep unstudied KP at 0%');

    // 5 consecutive quiz failures across days -> 1 AI high diagnosis cannot teleport to >= 80%
    for (let d = 5; d >= 1; d--) {
      g.attAdd({ id: 'q_vm1', c: c.id, s: sid, t: now - d * g.DAY, m: 'review', g: 1, ok: false, cause: 'concept', first: true });
    }
    g.setSt(g.ITEMS.get('kp_vm'), { s: 1, d: 8, reps: 3, lapses: 5, last: now - g.DAY, due: now, ivl: 1, lr: 1 });
    g.recordKpStatus('kp_vm', { src: 'ai', level: 'high', conf: 0.85, tag: 'AI 对话评估', note: '口头复述尚可', t: now });

    const blended = g.kpProgress(g.ITEMS.get('kp_vm'));
    assert.ok(blended.pct < 55, `1 AI chat turn must not override 5 quiz failures to high mastery, got ${blended.pct}%`);
  });

  it('unlocks remediated low AI diagnosis and resolves post-ask confusion in kpReviewProfile()', () => {
    const g = makeAnalyticsEnv();
    const c = g.createCourse({
      title: '数据结构',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 平衡二叉树' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_avl', t: 'kp', title: 'AVL 旋转调整', q: 'LL/RR/LR/RL' },
      { id: 'q_avl1', t: 'choice', q: 'LR 型失衡如何旋转？', o: ['先左旋后右旋', '单右旋'], a: 0, pr: 1, kps: ['kp_avl'] },
      { id: 'q_avl2', t: 'choice', q: '平衡因子绝对值上限为？', o: ['1', '2'], a: 0, pr: 1, kps: ['kp_avl'] },
    ]);
    const now = Date.now();
    const t3d = now - 3 * g.DAY;

    // 3 days ago: student asked AI & was diagnosed as weak (low)
    g.askAdd({ id: 'a_avl', t: t3d, src: 'chat', q: 'LR 旋转总是搞反方向', c: c.id, s: sid, kps: ['kp_avl'], kind: 'wrong', conf: 'LR 旋转方向混淆' });
    g.recordKpStatus('kp_avl', { src: 'ai', level: 'low', tag: 'AI 对话评估', note: 'LR 双旋方向混淆', t: t3d });

    const beforeFix = g.kpReviewProfile(g.ITEMS.get('kp_avl'), now);
    assert.equal(beforeFix.level, 'urgent');
    assert.ok(beforeFix.score >= 64);

    // Yesterday: student practiced 2 distinct linked questions and got both 100% right
    const t1d = now - g.DAY;
    g.setSt(g.ITEMS.get('kp_avl'), { s: 12, d: 5, reps: 2, lapses: 0, last: t1d, due: now + 11 * g.DAY, ivl: 12, lr: 4 });
    g.attAdd({ id: 'q_avl1', c: c.id, s: sid, t: t1d, m: 'practice', g: 4, ok: true, ms: 7000, first: true });
    g.attAdd({ id: 'q_avl2', c: c.id, s: sid, t: t1d + 5000, m: 'practice', g: 4, ok: true, ms: 6000, first: true });

    const afterFix = g.kpReviewProfile(g.ITEMS.get('kp_avl'), now);
    assert.equal(afterFix.askResolved, true, 'post-ask successful verification resolves ask confusion');
    assert.ok(!afterFix.reasons.some(r => r.includes('AI 提问')), 'resolved ask is no longer listed as active weakness');
    assert.ok(afterFix.score < 36, `remediated KP must unlock from 64 urgent floor, got ${afterFix.score}`);
    assert.equal(afterFix.recommended, false);
  });
});

describe('Transparent Agent Guardrails & Card Q&A Deduplication', () => {
  it('blocks unsupported self-claims and pure lookup prompts while allowing verified multi-turn quiz answers', () => {
    const g = makeAnalyticsEnv();
    assert.equal(g.isUnsupportedSelfClaim('这一章我已经全部掌握了，帮我标为熟练', false), true);
    assert.equal(g.isUnsupportedSelfClaim('这块我很熟，没问题了', false), true);
    assert.equal(g.isUnsupportedSelfClaim('我已经掌握了，因为死锁必须同时满足互斥、占有等待、不可抢占和循环等待四个必要条件', false), false);
    assert.equal(g.isUnsupportedSelfClaim('我拍了刚做的笔记，已经掌握了', true), false);

    // Deterministic validation blocks hallucinated high assessment on self-claim or pure definition ask
    assert.equal(
      g.validateBgAssessment(
        { assess: 'high', confidence: 0.9 },
        { question: '这一节我都学会了，帮我标成熟练', hasImg: false }
      ).level,
      null
    );
    assert.equal(
      g.validateBgAssessment(
        { assess: 'high', confidence: 0.9 },
        { question: '请问什么是艾宾浩斯遗忘曲线？', hasImg: false }
      ).level,
      null
    );

    // Multi-turn quiz reply: AI asked a question in prevContext, student answered concisely -> allowed!
    assert.equal(
      g.validateBgAssessment(
        { assess: 'high', evidence: 'solid_explanation', confidence: 0.88 },
        {
          question: '选 A，先左旋左子树再对根节点右旋。',
          hasImg: false,
          prevContext: '助手：考你一道核心题：LR 型失衡应该按什么顺序旋转？',
        }
      ).level,
      'high'
    );
  });

  it('enriches existing card Q&A record in-place without creating duplicate ask rows and respects skipAssessKps', async () => {
    const mockFn = {
      async json() {
        return {
          study: true,
          kind: 'wrong',
          topic: 'LR 双旋方向',
          confusion: '把先左旋后右旋记反了',
          evidence: 'misconception',
          confidence: 0.9,
          assess: 'low',
          statusNote: 'LR 失衡双旋顺序混淆',
          sec: s1,
          kps: ['kp_avl'],
          prob: null,
        };
      },
    };
    const g = makeAnalyticsEnv({
      AI: { A: mockFn, pick: () => ({ fn: mockFn }) },
    });
    const c = g.createCourse({
      title: '数据结构',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 AVL 树' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    g.saveItems(s1, [
      { id: 'kp_avl', t: 'kp', title: 'AVL 旋转调整', q: '旋转规则' },
      { id: 'q_inline', t: 'choice', q: 'LR 失衡如何调整？', o: ['左后右', '右后左'], a: 0, pr: 0 },
    ]);

    const qIt = g.ITEMS.get('q_inline');
    const cardRec = g.askFromCard(qIt, '我为什么选错了？我以为先右旋', '我错在哪', [], true);
    assert.equal(g.askAll().length, 1);
    assert.deepEqual([...cardRec.kps], ['kp_avl'], 'askFromCard attributes inferred KP automatically');

    g.BgAgent.reset();
    g.BgAgent.enqueue({
      type: 'record_qa',
      askId: cardRec.id,
      secId: s1,
      question: '我为什么选错了？我以为先右旋',
      answer: 'LR 型必须先对左孩子左旋，再对根右旋。',
      courseIds: [c.id],
      kpIds: cardRec.kps,
      t: cardRec.t,
    });
    await g.BgAgent.flush();

    assert.equal(g.askAll().length, 1, 'must enrich existing card ask record instead of duplicating');
    assert.equal(g.askAll()[0].conf, '把先左旋后右旋记反了');
    assert.equal(g.getKpMeta('kp_avl').level, 'low');

    // In kpRecords(), same-turn ask + AI diagnostic log are deduplicated to 1 clean timeline row
    const timeline = g.kpRecords(g.ITEMS.get('kp_avl'));
    assert.equal(timeline.askCount, 1);
    assert.equal(timeline.events.length, 1);
    assert.equal(timeline.events[0].label, 'AI 诊断');

    // When skipAssessKps includes kp_avl (already synced by main assistant tool), BgAgent does not overwrite it
    g.recordKpStatus('kp_avl', { src: 'ai', level: 'mid', note: '主助手已验证基本掌握', t: Date.now() + 60000 });
    g.BgAgent.enqueue({
      type: 'record_qa',
      question: '我刚刚重新推导了一遍 LR 先左旋左子树再右旋根节点，对吗？',
      answer: '推导正确！',
      courseIds: [c.id],
      skipAssessKps: ['kp_avl'],
      t: Date.now() + 61000,
    });
    await g.BgAgent.flush();
    assert.equal(g.getKpMeta('kp_avl').level, 'mid', 'skipAssessKps prevents BgAgent from overwriting tool-synced KP');
  });
});
