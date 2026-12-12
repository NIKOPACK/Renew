import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeEnv() {
  const ls = new Map();
  let seq = 1;
  let lastSheet = null;
  const viewNode = {
    innerHTML: '',
    querySelector: () => null,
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
    '030-markdown.js',
    '035-dsl.js',
    '040-prefs.js',
    '055-motion.js',
    '065-today.js',
    '067-homecfg.js',
    '066-home.js',
    '086-asks.js',
    '087-records.js',
    '090-session.js',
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
    openReview: () => {},
    practiceKp: () => {},
    newId: p => `${p}${seq++}`,
    logEvent: () => {},
  });
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS, motion: false };
  return { g, viewNode, getLastSheet: () => lastSheet };
}

describe('Learning Status Dashboard (Multi-source summarizeCourseStatus & viewReview)', () => {
  it('renders unrecorded courses with 记录学情 CTA, multi-source recording bar, and 未记录 square tiles', () => {
    const { g, viewNode } = makeEnv();
    const c = g.createCourse({
      title: '认知心理学',
      chapters: [{
        title: '第 1 章 记忆机制',
        sections: [
          { title: '1.1 记忆与遗忘' },
          { title: '1.2 检索与编码' },
        ],
      }],
    });
    const [s1, s2] = c.chapters[0].sections;
    g.saveItems(s1.id, [
      { id: 'kp_1', t: 'kp', title: '艾宾浩斯与遗忘曲线', q: '遗忘规律' },
      { id: 'kp_2', t: 'kp', title: '工作记忆容量限制', q: '组块化' },
    ]);
    g.saveItems(s2.id, [
      { id: 'kp_3', t: 'kp', title: '费曼技巧与精细加工', q: '深层编码' },
    ]);

    const cov = g.courseKpCoverage(c);
    const sum = g.summarizeCourseStatus(cov);
    assert.deepEqual({ ...sum.counts }, { high: 0, mid: 0, low: 0, zero: 3 });
    assert.equal(sum.focus.length, 0);
    assert.equal(sum.ctaMode, 'record');
    assert.equal(sum.ctaLabel, '记录学情');
    assert.equal(sum.nextKp?.it.id, 'kp_1');

    g.viewReview({ tab: 'status', course: c.id });
    const html = viewNode.innerHTML;
    assert.match(html, /id="rv-seg"/, 'renders unified segmented control');
    assert.match(html, /掌握概览/, 'includes overview segment');
    assert.match(html, /学习记录/, 'includes records segment');
    assert.match(html, /AI 对话同步/, 'exposes clean AI sync link');
    assert.match(html, /上传作业\/试卷/, 'exposes homework/exam upload entry');
    assert.match(html, /批量标进度/, 'exposes batch offline progress sync entry');
    assert.match(html, /class="mtile-grid"/, 'preserves square-tile grid layout');
    assert.match(html, /class="mtile t-zero"/, 'renders unrecorded KPs as recessed t-zero tiles');
    assert.match(html, /mt-un">未记录</, 'renders 未记录 label on unrecorded tiles');
  });

  it('aggregates manual annotations, AI assessments, uploaded homework, and in-app records across square tiles', () => {
    const { g, viewNode } = makeEnv();
    const c = g.createCourse({
      title: '计算机操作系统',
      chapters: [{
        title: '第 1 章 进程管理',
        sections: [{ title: '1.1 进程与调度' }],
      }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_ai', t: 'kp', title: '进程状态转换', q: '三态模型' },
      { id: 'kp_manual', t: 'kp', title: '上下文切换开销', q: 'PCB 保存恢复' },
      { id: 'kp_upload', t: 'kp', title: '银行家死锁避免算法', q: '安全序列检查' },
      { id: 'q_up1', t: 'choice', q: '安全状态判定', o: ['存在安全序列', '无环'], a: 0, kps: ['kp_upload'], src: 'import' },
      { id: 'kp_zero', t: 'kp', title: '多级反馈队列调度', q: '优先级动态调整' },
    ]);

    const now = Date.now();
    // 1) AI assessment -> high (92%)
    g.recordKpStatus('kp_ai', { src: 'ai', level: 'high', tag: 'AI 交流评估', note: '能准确复述三态与五态转换条件', t: now - 3000 });
    // 2) Manual annotation -> mid (72%)
    g.recordKpStatus('kp_manual', { src: 'manual', level: 'mid', tag: '课堂已学', note: '课堂讲完，TLB 刷新开销还需熟悉', t: now - 2000 });
    // 3) Uploaded homework error -> low
    g.attPaper({ it: g.ITEMS.get('q_up1'), ok: false, t: now - 1000 });
    g.recordKpStatus('kp_upload', { src: 'upload', level: 'low', tag: '上传作业/试卷', note: '识别录入 1 题，答对 0 题', total: 1, right: 0, ok: false, t: now - 1000 });

    const cov = g.courseKpCoverage(c);
    const sum = g.summarizeCourseStatus(cov);
    assert.equal(cov.total, 4);
    assert.equal(cov.covered, 3);
    assert.equal(sum.counts.high, 1);
    assert.equal(sum.counts.mid, 1);
    assert.equal(sum.counts.low, 1);
    assert.equal(sum.counts.zero, 1);
    assert.equal(sum.sourceCounts.ai, 1);
    assert.equal(sum.sourceCounts.manual, 1);
    assert.equal(sum.sourceCounts.upload, 1);
    assert.equal(sum.ctaMode, 'weak');
    assert.equal(sum.ctaLabel, '巩固薄弱');

    g.viewReview({ tab: 'status', course: c.id });
    const html = viewNode.innerHTML;
    assert.match(html, /class="mtile t-high"/);
    assert.match(html, /class="mtile t-mid"/);
    assert.match(html, /class="mtile t-low"/);
    assert.match(html, /class="mtile t-zero"/);
    assert.match(html, /mt-src">AI</, 'shows quiet AI source cue on AI-assessed tile');
    assert.match(html, /mt-src">已标</, 'shows quiet manual annotation cue on manually annotated tile');
    assert.match(html, /mt-cue">待加强</, 'highlights weak tile');
    assert.match(html, /标注 <span class="num">1<\/span>/, 'summarizes manual source count in hero');
    assert.match(html, /AI <span class="num">1<\/span>/, 'summarizes AI source count in hero');
    assert.match(html, /上传 <span class="num">1<\/span>/, 'summarizes upload source count in hero');
  });

  it('keeps unified 学习情况 header and counts multi-source recorded items on 学习记录 tab', () => {
    const { g, viewNode } = makeEnv();
    const c = g.createCourse({
      title: '数据结构',
      chapters: [{ title: '第 1 章 线性表', sections: [{ title: '1.1 顺序表' }] }],
    });
    g.saveItems(c.chapters[0].sections[0].id, [
      { id: 'kp_ds1', t: 'kp', title: '顺序表随机访问', q: 'O(1) 寻址' },
    ]);
    g.recordKpStatus('kp_ds1', { src: 'manual', level: 'high', tag: '教材/资料' });

    g.viewReview({ tab: 'records' });
    const html = viewNode.innerHTML;
    assert.match(html, /<h1>学习情况<\/h1>/);
    assert.match(html, /data-rt="records" aria-pressed="true"/);
    assert.match(html, /已记录/, 'counts multi-source recorded KPs instead of only in-app sessions');
    assert.match(html, /学习日历/);
  });
});

describe('Multi-Source Knowledge Point Status Sheet (summarizeKpSheet, kpRecordSheet & parseAiKpAssessment)', () => {
  it('renders kpRecordSheet as a multi-source status recorder without textbook dumps or in-app quiz nagging', () => {
    const { g, getLastSheet } = makeEnv();
    const c = g.createCourse({
      title: '学习的科学',
      chapters: [{ title: '第 1 章 记忆是怎么消失的', sections: [{ title: '1.1 遗忘曲线' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      {
        id: 'kp_ebb',
        t: 'kp',
        imp: 3,
        title: '艾宾浩斯与遗忘曲线',
        q: '- 遗忘**先快后慢**\n- 每复习一次，遗忘会变得更慢',
      },
      {
        id: 'q_cz',
        t: 'cloze',
        q: '遗忘的速度是先{{快}}后{{慢}}。',
        kps: ['kp_ebb'],
      },
    ]);
    const kp = g.ITEMS.get('kp_ebb');
    const sum = g.summarizeKpSheet(kp);
    assert.equal(sum.unrecorded, true);
    assert.equal(sum.stateLabel, '暂未记录');
    assert.equal(sum.curLevel, 'zero');

    g.kpRecordSheet(kp);
    const sh = getLastSheet();
    assert.equal(sh.title, '艾宾浩斯与遗忘曲线');
    assert.match(sh.html, /data-kpr-lv="mid"/, 'provides compact 1-tap mastery override');
    assert.match(sh.html, /AI 交流 \/ 上传笔记评估/, 'provides single clear AI assessment & note upload action');
    assert.match(sh.html, /传作业/, 'keeps homework upload accessible as quiet bottom link');
    assert.doesNotMatch(sh.html, /kpr-tags/, 'removes noisy manual scenario pill tags');
    assert.doesNotMatch(sh.html, /id="kpr-note"/, 'removes always-open manual remark form clutter');
    assert.doesNotMatch(sh.html, /核心要点/, 'does not dump in-app textbook takeaways in status sheet');
    assert.doesNotMatch(sh.html, /待做题检验/, 'never nags user to verify via in-app quizzes');
    assert.doesNotMatch(sh.html, /关联题目/, 'does not push unattempted in-app question lists');
    assert.match(sh.html, /看卡片/, 'keeps optional in-app card view as a quiet bottom auxiliary link');
  });

  it('synthesizes manual annotation, AI assessment, uploaded materials, and external practice in kpRecordSheet', () => {
    const { g, getLastSheet } = makeEnv();
    const c = g.createCourse({
      title: '学习的科学',
      chapters: [{ title: '第 1 章 记忆', sections: [{ title: '1.1 遗忘曲线' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.MATS.set('mat_1', { id: 'mat_1', name: '认知心理学课堂讲义.pdf', course: c.id, kind: 'pdf', pages: 12, chars: 5000 });
    g.saveItems(sid, [
      { id: 'kp_ebb', t: 'kp', title: '艾宾浩斯与遗忘曲线', q: '遗忘规律' },
      { id: 'q_1', t: 'choice', q: '节省法测量什么', o: ['时间', '心率'], a: 0, kps: ['kp_ebb'] },
    ]);
    const kp = g.ITEMS.get('kp_ebb');
    const now = Date.now();

    // Even if studied once in-app with 0 in-app quiz attempts, manual/external confirmation suppresses unverified nagging
    g.setSt(kp, { s: 10, d: 5, ivl: 10, due: now + 9 * g.DAY, reps: 1, lapses: 0, last: now - g.DAY, lr: 3 });
    g.attAdd({ id: 'kp_ebb', c: c.id, s: sid, m: 'learn', ok: true, g: 3, first: true, t: now - g.DAY });
    g.recordKpStatus(kp, { src: 'manual', level: 'mid', tag: '课堂已学', note: '课堂学完，公式待熟记', t: now - 3600e3 });
    g.recordKpStatus(kp, { src: 'ai', level: 'high', tag: 'AI 附件诊断', note: '手写笔记结构完整，节省法推导准确', t: now - 600e3 });

    const prof = g.kpReviewProfile(kp);
    assert.equal(prof.unverified, false, 'does not flag KP as unverified when confirmed via manual/AI record');

    const sum = g.summarizeKpSheet(kp);
    assert.equal(sum.stateLabel, '掌握扎实');
    assert.equal(sum.stateTone, 'high');
    assert.equal(sum.matCount, 1);
    assert.match(sum.sourceText, /AI 评估/);
    assert.match(sum.sourceText, /手动标注/);

    g.kpRecordSheet(kp);
    const sh = getLastSheet();
    assert.match(sh.html, /学情记录/, 'renders quiet evidence timeline');
    assert.match(sh.html, /AI 评估/, 'shows AI assessment log');
    assert.match(sh.html, /手写笔记结构完整/, 'displays AI diagnostic remark cleanly as summary');
    assert.match(sh.html, /课程资料库/, 'surfaces linked uploaded course materials');
  });

  it('parses structured AI mastery assessments cleanly via parseAiKpAssessment', () => {
    const { g } = makeEnv();
    const res = g.parseAiKpAssessment('你的复述很准确，清楚区分了前摄抑制与倒摄抑制。\n[学情评估：熟练 | 能准确复述并举例区分两类干扰]');
    assert.equal(res.level, 'high');
    assert.equal(res.levelLabel, '熟练');
    assert.equal(res.note, '能准确复述并举例区分两类干扰');
    assert.doesNotMatch(res.cleanText, /\[学情评估/, 'replaces bracket tag with clean readable summary');
    assert.match(res.cleanText, /学情评估：熟练/);

    const none = g.parseAiKpAssessment('那我先考你一道小题：什么是节省法？');
    assert.equal(none.level, null);
  });

  it('coalesces consecutive manual status/tag/note taps within 10 minutes into a single timeline row', () => {
    const { g } = makeEnv();
    const c = g.createCourse({
      title: '计算机网络',
      chapters: [{ title: '第 1 章 传输层', sections: [{ title: '1.1 TCP' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [{ id: 'kp_tcp', t: 'kp', title: '三次握手与四次挥手', q: 'SYN/ACK' }]);

    const t0 = Date.now();
    g.recordKpStatus('kp_tcp', { src: 'manual', level: 'mid', t: t0 });
    g.recordKpStatus('kp_tcp', { src: 'manual', tag: '课堂已学', t: t0 + 2000 });
    g.recordKpStatus('kp_tcp', { src: 'manual', note: '课堂已讲完，TIME_WAIT 还需复盘', t: t0 + 5000 });

    const meta = g.getKpMeta('kp_tcp');
    assert.equal(meta.logs.length, 1, 'merges sequential manual taps into 1 clean log entry');
    assert.equal(meta.logs[0].level, 'mid');
    assert.equal(meta.logs[0].tag, '课堂已学');
    assert.equal(meta.logs[0].note, '课堂已讲完，TIME_WAIT 还需复盘');

    // A distinct AI assessment still appends a separate log entry
    g.recordKpStatus('kp_tcp', { src: 'ai', level: 'high', tag: 'AI 交流评估', note: '已能清晰推导 TIME_WAIT 2MSL', t: t0 + 8000 });
    assert.equal(g.getKpMeta('kp_tcp').logs.length, 2, 'keeps distinct AI log separate from manual log');
  });
});
