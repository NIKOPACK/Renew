import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeStoreEnv(files, extra = {}) {
  const docs = {};
  const dropped = [];
  const delFiles = [];
  const g = load(files, {
    window: {},
    document: {
      addEventListener() {},
      visibilityState: 'visible',
      querySelectorAll: () => [],
      createElement: () => ({
        innerHTML: '',
        content: { firstElementChild: { className: '', textContent: '', remove() {}, classList: { add() {}, remove() {} } } },
        className: '',
        textContent: '',
        remove() {},
      }),
      body: { appendChild() {}, append() {} },
    },
    addEventListener() {},
    Platform: {
      writeDoc(p, o) { docs[p] = JSON.parse(JSON.stringify(o)); },
      dropDoc(p) { delete docs[p]; dropped.push(p); },
      saveKeys() {},
      flush() {},
      loadDocs: async () => ({}),
      cloudDb: async () => null,
    },
    Files: { del(ref) { delFiles.push(ref); }, mem: new Map() },
    Ask: { list: null, ver: 0 },
    Notes: { of: () => [], del() {} },
    toast() {},
    logEvent() {},
    go() {},
    refresh() {},
    confirmBox: async () => true,
    ...extra,
  });
  if (typeof g.defaultState === 'function') {
    g.Store.docs['app/state'] = g.defaultState();
    g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS };
  }
  g.toast = () => {};
  return { g, docs, dropped, delFiles };
}

describe('Markdown cloze / code / LaTeX ordering', () => {
  const mk = { renderToString: s => `<katex>${s}</katex>` };
  const g = load(['000-util.js', '030-markdown.js'], {
    window: { katex: mk },
    katex: mk,
    Viz: { has: () => false },
    tileIco: n => `<i ${n}>`,
  });

  it('does not corrupt {{...}} inside inline code', () => {
    const out = g.md('模板写法 `{{user.name}}` 原样显示');
    assert.ok(out.includes('<code>{{user.name}}</code>'), out);
    assert.ok(!out.includes('<mark>'), out);
  });

  it('does not corrupt {{...}} inside inline or block LaTeX', () => {
    const out = g.md('公式 $\\frac{1}{{x+1}}$ 和 $$\\frac{1}{{y+1}}$$');
    assert.ok(out.includes('<katex>\\frac{1}{{x+1}}</katex>'), out);
    assert.ok(out.includes('<katex>\\frac{1}{{y+1}}</katex>'), out);
    assert.ok(!out.includes('\u0000'), out);
  });

  it('still renders LaTeX and inline code nested inside cloze {{...}}', () => {
    const out = g.md('复杂度 {{$O(1)$}} 与 {{`map`}}', { cloze: true, revealAll: true });
    assert.ok(out.includes('<span class="cz on" data-act="cz" data-i="0"><span class="cza"><katex>O(1)</katex></span></span>'), out);
    assert.ok(out.includes('<span class="cz on" data-act="cz" data-i="1"><span class="cza"><code>map</code></span></span>'), out);
    assert.equal(g.clozeCount('公式 $\\frac{1}{{x+1}}$ 填空 {{答案}} 代码 `{{x}}`'), 1);
  });
});

describe('DSL choice/multi answer parsing and cloze validation', () => {
  const g = load(['000-util.js', '035-dsl.js'], { window: {}, Viz: { has: () => false } });

  it('ignores trailing prose after choice answer and deduplicates repeated letters', () => {
    const r = g.parseDSL(
      '::choice\n题干\nA. 一\nB. 二\n= A (不是B)\n\n::choice\n重复字母\nA. 一\nB. 二\n= AA\n\n::multi\n多选\nA. 一\nB. 二\nC. 三\n= A、C（不含B）',
      'c1s1',
    );
    assert.equal(r.errors.length, 0, r.errors.join('; '));
    assert.equal(r.items[0].t, 'choice');
    assert.equal(r.items[0].a, 0);
    assert.equal(r.items[1].t, 'choice');
    assert.equal(r.items[1].a, 0);
    assert.equal(r.items[2].t, 'multi');
    assert.deepEqual([...r.items[2].a], [0, 2]);
  });

  it('rejects unclosed or empty cloze blanks', () => {
    const r = g.parseDSL('::cloze\n没有闭合 {{答案\n\n::cloze\n空的 {{}}', 'c1s1');
    assert.equal(r.items.length, 0);
    assert.equal(r.errors.length, 2);
  });
});

