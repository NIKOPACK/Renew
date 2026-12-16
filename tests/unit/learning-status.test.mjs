import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeEnv() {
  const ls = new Map();
  let seq = 1;
  let lastSheet = null;
  const stubEl = { onclick: null, addEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] };
  const viewNode = {
    innerHTML: '',
    querySelector: () => stubEl,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };
  const g = load([
    '000-util.js',
    '001-icons.js',
    '005-store.js',
    '010-state.js',
    '015-content.js',
    '020-fsrs.js',
    '025-derive.js',
    '027-attempts.js',
    '028-mastery.js',
    '029-models.js',
    '030-markdown.js',
    '034-charts.js',
    '035-dsl.js',
    '040-prefs.js',
    '055-motion.js',
    '060-nav.js',
    '065-today.js',
    '067-homecfg.js',
    '066-home.js',
    '086-asks.js',
    '087-records.js',
    '088-insight.js',
    '090-session.js',
    '097-diagnose.js',
    '097-item-edit.js',
    '100-new-course.js',
    '145-views.js',
    '146-kp-status.js',
  ], {
    window: {},
    innerWidth: 1440,
    innerHeight: 900,
    scrollY: 0,
    CSS: { escape: s => String(s) },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: fn => fn(16),
    getComputedStyle: () => ({ position: 'static', getPropertyValue: () => '#1d5bd6' }),
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    document: {
      documentElement: {},
      activeElement: null,
      querySelector: sel => (sel === '#view' ? viewNode : null),
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: () => ({
        innerHTML: '',
        content: { firstElementChild: { remove() {}, classList: { add() {}, remove() {} } } },
      }),
      body: { append() {}, classList: { toggle() {}, contains: () => false } },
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
      writeDoc: () => {},
      dropDoc: () => {},
      saveKeys: () => {},
      cloudDb: async () => null,
      haptic: () => {},
    },
    MATS: new Map(),
    Nav: { stack: [{ view: 'review', params: {} }], tab: 'review', fx: null },
    AI: { ok: false, A: null },
    Detail: { warm() {}, open() {} },
    sheet: (title, body) => {
      const rec = {
        title,
        html: String(body || ''),
        body: { onclick: null, querySelector: () => null, querySelectorAll: () => [] },
        close() {},
      };
      lastSheet = rec;
      return rec;
    },
    hydrateCourseImgs: () => {},
    refresh: () => {},
    go: () => {},
    back: () => {},
    openReview: () => {},
    practiceKp: () => {},
    newId: p => `${p}${seq++}`,
    logEvent: () => {},
  });
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS, motion: false };
  return { g, viewNode, getLastSheet: () => lastSheet };
}

