import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeAgentEnv(extraStubs = {}) {
  const ls = new Map();
  const docs = new Map();
  const blobs = new Map();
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
    matPages: async m => blobs.get(m.id) || [],
    newId: p => `${p}${seq++}`,
    attPayload: () => ({ images: [], text: '' }),
    Chat: { save() {} },
    AI: { A: null, pick: () => ({ fn: null }) },
    logEvent: () => {},
    ...extraStubs,
  });
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS };
  return { g, blobs, docs };
}

describe('Materials Knowledge Base retrieval (searchMaterialsKB)', () => {
  it('ranks focused-course materials higher, extracts centered excerpts, and formats citations', async () => {
    const { g, blobs } = makeAgentEnv();
    g.MATS.set('m1', { id: 'm1', name: '算法导论笔记', course: 'algo', kind: 'pdf', pages: 3, chars: 900 });
    blobs.set('m1', [
      '第一章介绍时间复杂度与渐进记号。',
      '快速排序（QuickSort）采用分治思想，选取基准元素 pivot 将数组划分为左右两部分，平均时间复杂度为 O(n log n)，最坏情况为 O(n^2)。',
      '归并排序始终保持 O(n log n) 且稳定，需要 O(n) 额外空间。',
    ]);
    g.MATS.set('m2', { id: 'm2', name: '通用速查表', course: 'other', kind: 'text', pages: 1, chars: 300 });
    blobs.set('m2', [
      '快速排序的平均复杂度为 O(n log n)，但在已排序数组上可能退化。',
    ]);
    g.MATS.set('m3', { id: 'm3', name: '扫描版未识别', course: 'algo', kind: 'pdf', pages: 10, chars: 0 });
    blobs.set('m3', ['']);

    const sumAll = g.kbSummary();
    assert.equal(sumAll.total, 3);
    assert.equal(sumAll.searchable, 2);
    assert.equal(g.kbSummary(['algo']).inScope, 1);

    const res = await g.searchMaterialsKB('请问快速排序的时间复杂度为什么会退化', { courseIds: ['algo'], limit: 3 });
    assert.equal(res.searchableMats, 2);
    assert.ok(res.hits.length >= 2);
    assert.equal(res.hits[0].matId, 'm1', 'focused course material should rank first');
    assert.equal(res.hits[0].page, 2);
    assert.ok(res.hits[0].snippet.includes('快速排序'));

    const formatted = g.formatKBContext(res.hits);
    assert.ok(formatted.includes('《算法导论笔记》第 2 页'));
    assert.ok(formatted.includes('《通用速查表》第 1 段'));
  });

  it('caps total snippet size and limits pages per material for diversity', async () => {
    const { g, blobs } = makeAgentEnv();
    g.MATS.set('m1', { id: 'm1', name: '长讲义', course: 'c1', kind: 'pdf', pages: 4, chars: 4000 });
    const longPage = '前导填充文本。'.repeat(40) + '反向传播算法通过链式法则逐层计算梯度。' + '后续补充说明。'.repeat(40);
    blobs.set('m1', [longPage, longPage, longPage, longPage]);

    const res = await g.searchMaterialsKB('反向传播 链式法则', { limit: 4, maxTotalChars: 500, maxSnippetChars: 220 });
    assert.ok(res.hits.length <= 2, 'at most 2 pages per material');
    for (const h of res.hits) {
      assert.ok(h.snippet.length <= 222);
      assert.ok(h.snippet.includes('反向传播'));
    }
  });
});