describe('Viz safety: ticks, negative bars, null-prototype FN/CONST', () => {
  const g = load(['000-util.js', '032-viz.js'], { window: {}, ico: () => '' });

  it('terminates on degenerate/extreme axis ranges like 1e17..1e17', () => {
    const html = g.Viz.render('plot', 'x 1e17..1e17\nf x');
    assert.ok(html.includes('<svg'), html);
  });

  it('renders negative bar values with non-negative SVG rect heights', () => {
    const html = g.Viz.render('plot', 'bar 亏损:-5 | 盈利:10 | 持平:0');
    assert.ok(html.includes('<svg'), html);
    const heights = [...html.matchAll(/height="(-?[\d.]+)"/g)].map(m => Number(m[1]));
    assert.ok(heights.length >= 3);
    assert.ok(heights.every(h => h >= 0), `negative rect height found: ${heights}`);
  });

  it('rejects Object.prototype properties in math expressions', () => {
    const html = g.Viz.render('plot', 'f constructor(1)');
    assert.ok(html.includes('图示无法绘制') && html.includes('不认识的符号'), html);
  });
});

describe('updateFromPack preserves user cards and section order', () => {
  it('keeps manual, AI, captured, variant items and custom order on course update', () => {
    const { g } = makeStoreEnv([
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '025-derive.js', '035-dsl.js', '067-homecfg.js', '090-session.js',
      '097-item-edit.js', '116-zip.js', '125-export.js', '130-import.js',
    ], {
      PALETTE: ['#8a4fb8', '#c0483f'],
      Daily: { pr: { kind: 'daily' }, day: '2026-01-01', extra: 0, party: 0, wfeed: null },
    });
    const packV1 = {
      format: 'renew-course',
      course: {
        id: 'uc1',
        title: '测试课程',
        chapters: [{ title: '第1章', sections: [{ title: '第1节', items: [{ id: 'uc1c1s1-pack1', t: 'kp', title: '旧版知识点', q: '旧内容' }] }] }],
      },
    };
    g.importPack(packV1, 'v1', { silent: true });
    const sid = 'uc1c1s1';
    const manualId = `${sid}-m${Date.now().toString(36)}`;
    const aiId = `${sid}-g${Date.now().toString(36)}0`;
    g.saveItems(sid, [
      { id: manualId, t: 'qa', src: 'manual', q: '自建问题', a: '自建答案', pr: 1 },
      { id: aiId, t: 'kp', title: 'AI 补充', q: 'AI 内容' },
      { id: `${sid}-cap1`, t: 'tf', src: 'import', q: '录题判断', a: true, pr: 1 },
      { id: `${sid}-var1`, t: 'tf', src: 'variant', q: '变式题', a: false, pr: 1 },
    ]);
    const secDoc = g.Store.get('sec/' + sid);
    secDoc.order = [manualId, 'uc1c1s1-pack1', aiId];
    g.Store.put('sec/' + sid, secDoc);

    const packV2 = {
      format: 'renew-course',
      course: {
        id: 'uc1',
        title: '测试课程 v2',
        chapters: [{ title: '第1章', sections: [{ title: '第1节', items: [{ id: 'uc1c1s1-pack1', t: 'kp', title: '新版知识点', q: '新内容' }] }] }],
      },
    };
    g.importPack(packV2, 'v2', { silent: true });

    const sec = g.SECS.get(sid);
    const ids = sec.items.map(it => it.id);
    assert.equal(g.ITEMS.get('uc1c1s1-pack1').q, '新内容');
    assert.ok(ids.includes(manualId), 'manual card should be preserved');
    assert.ok(ids.includes(aiId), 'AI card should be preserved');
    assert.ok(ids.includes(`${sid}-cap1`), 'captured card should be preserved');
    assert.ok(ids.includes(`${sid}-var1`), 'variant card should be preserved');
    assert.equal(ids[0], manualId, 'custom section order should be preserved');
    assert.equal(g.Daily.pr, null, 'Daily feed cache should reset on pack update');
  });
});