describe('Mastery overview and collection records', () => {
  it('strictly rejects manual annotation and ignores legacy manual/note metadata', () => {
    const { g } = makeEnv();
    const c = g.createCourse({
      title: '认知心理学',
      chapters: [{
        title: '第 1 章 记忆机制',
        sections: [{ title: '1.1 记忆与遗忘' }],
      }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_1', t: 'kp', title: '艾宾浩斯与遗忘曲线', q: '遗忘规律' },
      { id: 'kp_2', t: 'kp', title: '工作记忆容量限制', q: '组块化' },
    ]);

    assert.equal(g.recordKpStatus('kp_1', { src: 'manual', level: 'high', tag: '自评熟练' }), null);
    assert.equal(g.recordKpStatus('kp_1', { level: 'mid' }), null);
    assert.equal(g.kpProgress(g.ITEMS.get('kp_1')).pct, 0);

    (g.S().notes ||= {})['kp_2'] = '课堂个人笔记：7±2 个组块';
    g.S().kpMeta = {
      kp_2: { level: 'high', pct: 92, by: 'manual', at: Date.now(), logs: [{ t: Date.now(), src: 'manual', level: 'high' }] },
    };
    const p2 = g.kpProgress(g.ITEMS.get('kp_2'));
    assert.equal(p2.pct, 0);
    assert.equal(p2.assessed, false);
    assert.equal(p2.sources.manual, false);
    assert.equal(g.kpRecords(g.ITEMS.get('kp_2')).events.length, 0);
  });

  it('distinguishes unassessed knowledge points from real zero scores and averages all visible points', () => {
    const { g, viewNode, getLastSheet } = makeEnv();
    const c = g.createCourse({
      title: '学习的科学',
      chapters: [{
        title: '第 1 章 记忆机制',
        sections: [{ title: '1.1 遗忘曲线' }],
      }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_1', t: 'kp', title: '艾宾浩斯与遗忘曲线', q: '遗忘规律' },
      { id: 'kp_2', t: 'kp', title: '工作记忆容量限制', q: '组块化' },
    ]);

    g.viewReview({ tab: 'status', course: c.id });
    const html = viewNode.innerHTML;
    assert.match(html, /id="rv-seg"/);
    assert.match(html, /掌握概览/);
    assert.match(html, /学习记录/);
    assert.match(html, /已评估 0 \/ 2 个知识点/);
    assert.match(html, /艾宾浩斯与遗忘曲线，未评估/);
    assert.doesNotMatch(html, /mt-pct|cov-pct|progressbar|0%/);
    const kp = g.ITEMS.get('kp_1');
    g.askAdd({ id: 'a1', t: Date.now() - 1000, src: 'chat', q: '什么是遗忘曲线？', c: c.id, s: sid, kps: [kp.id] });
    assert.equal(g.kpProgress(kp).assessed, false);
    g.kpRecordSheet(kp);
    assert.match(getLastSheet().html, /未评估/);
    assert.match(getLastSheet().html, /class="kpr-ev"/);
    g.recordKpStatus(kp, { src: 'ai', pct: 0 });
    assert.equal(g.kpProgress(kp).assessed, true);
    g.viewReview({ tab: 'status', course: c.id });
    assert.match(viewNode.innerHTML, /已评估 1 \/ 2 个知识点/);
    assert.match(viewNode.innerHTML, /class="mt-pct num">0%/);
    assert.match(viewNode.innerHTML, /class="cov-pct num">0%/);
    assert.match(viewNode.innerHTML, /<h2>.*>0%<\/span><\/h2>/);
    g.kpRecordSheet(kp);
    assert.match(getLastSheet().html, /aria-valuenow="0"/);
    assert.match(getLastSheet().html, /薄弱/);
    g.recordKpStatus(kp, { src: 'ai', level: 'clear' });
    assert.equal(g.kpProgress(kp).assessed, false);
    g.recordKpStatus('kp_2', { src: 'upload', pct: 70 });
    g.viewReview({ tab: 'status', course: c.id });
    assert.match(viewNode.innerHTML, /class="cov-pct num">35%/);
    assert.match(viewNode.innerHTML, /未评估按 0 计/);
    g.S().hidden[kp.id] = true;
    g.viewReview({ tab: 'status', course: c.id });
    assert.match(viewNode.innerHTML, /已评估 1 \/ 1 个知识点/);
    assert.match(viewNode.innerHTML, /class="cov-pct num">70%/);
    g.S().sec[sid] = 'skip';
    g.viewReview({ tab: 'status', course: c.id });
    assert.match(viewNode.innerHTML, /当前范围内没有知识点/);
    assert.doesNotMatch(html, /未采集|待采集|自动采集|cov-actions|cov-dist-bar|批量标进度/, 'keeps overview card minimalist and native');
  });

  it('renders kpRecordSheet with 未评估 and 采集记录 only, without 配套题/未录作业/未诊断 or action clutter', () => {
    const { g, getLastSheet } = makeEnv();
    const c = g.createCourse({
      title: '学习的科学',
      chapters: [{ title: '第 1 章 记忆', sections: [{ title: '1.1 遗忘曲线' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_ebb', t: 'kp', title: '艾宾浩斯与遗忘曲线', q: '遗忘先快后慢' },
      { id: 'q_1', t: 'choice', q: '节省法测量什么', o: ['时间', '心率'], a: 0, kps: ['kp_ebb'] },
      { id: 'q_2', t: 'tf', q: '遗忘先快后慢', a: true, kps: ['kp_ebb'] },
    ]);
    const kp = g.ITEMS.get('kp_ebb');

    g.kpRecordSheet(kp);
    const sh0 = getLastSheet();
    assert.equal(sh0.title, '艾宾浩斯与遗忘曲线');
    assert.match(sh0.html, /未评估/);
    assert.doesNotMatch(sh0.html, /0%|progressbar/);
    assert.match(sh0.html, /采集记录/, 'always renders 采集记录 section');
    assert.match(sh0.html, /暂无采集记录/);
    assert.doesNotMatch(sh0.html, /配套|练习检验|未录作业|未诊断|未采集|待采集|自动评估|data-kpr-lv|data-kpr-prac|data-kpr-ai|data-kpr-ext/, 'contains only mastery summary and collection records');

    // After objective practice & AI assessment: updates % and lists records in 采集记录
    const now = Date.now();
    g.attAdd({ id: 'q_1', c: c.id, s: sid, m: 'practice', ok: true, g: 3, first: true, t: now - 2000 });
    g.recordKpStatus(kp, { src: 'ai', level: 'high', tag: 'AI 问答诊断', note: '节省法推导准确', t: now - 500 });

    g.kpRecordSheet(kp);
    const sh1 = getLastSheet();
    assert.match(sh1.html, /79%/);
    assert.match(sh1.html, /采集记录/);
    assert.match(sh1.html, /AI 诊断/);
    assert.match(sh1.html, /答对/);
    assert.doesNotMatch(sh1.html, /配套|未录作业|未诊断/);
  });
});