describe('AgentGuard anti-abuse & simplicity guardrails', () => {
  it('blocks empty, overly long, rapid-fire cooldown, and rolling-window abuse', () => {
    const { g } = makeAgentEnv();
    g.AgentGuard.reset();
    const t0 = 1_700_000_000_000;

    assert.equal(g.AgentGuard.check('   ', t0).code, 'empty');
    assert.equal(g.AgentGuard.check('', t0, { hasAtt: true }).ok, true);

    const huge = '学习'.repeat(700);
    assert.equal(g.AgentGuard.check(huge, t0).code, 'too_long');

    assert.equal(g.AgentGuard.check('什么是间隔重复？', t0).ok, true);
    g.AgentGuard.record(t0);

    // 500ms later -> blocked by cooldown
    assert.equal(g.AgentGuard.check('再问一个', t0 + 500).code, 'cooldown');
    // regenerate bypasses cooldown
    assert.equal(g.AgentGuard.check('再问一个', t0 + 500, { regen: true }).ok, true);

    // Fill up rolling window (MAX_PER_WINDOW = 15)
    for (let i = 1; i < g.AgentGuard.MAX_PER_WINDOW; i++) {
      const ts = t0 + i * 3000;
      assert.equal(g.AgentGuard.check(`问题 ${i}`, ts).ok, true);
      g.AgentGuard.record(ts);
    }
    const blockedAt = t0 + g.AgentGuard.MAX_PER_WINDOW * 3000;
    assert.equal(g.AgentGuard.check('超频提问', blockedAt).code, 'rate_limit');

    // After rolling window expires, allowed again
    const afterWindow = t0 + g.AgentGuard.WINDOW_MS + 60_000;
    assert.equal(g.AgentGuard.check('过了一段时间再问', afterWindow).ok, true);
  });

  it('caps per-turn tool calls while allowing add_buttons to finish', async () => {
    const { g } = makeAgentEnv();
    let calls = 0, btnCalls = 0;
    const tools = g.AgentGuard.wrapTools([
      { name: 'search_knowledge_base', execute: async () => { calls++; return 'ok'; } },
      { name: 'add_buttons', execute: async () => { btnCalls++; return 'added'; } },
    ], 2);

    const search = tools[0];
    const btns = tools[1];
    assert.equal(await search.execute({}, {}), 'ok');
    assert.equal(await search.execute({}, {}), 'ok');
    const capped = await search.execute({}, {});
    assert.match(capped, /上限/);
    assert.equal(calls, 2);

    assert.equal(await btns.execute({}, {}), 'added');
    assert.equal(btnCalls, 1);
  });
});