describe('deleteCourse and clearLearningRecords reset Feed/Daily and clean state', () => {
  it('cleans up state, item images, stars, notes, and resets Daily/Feed', async () => {
    const { g, delFiles } = makeStoreEnv([
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '020-fsrs.js', '025-derive.js', '027-attempts.js', '067-homecfg.js',
      '090-session.js', '100-new-course.js',
    ], {
      Daily: { pr: { kind: 'daily' }, day: '2026-01-01', extra: 2, party: 1, wfeed: {} },
    });
    const c = g.createCourse({ title: '待删课程', chapters: [{ title: '章1', sections: [{ title: '节1' }] }] });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [{ id: 'it-del-1', t: 'tf', q: '题', a: true, img: { l: 'blob-1' }, pr: 1 }]);
    g.S().stars['it-del-1'] = 1;
    g.S().notes = { 'it-del-1': '卡片笔记' };
    g.S().cur[c.id] = sid;
    g.S().reports = { [c.id]: { at: 1 } };
    g.Feed.params = g.Daily.pr;
    g.Feed.queue = [g.ITEMS.get('it-del-1')];
    g.Feed.posts.set('p1', { pk: 'p1', it: g.ITEMS.get('it-del-1'), g: 3 });

    await g.deleteCourse(c);

    assert.equal(g.COURSES.has(c.id), false);
    assert.equal(g.Daily.pr, null);
    assert.equal(g.Feed.params, null);
    assert.equal(g.Feed.posts.size, 0);
    assert.equal(g.S().stars['it-del-1'], undefined);
    assert.equal(g.S().notes['it-del-1'], undefined);
    assert.equal(g.S().cur[c.id], undefined);
    assert.equal(g.S().reports[c.id], undefined);
    assert.deepEqual(delFiles, [{ l: 'blob-1' }]);

    // clearLearningRecords also resets Daily/Feed
    g.Daily.pr = { kind: 'daily' };
    g.Feed.params = g.Daily.pr;
    g.Feed.posts.set('p2', { pk: 'p2', g: 3, att: { t: Date.now() } });
    g.clearLearningRecords();
    assert.equal(g.Daily.pr, null);
    assert.equal(g.Feed.params, null);
    assert.equal(g.Feed.posts.size, 0);
  });
});

describe('Optimized fsrsLoss and fitFsrs accuracy and speed', () => {
  it('matches schedule()-based log-loss exactly and fits 20,000 attempts fast', () => {
    const { g } = makeStoreEnv([
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '020-fsrs.js', '025-derive.js', '027-attempts.js', '028-mastery.js', '029-models.js',
    ]);
    const base = Date.UTC(2026, 0, 1);
    const att = [];
    for (let card = 0; card < 2000; card++) {
      const id = `c${card}`;
      let t = base + (card % 10) * g.DAY;
      for (let rep = 0; rep < 10; rep++) {
        const gVal = rep === 0 ? 3 : ((card + rep) % 5 === 0 ? 1 : 3);
        att.push({ id, c: 'u1', s: 'u1c1s1', t, g: gVal, first: true });
        t += (rep + 1) * g.DAY;
      }
    }
    g.Store.put('att/2026-01', { a: att });
    g.attReset();

    // Verify fast fsrsLoss matches reference schedule() replay on subset
    const hs = g.fsrsHistories();
    const sample = hs.slice(0, 50);
    const fast = g.fsrsLoss(sample, g.W);
    let refLl = 0, refN = 0;
    for (const { l } of sample) {
      let st = null;
      for (const r of l) {
        if (st && g.dayKey(r.t) !== g.dayKey(st.last)) {
          refLl += g.bce(r.g > 1 ? 1 : 0, g.retr(Math.max(0, (r.t - st.last) / g.DAY), st.s));
          refN++;
        }
        st = g.schedule(st, r.g, r.t, g.W);
      }
    }
    assert.equal(fast.n, refN);
    assert.ok(Math.abs(fast.ll - refLl / refN) < 1e-12, `fast=${fast.ll} ref=${refLl / refN}`);

    // Verify 20,000-attempt fitFsrs finishes well under 1000ms
    const t0 = performance.now();
    const res = g.fitFsrs();
    const ms = performance.now() - t0;
    assert.equal(res.n, 18000);
    assert.ok(ms < 1000, `fitFsrs took ${ms.toFixed(1)}ms on 20000 attempts`);
  });
});

describe('kpProgress and courseKpCoverage compute continuous percentages with zero or partial records', () => {
  it('returns 0% with no records and updates continuously across weak, learned, and mastered states', () => {
    const { g } = makeStoreEnv([
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '020-fsrs.js', '025-derive.js', '027-attempts.js', '028-mastery.js',
      '067-homecfg.js', '090-session.js', '097-item-edit.js', '100-new-course.js',
    ]);
    const c = g.createCourse({
      title: '测试覆盖课程',
      chapters: [{
        title: '第一章',
        sections: [{ title: '1.1 节' }, { title: '1.2 节（跳过）' }],
      }],
    });
    const s1 = c.chapters[0].sections[0].id;
    const s2 = c.chapters[0].sections[1].id;
    g.saveItems(s1, [
      { id: 'kp-a', t: 'kp', title: '知识点 A', q: '要点 A' },
      { id: 'kp-b', t: 'kp', title: '知识点 B', q: '要点 B' },
      { id: 'kp-c', t: 'kp', title: '知识点 C', q: '要点 C' },
      { id: 'q-a1', t: 'tf', q: '题 A1', a: true, pr: 1, kps: ['kp-a'] },
    ]);
    g.saveItems(s2, [
      { id: 'kp-skip', t: 'kp', title: '跳过知识点', q: '要点' },
    ]);
    g.S().sec[s2] = 'skip';

    // Zero study records: all non-skipped KPs shown at 0%
    const cov0 = g.courseKpCoverage(c);
    assert.equal(cov0.total, 3);
    assert.equal(cov0.covered, 0);
    assert.equal(cov0.pct, 0);
    assert.equal(cov0.chapters[0].pct, 0);
    assert.equal(cov0.kps.every(x => x.pct === 0 && x.tone === 'zero'), true);

    // Mark kp-a learned (g = 3), kp-b weak (g = 1), kp-c mastered (ivl >= 21, high stability)
    const now = Date.now();
    g.setSt(g.ITEMS.get('kp-a'), g.schedule(null, 3, now));
    g.setSt(g.ITEMS.get('kp-b'), g.schedule(null, 1, now));
    g.setSt(g.ITEMS.get('kp-c'), { ...g.schedule(null, 4, now), ivl: 30, s: 30, last: now });

    const pA = g.kpProgress(g.ITEMS.get('kp-a'));
    const pB = g.kpProgress(g.ITEMS.get('kp-b'));
    const pC = g.kpProgress(g.ITEMS.get('kp-c'));
    assert.ok(pB.pct > 0 && pB.pct < 35 && pB.tone === 'low', `weak pct=${pB.pct}`);
    assert.ok(pA.pct >= 40 && pA.pct < 80 && pA.tone === 'mid', `learned pct=${pA.pct}`);
    assert.ok(pC.pct >= 90 && pC.tone === 'high', `mastered pct=${pC.pct}`);

    const cov1 = g.courseKpCoverage(c);
    assert.equal(cov1.total, 3);
    assert.equal(cov1.covered, 3);
    assert.equal(cov1.pct, Math.round((pA.pct + pB.pct + pC.pct) / 3));
    assert.equal(cov1.chapters[0].pct, cov1.pct);
  });
});