describe('BgAgent silent background recorder sub-agent & kpRecords integration', () => {
  it('records Q&A transparently after answer, links KP, and surfaces in kpRecords()', async () => {
    const jsonCalls = [];
    const mockFn = {
      async json(prompt) {
        jsonCalls.push(prompt);
        return {
          study: true,
          kind: 'concept',
          topic: '间隔重复原理',
          confusion: '不清楚合意困难为什么提升记忆',
          sec: s1,
          kps: ['kp-sr'],
          prob: null,
        };
      },
    };
    const { g } = makeAgentEnv({
      AI: { A: mockFn, pick: () => ({ fn: mockFn }) },
    });
    const c = g.createCourse({
      title: '高效学习法',
      chapters: [{ title: '第一章', sections: [{ title: '1.1 间隔重复' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    g.saveItems(s1, [
      { id: 'kp-sr', t: 'kp', title: '间隔重复与合意困难', q: '拉长间隔提取记忆更牢' },
    ]);

    g.BgAgent.reset();
    let doneRec = null;
    const queued = g.BgAgent.enqueue({
      type: 'record_qa',
      chatId: 'chat-1',
      question: '为什么间隔重复里的合意困难反而记得更牢？',
      answer: '因为提取越费力，神经连接强化越显著。',
      courseIds: [c.id],
      t: Date.now(),
      onDone: rec => { doneRec = rec; },
    });
    assert.equal(queued, true);
    // Duplicate within dedup window is ignored
    const dup = g.BgAgent.enqueue({
      type: 'record_qa',
      chatId: 'chat-1',
      question: '为什么间隔重复里的合意困难反而记得更牢？',
      answer: '重复触发',
      courseIds: [c.id],
    });
    assert.equal(dup, false);

    await g.BgAgent.flush();
    assert.equal(jsonCalls.length, 1);
    assert.ok(jsonCalls[0].includes('主助手回答摘要'));
    assert.ok(doneRec, 'background recorder should persist ask record');
    assert.equal(doneRec.s, s1);
    assert.deepEqual(doneRec.kps, ['kp-sr']);
    assert.equal(g.askLive().length, 1);

    // KP record timeline reflects the silent AI Q&A record
    const rec = g.kpRecords(g.ITEMS.get('kp-sr'));
    assert.equal(rec.askCount, 1);
    assert.equal(rec.events.length, 1);
    assert.equal(rec.events[0].kind, 'ask');
    assert.equal(rec.events[0].label, 'AI 答疑');
    assert.ok(rec.events[0].title.includes('合意困难'));
  });

  it('skips background recording when askLog preference is disabled', async () => {
    let called = 0;
    const mockFn = { async json() { called++; return { study: true }; } };
    const { g } = makeAgentEnv({
      AI: { A: mockFn, pick: () => ({ fn: mockFn }) },
    });
    g.P().askLog = false;
    g.BgAgent.reset();
    const queued = g.BgAgent.enqueue({
      type: 'record_qa',
      question: '什么是二分查找？',
      answer: '在有序数组上每次折半。',
    });
    assert.equal(queued, false);
    await g.BgAgent.flush();
    assert.equal(called, 0);
  });

  it('ignores non-study chatter and swallows sub-agent errors silently', async () => {
    let mode = 'non-study';
    const mockFn = {
      async json() {
        if (mode === 'non-study') return { study: false };
        throw new Error('network error');
      },
    };
    const { g } = makeAgentEnv({
      AI: { A: mockFn, pick: () => ({ fn: mockFn }) },
    });
    g.BgAgent.reset();
    g.BgAgent.enqueue({ type: 'record_qa', question: '你好呀', answer: '请围绕学习提问。' });
    await g.BgAgent.flush();
    assert.equal(g.askLive().length, 0);

    mode = 'error';
    g.BgAgent.enqueue({ type: 'record_qa', question: '另一个学习问题', answer: '详细解答' });
    await assert.doesNotReject(() => g.BgAgent.flush());
    assert.equal(g.askLive().length, 0);
  });

  it('automatically syncs KP mastery to kpMeta when BgAgent extracts assess & statusNote from AI conversation or image upload', async () => {
    const mockFn = {
      async json() {
        return {
          study: true,
          kind: 'concept',
          topic: '遗忘曲线复述',
          confusion: '',
          assess: 'high',
          statusNote: '线下已学完，复述遗忘规律与节省法准确',
          sec: s1,
          kps: ['kp-ebb'],
          prob: null,
        };
      },
    };
    const { g } = makeAgentEnv({
      AI: { A: mockFn, pick: () => ({ fn: mockFn }) },
      attPayload: () => ({ images: ['blob:note'], text: '' }),
    });
    const c = g.createCourse({
      title: '学习的科学',
      chapters: [{ title: '第一章', sections: [{ title: '1.1 遗忘曲线' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    g.saveItems(s1, [
      { id: 'kp-ebb', t: 'kp', title: '艾宾浩斯与遗忘曲线', q: '先快后慢' },
    ]);

    g.BgAgent.reset();
    g.BgAgent.enqueue({
      type: 'record_qa',
      chatId: 'chat-img',
      question: '这是我拍的课堂笔记，帮我看看掌握得怎么样',
      answer: '笔记整理得很清晰，节省法公式也完全正确。',
      att: [{ k: 'img' }],
      courseIds: [c.id],
      t: Date.now(),
    });
    await g.BgAgent.flush();

    const kp = g.ITEMS.get('kp-ebb');
    const prog = g.kpProgress(kp);
    assert.ok(prog.pct >= 85, `expected high mastery pct, got ${prog.pct}`);
    assert.equal(prog.primarySrc, 'ai');
    const meta = g.getKpMeta('kp-ebb');
    assert.equal(meta.level, 'high');
    assert.equal(meta.by, 'ai');
    assert.equal(meta.tag, 'AI 识图诊断');
    assert.match(meta.note, /复述遗忘规律与节省法准确/);
  });

  it('uses explicit kpIds hint in BgAgent when AI omits kps during card Q&A', async () => {
    const mockFn = {
      async json() {
        return {
          study: true,
          kind: 'wrong',
          topic: '易混边界',
          confusion: '混淆了两个周期的计算公式',
          assess: 'low',
          statusNote: '提问反映对边界条件理解薄弱',
          sec: '',
          kps: [],
          prob: null,
        };
      },
    };
    const { g } = makeAgentEnv({
      AI: { A: mockFn, pick: () => ({ fn: mockFn }) },
    });
    const c = g.createCourse({
      title: '信号与系统',
      chapters: [{ title: '第一章', sections: [{ title: '1.1 傅里叶级数' }] }],
    });
    const s1 = c.chapters[0].sections[0].id;
    g.saveItems(s1, [
      { id: 'kp-fs', t: 'kp', title: '周期信号傅里叶级数', q: '基波周期' },
    ]);

    g.BgAgent.reset();
    g.BgAgent.enqueue({
      type: 'record_qa',
      question: '这里积分上下限为什么有时候写 0 到 T，有时候写 -T/2 到 T/2？',
      answer: '因为周期信号在任意连续一个周期上积分都相等。',
      courseIds: [c.id],
      kpIds: ['kp-fs'],
      t: Date.now(),
    });
    await g.BgAgent.flush();

    const meta = g.getKpMeta('kp-fs');
    assert.equal(meta.level, 'low');
    assert.equal(meta.by, 'ai');
    assert.match(meta.note, /边界条件理解薄弱/);
  });
});