describe('questionStats and selectKpPractice adaptive mixed practice engine', () => {
  it('tracks attempt counts, accuracy, highAcc retirement, fixed+random mix, and type diversity', () => {
    const { g } = makeStoreEnv([
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '020-fsrs.js', '025-derive.js', '027-attempts.js', '028-mastery.js',
      '067-homecfg.js', '090-session.js', '097-item-edit.js', '100-new-course.js',
    ]);
    const c = g.createCourse({
      title: '自适应练题测试',
      chapters: [{ title: '第1章', sections: [{ title: '1.1 节' }, { title: '1.2 节' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    const s2 = c.chapters[0].sections[1].id;
    g.saveItems(s1, [
      { id: 'kp1', t: 'kp', title: '核心知识点', q: '要点' },
      { id: 'q-core-1', t: 'choice', q: '核心单选1', o: ['A', 'B'], a: 0, pr: 1, kps: ['kp1'] },
      { id: 'q-core-2', t: 'tf', q: '核心判断2', a: true, pr: 1, kps: ['kp1'] },
      { id: 'q-core-3', t: 'cloze', q: '核心填空 {{空}}', pr: 1, kps: ['kp1'] },
      { id: 'q-core-4', t: 'multi', q: '核心多选', o: ['A', 'B'], a: [0, 1], pr: 1, kps: ['kp1'] },
      { id: 'q-sec-5', t: 'think', q: '本节思考题', st: ['步1'], a: '结论', pr: 1 },
    ]);
    g.saveItems(s2, [
      { id: 'q-ch-6', t: 'qa', q: '同章问答题', a: '答', pr: 1 },
    ]);

    // 1. Fresh questionStats
    const stNew = g.questionStats(g.ITEMS.get('q-core-1'));
    assert.equal(stNew.done, false);
    assert.equal(stNew.acc, null);
    assert.equal(stNew.status, 'new');

    // 2. Record 2/2 correct on q-core-1 -> mastered (highAcc = true); 1 wrong on q-core-2 -> weak; 1/1 on q-core-3 -> ok
    const now = Date.now();
    g.attAdd({ id: 'q-core-1', c: c.id, s: s1, t: now - 2 * g.DAY, m: 'practice', g: 3, ok: true, first: true });
    g.attAdd({ id: 'q-core-1', c: c.id, s: s1, t: now - g.DAY, m: 'review', g: 3, ok: true, first: true });
    g.attAdd({ id: 'q-core-2', c: c.id, s: s1, t: now - g.DAY, m: 'practice', g: 1, ok: false, first: true });
    g.attAdd({ id: 'q-core-3', c: c.id, s: s1, t: now - g.DAY, m: 'practice', g: 3, ok: true, first: true });

    const stMastered = g.questionStats(g.ITEMS.get('q-core-1'));
    assert.equal(stMastered.total, 2);
    assert.equal(stMastered.acc, 100);
    assert.equal(stMastered.highAcc, true);
    assert.equal(stMastered.status, 'mastered');

    const stWeak = g.questionStats(g.ITEMS.get('q-core-2'));
    assert.equal(stWeak.acc, 0);
    assert.equal(stWeak.highAcc, false);
    assert.equal(stWeak.status, 'weak');

    const stOk = g.questionStats(g.ITEMS.get('q-core-3'));
    assert.equal(stOk.acc, 100);
    assert.equal(stOk.highAcc, false);
    assert.equal(stOk.status, 'ok');

    // 3. Review mode skips high-accuracy q-core-1, anchors weak/new core questions, and mixes randomized draws
    const kp1 = g.ITEMS.get('kp1');
    const revLow = g.selectKpPractice(kp1, { mode: 'review', limit: 4, rand: () => 0.01 });
    const revHigh = g.selectKpPractice(kp1, { mode: 'review', limit: 4, rand: () => 0.99 });
    assert.equal(revLow.items.length, 4);
    assert.ok(revLow.anchorIds.length >= 1 && revLow.randomIds.length >= 1, 'should mix fixed anchors and random draws');
    assert.ok(!revLow.items.some(q => q.id === 'q-core-1'), 'review mode should skip high-accuracy question when fresher ones exist');
    assert.equal(revLow.skippedHighAcc, 1);
    assert.ok(revLow.anchorIds.includes('q-core-2'), 'weak core question should be anchored first');
    assert.ok(revLow.anchorIds.includes('q-core-4'), 'unseen core question should be anchored second');
    // Different random seeds should produce different random draws from remaining pool
    assert.notDeepEqual([...revLow.randomIds], [...revHigh.randomIds]);
    // Diversity: at least 3 distinct question types in a 4-question set
    const distinctTypes = new Set(revLow.items.map(q => q.t));
    assert.ok(distinctTypes.size >= 3, `expected >=3 types, got ${[...distinctTypes]}`);
  });
});

describe('selectCoursePractice and knowledge-first Today feed defaults', () => {
  it('selectCoursePractice prioritizes weak and unseen questions, skips high-accuracy mastered ones, and diversifies types', () => {
    const { g } = makeStoreEnv([
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '020-fsrs.js', '025-derive.js', '027-attempts.js', '028-mastery.js',
      '067-homecfg.js', '090-session.js', '097-item-edit.js', '100-new-course.js',
    ]);
    const c = g.createCourse({
      title: '课程专项练题测试',
      chapters: [{ title: '第1章', sections: [{ title: '1.1 节' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    g.saveItems(s1, [
      { id: 'ckp1', t: 'kp', title: '知识点1', q: '内容1' },
      { id: 'cq-master', t: 'choice', q: '已熟练单选', o: ['A', 'B'], a: 0, pr: 1 },
      { id: 'cq-weak', t: 'tf', q: '薄弱判断', a: true, pr: 1 },
      { id: 'cq-new1', t: 'cloze', q: '新填空 {{答案}}', pr: 1 },
      { id: 'cq-new2', t: 'qa', q: '新问答', a: '答', pr: 1 },
      { id: 'cq-new3', t: 'multi', q: '新多选', o: ['A', 'B'], a: [0, 1], pr: 1 },
    ]);
    const now = Date.now();
    g.attAdd({ id: 'cq-master', c: c.id, s: s1, t: now - 2 * g.DAY, m: 'practice', g: 3, ok: true, first: true });
    g.attAdd({ id: 'cq-master', c: c.id, s: s1, t: now - g.DAY, m: 'review', g: 3, ok: true, first: true });
    g.attAdd({ id: 'cq-weak', c: c.id, s: s1, t: now - g.DAY, m: 'practice', g: 1, ok: false, first: true });

    const res = g.selectCoursePractice([c], { limit: 4, rand: () => 0.25 });
    assert.equal(res.items.length, 4);
    assert.equal(res.skippedHighAcc, 1);
    assert.ok(!res.items.some(q => q.id === 'cq-master'), 'mastered high-accuracy question should be skipped when fresher ones exist');
    assert.equal(res.items[0].id, 'cq-weak', 'weak question should be prioritized first');
    const types = new Set(res.items.map(q => q.t));
    assert.equal(types.size, 4, 'all 4 picked questions should cover distinct types');
  });

  it('defaults Today dailyQueue to knowledge points only and includes questions only when home.practice is enabled', () => {
    const { g } = makeStoreEnv([
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '020-fsrs.js', '025-derive.js', '027-attempts.js', '028-mastery.js',
      '065-today.js', '067-homecfg.js', '066-home.js',
      '090-session.js', '097-item-edit.js', '100-new-course.js',
    ], { askedRows: () => [] });
    const c = g.createCourse({
      title: '首页流测试课程',
      chapters: [{ title: '第1章', sections: [{ title: '1.1 节' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    g.saveItems(s1, [
      { id: 'h-kp1', t: 'kp', title: '知识点1', q: '要点1' },
      { id: 'h-kp2', t: 'kp', title: '知识点2', q: '要点2' },
      { id: 'h-q1', t: 'tf', q: '题目1', a: true, pr: 1 },
      { id: 'h-q2', t: 'choice', q: '题目2', o: ['A', 'B'], a: 0, pr: 1 },
    ]);
    // Also make h-q2 due for review to verify due queue respects home.practice too
    g.setSt(g.ITEMS.get('h-q2'), { s: 1, d: 5, reps: 1, lapses: 0, last: Date.now() - 2 * g.DAY, due: Date.now() - g.DAY, ivl: 1, lr: 3 });

    assert.equal(g.homeCfg().practice, false);
    const qDefault = g.dailyQueue();
    assert.ok(qDefault.length >= 2);
    assert.equal(qDefault.every(it => !g.isQ(it)), true, `expected only knowledge points by default, got ${qDefault.map(x => x.t)}`);

    // Enabling home.practice includes questions again
    g.homeCfg().practice = true;
    const qWithPrac = g.dailyQueue();
    assert.equal(qWithPrac.some(it => g.isQ(it)), true, 'expected questions when home.practice is enabled');
  });
});

describe('pctTier, section coverage tiers, and kpRecords timeline', () => {
  it('maps percentages to 5 distinct tiers and attaches section pct/tier in courseKpCoverage', () => {
    const { g } = makeStoreEnv([
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '020-fsrs.js', '025-derive.js', '027-attempts.js', '028-mastery.js',
      '067-homecfg.js', '090-session.js', '097-item-edit.js', '100-new-course.js',
    ]);
    assert.equal(g.pctTier(0), 0);
    assert.equal(g.pctTier(1), 1);
    assert.equal(g.pctTier(34), 1);
    assert.equal(g.pctTier(35), 2);
    assert.equal(g.pctTier(64), 2);
    assert.equal(g.pctTier(65), 3);
    assert.equal(g.pctTier(84), 3);
    assert.equal(g.pctTier(85), 4);
    assert.equal(g.pctTier(100), 4);

    const c = g.createCourse({
      title: '方格学情测试',
      chapters: [{ title: '第一章', sections: [{ title: '1.1 节' }, { title: '1.2 节' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    const s2 = c.chapters[0].sections[1].id;
    g.saveItems(s1, [
      { id: 't-kp1', t: 'kp', title: '知识点1', q: '要点1' },
      { id: 't-kp2', t: 'kp', title: '知识点2', q: '要点2' },
    ]);
    g.saveItems(s2, [
      { id: 't-kp3', t: 'kp', title: '知识点3', q: '要点3' },
    ]);
    const now = Date.now();
    g.setSt(g.ITEMS.get('t-kp1'), { ...g.schedule(null, 4, now), ivl: 30, s: 30, last: now });
    g.setSt(g.ITEMS.get('t-kp2'), g.schedule(null, 3, now));

    const cov = g.courseKpCoverage(c);
    const sec1 = cov.chapters[0].secs[0];
    const sec2 = cov.chapters[0].secs[1];
    assert.equal(sec1.total, 2);
    assert.equal(sec1.covered, 2);
    assert.ok(sec1.pct >= 65, `expected sec1 pct >= 65, got ${sec1.pct}`);
    assert.equal(sec1.tier, g.pctTier(sec1.pct));
    assert.equal(sec2.pct, 0);
    assert.equal(sec2.tier, 0);
    assert.equal(cov.tier, g.pctTier(cov.pct));
  });

  it('aggregates KP study/review attempts and linked question attempts in reverse chronological order', () => {
    const { g } = makeStoreEnv([
      '000-util.js', '005-store.js', '010-state.js', '015-content.js',
      '020-fsrs.js', '025-derive.js', '027-attempts.js', '028-mastery.js',
      '067-homecfg.js', '090-session.js', '097-item-edit.js', '100-new-course.js',
    ]);
    const c = g.createCourse({
      title: '记录聚合测试',
      chapters: [{ title: '第一章', sections: [{ title: '1.1 节' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    g.saveItems(s1, [
      { id: 'r-kp1', t: 'kp', title: '核心概念', q: '正文' },
      { id: 'r-q1', t: 'choice', q: '选择题1', o: ['A', 'B'], a: 0, pr: 1, kps: ['r-kp1'] },
      { id: 'r-q2', t: 'tf', q: '判断题2', a: true, pr: 1, kps: ['r-kp1'] },
    ]);
    const now = Date.now();
    g.attAdd({ id: 'r-kp1', c: c.id, s: s1, t: now - 4000, m: 'learn', g: 3, first: true });
    g.attAdd({ id: 'r-q1', c: c.id, s: s1, t: now - 3000, m: 'practice', g: 1, ok: false, first: true });
    g.attAdd({ id: 'r-q2', c: c.id, s: s1, t: now - 2000, m: 'practice', g: 3, ok: true, first: true });
    g.attAdd({ id: 'r-kp1', c: c.id, s: s1, t: now - 1000, m: 'review', g: 3, first: true });

    const rec = g.kpRecords(g.ITEMS.get('r-kp1'));
    assert.equal(rec.studyCount, 1);
    assert.equal(rec.reviewCount, 1);
    assert.equal(rec.qTotal, 2);
    assert.equal(rec.qOk, 1);
    assert.equal(rec.qAcc, 50);
    assert.equal(rec.questions.length, 2);
    assert.equal(rec.events.length, 4);
    assert.ok(rec.events[0].t > rec.events[1].t && rec.events[1].t > rec.events[2].t && rec.events[2].t > rec.events[3].t);
    assert.equal(rec.events[0].label, '知识点复习');
    assert.equal(rec.events[3].label, '知识点学习');
  });
});
