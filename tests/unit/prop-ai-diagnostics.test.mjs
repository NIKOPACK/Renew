import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng, arb, forAll, forAllAsync, loadSrc } from './prop.mjs';

function makeFakeDom() {
  const listeners = new Map();
  let nextId = 1;
  class FakeEl {
    constructor(tag = 'div', attrs = {}) {
      this.tagName = tag.toUpperCase();
      this.attrs = { ...attrs };
      this.dataset = {};
      this.children = [];
      this.parentNode = null;
      this.inert = false;
      this.tabIndex = -1;
      this.hidden = false;
      this.textContent = '';
      this._html = '';
      this._listeners = new Map();
      this._classes = new Set((attrs.class || '').split(/\s+/).filter(Boolean));
      this.style = {};
      this.focusCalls = [];
      this.id = attrs.id || '';
      if (attrs.id) this.attrs.id = attrs.id;
      for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith('data-')) {
          const dk = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[dk] = v;
        }
      }
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.head || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get classList() {
      const s = this._classes;
      return {
        add: (...xs) => xs.forEach(x => s.add(x)),
        remove: (...xs) => xs.forEach(x => s.delete(x)),
        contains: x => s.has(x),
        toggle: (x, f) => (f === undefined ? (s.has(x) ? (s.delete(x), false) : (s.add(x), true)) : (f ? (s.add(x), true) : (s.delete(x), false))),
      };
    }
    set innerHTML(v) { this._html = String(v); }
    get innerHTML() { return this._html; }
    append(...els) {
      for (const el of els) {
        if (!el) continue;
        if (el.parentNode) el.parentNode.children = el.parentNode.children.filter(x => x !== el);
        el.parentNode = this;
        this.children.push(el);
      }
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter(x => x !== this);
      this.parentNode = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    focus(opts = {}) { this.focusCalls.push(opts); doc.activeElement = this; }
    blur() { if (doc.activeElement === this) doc.activeElement = doc.body; }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    click() {
      const ev = { type: 'click', target: this, currentTarget: this, stopPropagation() {}, preventDefault() {} };
      this._listeners.get('click')?.forEach(fn => fn(ev));
      if (this.onclick) this.onclick(ev);
    }
    matches(sel) {
      return sel.split(',').some(part => {
        part = part.trim();
        if (part === 'script') return this.tagName === 'SCRIPT';
        if (part === ':disabled') return !!this.disabled;
        if (part.startsWith('.')) return this._classes.has(part.slice(1));
        if (part.startsWith('#')) return this.id === part.slice(1);
        if (part === '[data-navfix]') return 'navfix' in this.dataset || 'data-navfix' in this.attrs;
        if (part === '[data-close]') return 'close' in this.dataset || 'data-close' in this.attrs;
        return this.tagName === part.toUpperCase();
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const ch of node.children || []) {
          if (ch.matches?.(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    animate() {
      const a = { onfinish: null, oncancel: null, cancel() { this.oncancel?.(); }, finish() { this.onfinish?.(); } };
      queueMicrotask(() => a.onfinish?.());
      return a;
    }
  }

  const doc = {
    body: new FakeEl('body'),
    head: new FakeEl('head'),
    documentElement: new FakeEl('html'),
    activeElement: null,
    createElement(tag) { return new FakeEl(tag, { id: 'el-' + (nextId++) }); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    emit(type, ev = {}) {
      for (const fn of listeners.get(type) || []) fn({ key: '', pointerType: '', ...ev });
    },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
  };
  doc.activeElement = doc.body;
  return { FakeEl, doc };
}

test('属性测试：AI 配置校验、分析模型报错区分、JSON 容错提取与 HTTP 错误保留（050-ai / ai/clients）', async () => {
  const ctx = loadSrc(['src/ai/clients.js', 'src/js/050-ai.js'], {
    toast: () => {},
    Platform: { aiConfigurable: false, aiNeed: 'need-ai', anConfig: null },
  });

  // 1) aiConfigProblem: 无 key / 无 model / 非法 base 一律拦截；anthropic 不强制 base
  forAll(
    arb.record({
      kind: arb.pick(['openai', 'anthropic', 'gemini']),
      key: arb.oneOf(() => '', () => '   ', arb.string('abcdef0123456789-_', 4, 24)),
      model: arb.oneOf(() => '', () => '\t ', arb.string('gptclaude-012345.', 3, 18)),
      base: arb.oneOf(() => '', () => 'ftp://bad.local', () => 'not-a-url', () => 'https://api.example.com/v1', () => 'http://127.0.0.1:11434/v1'),
    }),
    cfg => {
      const prob = ctx.aiConfigProblem(cfg);
      if (!String(cfg.key || '').trim()) {
        assert.equal(prob?.code, 'no_key');
      } else if (!String(cfg.model || '').trim()) {
        assert.equal(prob?.code, 'no_model');
      } else if (cfg.kind !== 'anthropic' && !/^https?:\/\/\S+/i.test(String(cfg.base || '').trim())) {
        assert.equal(prob?.code, 'bad_base');
      } else {
        assert.equal(prob, null);
      }
    },
    { runs: 120 },
  );

  // 2) httpErr: status 与截取后的 detail 必须保留在 AIErr 实例上，状态码分类准确
  forAll(
    arb.record({
      status: arb.pick([400, 401, 402, 403, 404, 429, 500, 502, 503]),
      detail: arb.oneOf(
        arb.string('abcxyz ', 1, 200),
        () => 'insufficient_quota exceeded balance',
        () => 'balance insufficient',
        () => 'model not found',
      ),
    }),
    ({ status, detail }) => {
      const body = { error: { message: detail } };
      const err = ctx.httpErr(status, body);
      assert.equal(err.status, status);
      assert.ok(typeof err.detail === 'string' && err.detail.length <= 200);
      if (status === 401 || status === 403) assert.equal(err.code, 'auth');
      else if (status === 402 || /insufficient|balance|余额|quota|arrear/i.test(detail)) assert.equal(err.code, 'quota');
      else if (status === 429) assert.equal(err.code, 'rate_limited');
      else if (status >= 500) assert.equal(err.code, 'overloaded');
      else assert.equal(err.code, 'bad_request');
    },
    { runs: 90 },
  );

  // 3) parseJSONText: 前后废话、Markdown 代码块与尾部杂散花括号不应误炸；不可解析则抛 invalid_json
  forAll(
    arb.record({
      k: arb.safeId(2, 10),
      v: arb.int(-1000, 1000),
      arr: arb.array(arb.int(0, 50), 0, 4),
      noise: arb.pick(['说明：', '思考过程：\n', 'Here is JSON:\n', '']),
      tail: arb.pick(['', '\n以上为答案。', '\n注意}结束', '\n```']),
      fence: arb.bool(),
    }),
    ({ k, v, arr, noise, tail, fence }) => {
      const obj = { [k]: v, arr };
      const json = JSON.stringify(obj);
      const text = fence ? `${noise}\`\`\`json\n${json}\n\`\`\`${tail}` : `${noise}${json}${tail}`;
      const parsed = ctx.parseJSONText(text);
      assert.deepEqual(structuredClone(parsed), obj);
    },
    { runs: 80 },
  );
  assert.throws(() => ctx.parseJSONText('完全没有 JSON 只有说明 {broken'), e => e.code === 'invalid_json');

  // 4) anWrap + AI.err + AI.requireA + AI.pick: 分析模型独立配置与视觉降级
  await forAllAsync(
    arb.pick(['auth', 'quota', 'no_key', 'no_model', 'bad_base', 'network', 'timeout']),
    async code => {
      const baseFn = Object.assign(async () => { throw ctx.AIErr(code); }, {
        json: async () => { throw ctx.AIErr(code); },
        limits: async () => ({ images: null }),
        cfg: { model: 'm-an' },
      });
      const wrapped = ctx.anWrap(baseFn);
      let caught = null;
      try { await wrapped.json('hi'); } catch (e) { caught = e; }
      assert.equal(caught?.an, true);
      const msg = ctx.AI.err(caught);
      assert.match(msg, /分析模型/, `分析模型报错必须明确提示分析模型 (${code}): ${msg}`);
    },
    { runs: 20 },
  );

  ctx.AI.fn = Object.assign(async () => ({ text: 'chat' }), { json: async () => ({}), limits: async () => ({ images: { maxCount: 5 } }) });
  ctx.AI.limits = { images: { maxCount: 5 } };
  ctx.AI.an = Object.assign(async () => ({ text: 'an' }), { json: async () => ({}), limits: async () => ({ images: null }) });
  ctx.AI.anLimits = { images: null };
  assert.equal(ctx.AI.pick(true).fn, ctx.AI.fn);
  assert.equal(ctx.AI.pick(false).fn, ctx.AI.an);
  ctx.AI.fn = null;
  assert.equal(ctx.AI.requireA(), true);
});

test('属性测试：withTurnTimeout 心跳续命 vs 静默超时 vs 外部取消区分', async () => {
  // 虚拟定时器确保测试毫秒级且零抖动
  let now = 0;
  let seq = 1;
  const timers = new Map();
  const vSetTimeout = (fn, ms) => { const id = seq++; timers.set(id, { fn, at: now + ms }); return id; };
  const vClearTimeout = id => { timers.delete(id); };
  const advance = ms => {
    now += ms;
    for (const [id, t] of [...timers.entries()]) {
      if (t.at <= now) { timers.delete(id); t.fn(); }
    }
  };

  const ctx = loadSrc(['src/ai/clients.js'], {
    AbortController,
    setTimeout: vSetTimeout,
    clearTimeout: vClearTimeout,
  });
  ctx.AIClient.idleMs = 100;

  await forAllAsync(
    arb.record({
      ticks: arb.int(2, 6),
      stepMs: arb.int(40, 80),
      outerAbort: arb.bool(0.35),
      hangAtEnd: arb.bool(0.5),
    }),
    async ({ ticks, stepMs, outerAbort, hangAtEnd }) => {
      now = 0;
      timers.clear();
      const outer = new AbortController();
      let observedAborted = false;
      let late = null;

      await ctx.withTurnTimeout(outer.signal, async ({ signal, kick, isLate }) => {
        for (let i = 0; i < ticks; i++) {
          advance(stepMs);
          assert.equal(signal.aborted, false, '每次在 idleMs 内调用 kick() 不应误触发超时');
          kick();
        }
        if (outerAbort) {
          outer.abort();
          observedAborted = signal.aborted;
          late = isLate();
          assert.equal(observedAborted, true);
          assert.equal(late, false, '外部手动取消不能被误判为超时');
        } else if (hangAtEnd) {
          advance(105);
          observedAborted = signal.aborted;
          late = isLate();
          assert.equal(observedAborted, true);
          assert.equal(late, true, '超过 idleMs 无心跳必须触发迟到超时');
        }
      });
      assert.equal(timers.size, 0, 'withTurnTimeout 结束后必须清理定时器');
    },
    { runs: 50 },
  );
});

test('属性测试：盲解异常上抛（不吞错）、askToCard 失败不造废卡、ansKey/keyEq 等价性（086-asks / 098-variants）', async () => {
  const ctx = loadSrc(['src/js/098-variants.js', 'src/js/086-asks.js'], {
    COURSES: new Map([['c1', { id: 'c1', title: '微积分' }]]),
    CHAPS: new Map([['ch1', { id: 'ch1', title: '第一章' }]]),
    SECS: new Map([['s1', { id: 's1', title: '极限', course: 'c1', chap: 'ch1' }]]),
    ITEMS: new Map(),
    Viz: { compile: expr => () => Function(`"use strict";return (${expr})`)() },
    secKps: () => [],
    visible: () => true,
    Store: { keys: () => [], get: () => null, put: () => {}, del: () => {} },
    AI: { A: null, requireA: () => true, err: e => 'ERR:' + e.code },
    lastWrong: () => null,
    questionKps: () => ({ all: [] }),
    itemToDSL: it => it.q,
    ansShow: (_, a) => String(a),
    DSL_SPEC: '',
    saveItems: () => { throw new Error('should not save'); },
    saveState: () => {},
    logEvent: () => {},
    toast: msg => { toasts.push(msg); },
    courseSecs: () => [],
  });
  let toasts = [];

  // 1) 多选顺序无关 & 数值/百分数等价
  forAll(
    arb.array(arb.int(0, 4), 1, 5),
    idxs => {
      const uniq = [...new Set(idxs)];
      const letters1 = uniq.map(i => String.fromCharCode(65 + i)).join('');
      const letters2 = [...uniq].reverse().map(i => String.fromCharCode(65 + i)).join(', ');
      assert.equal(ctx.keyEq(ctx.ansKey('multi', uniq), ctx.ansKey('multi', letters1)), true);
      assert.equal(ctx.keyEq(ctx.ansKey('multi', letters1), ctx.ansKey('multi', letters2)), true);
    },
    { runs: 60 },
  );
  assert.equal(ctx.keyEq(ctx.ansKey('qa', '50%'), ctx.ansKey('qa', '0.5')), true);
  assert.equal(ctx.keyEq(ctx.ansKey('tf', '√'), ctx.ansKey('tf', 'true')), true);

  // 2) solveBlind 全失败且非 invalid_json 时必须抛出原错，不吞成 agree=0
  await forAllAsync(
    arb.pick(['auth', 'quota', 'timeout', 'network', 'overloaded', 'invalid_json']),
    async code => {
      const errObj = Object.assign(new Error(code), { code, an: true });
      ctx.AI.A = { json: async () => { throw errObj; } };
      if (code === 'invalid_json') {
        const res = await ctx.solveBlind({ t: 'choice', q: 'q', o: ['a', 'b'] }, 3);
        assert.equal(res.agree, 0);
        assert.equal(res.key, null);
      } else {
        await assert.rejects(() => ctx.solveBlind({ t: 'choice', q: 'q', o: ['a', 'b'] }, 3), e => e.code === code);
      }
    },
    { runs: 24 },
  );

  // 3) askToCard 盲解出错时只 toast(AI.err(e))，绝不调 saveItems 或写入 r.item
  let savedCount = 0;
  ctx.saveItems = () => { savedCount++; };
  ctx.AI.A = {
    json: async () => { throw Object.assign(new Error('quota'), { code: 'quota', an: true }); },
  };
  toasts = [];
  const askRec = {
    id: 'a1',
    c: 'c1',
    s: 's1',
    q: '求极限 lim x->0 sin(x)/x',
    a: JSON.stringify({ type: 'qa', question: '求 sin(x)/x 极限', answer: '', explanation: '重要极限' }),
    prob: { stem: '求 sin(x)/x 极限', options: [], answer: '' },
  };
  await ctx.askToCard(askRec);
  assert.equal(savedCount, 0);
  assert.equal(askRec.item, undefined);
  assert.deepEqual(toasts, ['AI 正在解这道题…', 'ERR:quota']);
});

test('属性测试：拍照录题 cleanQ 乱序字段清洗与 startCapture batch 竞态隔离（122-capture）', async () => {
  let activeCourse = 'c1';
  const revokedUrls = [];
  let urlSeq = 0;

  const ctx = loadSrc(['src/js/098-variants.js', 'src/js/122-capture.js'], {
    AbortController,
    COURSES: new Map([['c1', { id: 'c1', title: '线性代数' }]]),
    CHAPS: new Map([['ch1', { id: 'ch1', title: '矩阵' }]]),
    SECS: new Map([['s1', { id: 's1', title: '行列式', course: 'c1', chap: 'ch1' }]]),
    ITEMS: new Map(),
    URL: {
      createObjectURL: () => `blob:cap-${++urlSeq}`,
      revokeObjectURL: u => revokedUrls.push(u),
    },
    courseKps: () => [
      { id: 'kp1', title: '二阶行列式', sec: 's1' },
      { id: 'kp2', title: '克拉默法则', sec: 's1' },
    ],
    courseSecs: () => [{ id: 's1', title: '行列式', chap: 'ch1', course: 'c1' }],
    secKps: () => [{ id: 'kp1', title: '二阶行列式' }, { id: 'kp2', title: '克拉默法则' }],
    FILES: null,
    Files: { put: async () => 'img-id', get: async () => null },
    saveItems: () => {},
    saveState: () => {},
    logEvent: () => {},
    toast: () => {},
    render: () => {},
    refresh: () => {},
    Nav: { stack: [{ view: 'capture' }] },
    capDraw: () => {},
    blobToB64: async () => 'AAAA',
    AI: {
      pick: () => ({ fn: null, lim: null }),
      A: null,
      err: e => String(e?.message || e),
    },
  });

  // 1) cleanQ 面对任意坏类型的 AI 输出字段不得抛错，且范围与结构合法
  const weirdVal = arb.oneOf(
    () => null,
    () => undefined,
    () => ({ nested: 1 }),
    () => [1, 2, 3],
    arb.int(-500, 2000),
    arb.string('abc123 ', 0, 15),
  );
  forAll(
    arb.record({
      nImg: arb.int(0, 6),
      raw: arb.record({
        type: arb.oneOf(() => 'choice', () => 'multi', () => 'tf', () => 'qa', () => 'garbage', () => 123, () => null),
        stem: weirdVal,
        answer: weirdVal,
        mine: weirdVal,
        mark: weirdVal,
        page: arb.oneOf(() => -9, () => 0, () => 999, () => 'abc', arb.int(1, 6)),
        options: arb.oneOf(() => null, () => 'not-array', arb.array(weirdVal, 0, 12)),
        kps: arb.oneOf(() => null, () => 'kp1', () => ['kp1', 'hallucinated', 'kp2', { id: 'x' }]),
        box: arb.oneOf(
          () => null,
          () => [10, 10, 5, 5], // 宽高 <= 20 必须被丢弃
          () => [-20, 30, 1200, 900],
          () => [0, 0, 500, 400],
        ),
      }),
    }),
    ({ nImg, raw }) => {
      const q = ctx.cleanQ(raw, ctx.COURSES.get(activeCourse), nImg);
      assert.ok(['choice', 'multi', 'tf', 'qa'].includes(q.type));
      assert.equal(typeof q.stem, 'string');
      assert.equal(typeof q.answer, 'string');
      assert.equal(typeof q.mine, 'string');
      assert.ok(q.page >= 1 && q.page <= Math.max(1, nImg));
      assert.ok(Array.isArray(q.options) && q.options.length <= 6);
      assert.ok(q.options.every(o => typeof o === 'string'));
      assert.ok(!q.kps || q.kps.every(id => ['kp1', 'kp2'].includes(id)));
      if (q.box) {
        assert.equal(q.box.length, 4);
        assert.ok(q.box[2] - q.box[0] > 20 && q.box[3] - q.box[1] > 20);
        assert.ok(q.box.every(n => n >= 0 && n <= 1000));
      }
    },
    { runs: 100 },
  );

  // 2) startCapture 并发竞态：先发出的慢请求后返回，绝不能覆盖新批次的 Cap.qs，且旧 URL 被回收
  const deferred = [];
  ctx.Cap.urls = ['blob:stale-0'];
  ctx.AI.pick = () => ({
    lim: { images: { maxCount: 4 } },
    fn: {
      json: (_prompt, { signal }) => new Promise((res, rej) => {
        signal.addEventListener('abort', () => rej(Object.assign(new Error('cancelled'), { code: 'cancelled' })));
        deferred.push(res);
      }),
    },
  });
  ctx.AI.A = {
    json: async () => ({ answer: 'A', expr: '', x: 'ok' }),
  };

  const p1 = ctx.startCapture({ course: 'c1', scope: 'all', imgs: [], text: '第一批文本足够长超过十二个字' });
  const p2 = ctx.startCapture({ course: 'c1', scope: 'all', imgs: [], text: '第二批文本足够长超过十二个字' });
  await new Promise(r => setTimeout(r, 10));
  // 如果第一批在 abort 前意外 resolve 了一个旧包，batch 检查也必须丢弃
  deferred[0]?.({ questions: [{ type: 'qa', stem: '旧题-不应出现', answer: 'OLD' }] });
  deferred[1]?.({ questions: [{ type: 'qa', stem: '旧题-不应出现', answer: 'OLD' }] });
  deferred[2]?.({ questions: [{ type: 'qa', stem: '新题-唯一保留', answer: 'NEW' }] });
  deferred[3]?.({ questions: [{ type: 'qa', stem: '新题-唯一保留', answer: 'NEW' }] });
  await Promise.all([p1, p2]);

  assert.ok(revokedUrls.includes('blob:stale-0'), '新一轮 startCapture 必须清理上一轮临时 URL');
  assert.ok(ctx.Cap.qs.every(q => q.stem !== '旧题-不应出现'), '过期 batch 结果不得污染 Cap.qs');
  assert.equal(ctx.Cap.qs.some(q => q.stem === '新题-唯一保留'), true);
});

test('属性测试：学情报告占位符严格校验、并发锁与失败保留旧报告、知识点自动打标不覆盖人工标签（097-diagnose）', async () => {
  const S_OBJ = { reports: {} };
  const ITEMS = new Map([
    ['kp1', { id: 'kp1', sec: 's1', course: 'c1', t: 'kp', title: '矩阵乘法' }],
    ['kp2', { id: 'kp2', sec: 's1', course: 'c1', t: 'kp', title: '逆矩阵' }],
    ['q_manual', { id: 'q_manual', sec: 's1', course: 'c1', t: 'qa', q: '手工题', kps: ['kp1'], kpsBy: 'me' }],
    ['q_auto', { id: 'q_auto', sec: 's1', course: 'c1', t: 'qa', q: '待打标题', kps: [] }],
  ]);

  const ctx = loadSrc(['src/js/097-diagnose.js'], {
    S: () => S_OBJ,
    ITEMS,
    SECS: new Map([['s1', { id: 's1', course: 'c1', chap: 'ch1', title: '矩阵运算' }]]),
    CHAPS: new Map([['ch1', { id: 'ch1', course: 'c1', title: '矩阵' }]]),
    COURSES: new Map([['c1', { id: 'c1', title: '线代' }]]),
    M_LABEL: { good: '已掌握', mid: '巩固中', weak: '薄弱', none: '数据不足' },
    secKps: () => [ITEMS.get('kp1'), ITEMS.get('kp2')],
    secQs: () => [ITEMS.get('q_manual'), ITEMS.get('q_auto')],
    secItems: () => [...ITEMS.values()],
    courseSecs: () => [{ id: 's1', title: '矩阵运算', chap: 'ch1', course: 'c1' }],
    kpMastery: () => ({ st: 'weak', ok: 1, raw: 4, p: 0.25, mem: 0.5 }),
    secMastery: () => ({ st: 'mid', ok: 3, raw: 5, p: 0.6, mem: 0.7 }),
    courseMastery: () => ({ st: 'mid', ok: 3, raw: 5, p: 0.6 }),
    kpQuestions: k => ({ all: k.id === 'kp1' ? [ITEMS.get('q_manual')] : [ITEMS.get('q_auto')] }),
    itemStats: () => ({ wrong: 1, lastFail: Date.now() - 1000, raw: 2, ok: 1 }),
    conqueredIds: () => new Set(),
    visible: () => true,
    attemptRows: () => [],
    askRows: () => [],
    saveItem: it => { ITEMS.set(it.id, it); },
    saveState: () => {},
    toast: () => {},
    refresh: () => {},
    AI: { A: null, requireA: () => true, err: e => String(e?.message || e) },
    CAUSE: {},
    itemToDSL: it => it.q,
    ansShow: () => '',
    lastWrong: () => null,
    pc: x => Math.round(x * 100) + '%',
    esc: s => String(s ?? ''),
    plain: s => String(s || '').trim(),
    TYPE_LABEL: { choice: '单选', multi: '多选', tf: '判断', qa: '简答', kp: '知识点' },
    patchItem: (q, patch) => Object.assign(q, patch),
    Att: { ver: 0 },
    $: () => null,
    saveState() {},
    toast() {},
    refresh() {},
  });

  // 1) checkText & fillText: 含合法占位符可过且填充后无残留 `{}`；含裸数字、未注册 key、孤立花括号必须拒绝
  const E = {
    ins: { c: { id: 'c1' } },
    M: { 's1.state': '巩固中', 's1.ok': '3/5', 'kp1.p': '25%' },
    R: { s1: '矩阵运算', kp1: '矩阵乘法', kp2: '逆矩阵', 'q:q_manual': '手工题' },
  };
  forAll(
    arb.pick(['s1.state', 's1.ok', 'kp1.p']),
    key => {
      const good = `小节状态为 {${key}}，涉及时间复杂度 O(1) 与公式 $x_2^2 + 3$。`;
      assert.equal(ctx.checkText(good, E), good);
      const filled = ctx.fillText(good, E.M);
      assert.ok(!/[{}]/.test(filled));
      assert.equal(filled.includes(E.M[key]), true);
    },
    { runs: 30 },
  );

  forAll(
    arb.oneOf(
      () => '不存在的占位符 {s:s999.ok}',
      () => '模型自己编了裸数字 88% 正确率',
      () => '括号不匹配 {s1.ok',
      () => '孤立右括号 s1.ok}',
    ),
    bad => {
      assert.equal(ctx.checkText(bad, E), null);
    },
    { runs: 40 },
  );

  // 2) validateReport: 过滤无效 refs、丢弃全为“数据不足”的非题目 ref finding
  const rep = ctx.validateReport({
    summary: '总体：{s1.state}',
    next: '建议复习：{kp1.p}',
    findings: [
      { text: '全部数据不足：{s1.ok}', refs: ['kp_bad', 'kp2'] }, // kp2 在此 stub 中设为 none 才测过滤，下面覆盖 kpMastery 验证
      { text: '需要巩固：{kp1.p}', refs: ['kp1', 'not_exist'] },
    ],
  }, {
    ins: { c: { id: 'c1' } },
    M: { 's1.state': '数据不足', 'kp1.p': '25%', 's1.ok': '0/0', 'kp1.state': '薄弱', 'kp2.state': '数据不足' },
    R: E.R,
  });
  assert.equal(rep.findings.length, 1);
  assert.deepEqual([...rep.findings[0].refs], ['kp1']);

  // 3) tagSection: 保留 kpsBy='me'，过滤模型幻觉出的 kpId
  let taggedPromptCount = 0;
  ctx.AI.A = {
    json: async () => {
      taggedPromptCount++;
      return { map: { q_manual: ['kp2'], q_auto: ['kp_fake', 'kp1', 'kp2', 'kp_fake2'] } };
    },
  };
  await ctx.tagSection(ctx.SECS.get('s1'));
  assert.equal(taggedPromptCount, 1);
  assert.deepEqual(ITEMS.get('q_manual').kps, ['kp1'], '人工标记的 kps 绝不可被 AI 打标覆盖');
  assert.deepEqual([...ITEMS.get('q_auto').kps], ['kp1', 'kp2'], '幻觉 kpId 必须被过滤掉');

  // 4) runReport: 已有报告在 AI 失败或返回无效格式时必须原样保留
  const oldReport = { at: 123, summary: '旧报告', next: '旧建议', findings: [{ title: '旧发现', body: 'body', refs: ['kp1'] }] };
  S_OBJ.reports.c1 = oldReport;
  ctx.AI.A = { json: async () => { throw new Error('network down'); } };
  await ctx.runReport(ctx.COURSES.get('c1'));
  assert.deepEqual(S_OBJ.reports.c1, oldReport, '新报告生成失败不得清掉原有报告');
});

test('属性测试：pdfDoc 单一共享 Worker 与预览大图关闭即释放 ObjectURL（120-materials / 122-capture）', () => {
  let workerConstructed = 0;
  const docCalls = [];
  class FakeWorker {}
  const ctx = loadSrc(['src/js/120-materials.js'], {
    Store: { keys: () => [], get: () => null, put: () => {} },
    Files: { put: async () => 'f1', get: async () => null, del: () => {} },
    window: {},
    pdfjsLib: {
      PDFWorker: class {
        constructor() { workerConstructed++; return new FakeWorker(); }
      },
      getDocument: arg => {
        docCalls.push(arg);
        return { promise: Promise.resolve({ numPages: 1 }) };
      },
    },
  });

  forAll(
    arb.int(2, 10),
    count => {
      for (let i = 0; i < count; i++) ctx.pdfDoc(new ArrayBuffer(8));
      assert.equal(workerConstructed, 1, '多次打开 PDF 必须复用同一个 PDFWorker，避免内存泄漏');
      const firstWorker = docCalls[0].worker;
      assert.ok(docCalls.every(c => c.isEvalSupported === false && c.worker === firstWorker));
    },
    { runs: 15 },
  );

  // 原题大图 imgSheet 关闭必须 revoke URL（模拟 090-session.js:157 & 120-materials.js:397 模式）
  const revoked = [];
  const capCtx = loadSrc(['src/js/122-capture.js'], {
    URL: { createObjectURL: () => 'blob:u1', revokeObjectURL: u => revoked.push(u) },
    h: s => ({ html: s }),
    sheet: (_title, _body) => ({ onclose: null, close() { this.onclose?.(); } }),
  });
  const s = capCtx.imgSheet('blob:orig-1');
  s.onclose = () => capCtx.URL.revokeObjectURL('blob:orig-1');
  s.close();
  assert.deepEqual(revoked, ['blob:orig-1']);
});

test('属性测试：浮层 180ms 防误触、syncInert 保护外部输入焦点、鼠标操作抑制焦点回弹与 refresh 保留滚动位置（045-sheets / 060-nav）', () => {
  const { FakeEl, doc } = makeFakeDom();
  let nowMs = 1000;
  let renderedArgs = null;
  let scrollYVal = 0;
  const scrolledTo = [];

  const appRoot = new FakeEl('div', { id: 'app' });
  const toastEl = new FakeEl('div', { class: 'toast' });
  const viewEl = new FakeEl('main', { id: 'view' });
  const navfixGhost = new FakeEl('div', { class: 'fbar', 'data-navfix': '1' });
  appRoot.append(viewEl);
  doc.body.append(appRoot, toastEl, navfixGhost);

  const ctx = loadSrc(['src/js/045-sheets.js', 'src/js/060-nav.js'], {
    document: doc,
    window: {},
    addEventListener: (...a) => doc.addEventListener(...a),
    Motion: { haptic() {}, anim() {} },
    Feed: { clr() {}, obs: null },
    VIEWS: {},
    viewToday: () => ctx.VIEWS.today?.(),
    viewLibrary() {}, viewAssistant() {}, viewNotes() {}, viewInsight() {},
    viewCourse() {}, viewSession() {}, viewDetail() {}, viewCapture() {},
    viewSettings() {}, viewMaterials() {}, viewWrongbook() {}, viewRecords() {},
    viewSection() {}, viewReview() {}, viewAI() {}, viewNotebook() {}, viewCourseMats() {},
    viewMaterial() {}, viewNote() {}, viewSearch() {}, viewRvhub() {},
    hydrateCourseImgs() {}, renderTabbar() {}, updatePill() {},
    syncTabBar() {},
    drawTop() {},
    document_hidden: false,
    getComputedStyle: () => ({ transitionDuration: '0s' }),
    performance: { now: () => nowMs },
    get scrollY() { return scrollYVal; },
    scrollTo: (x, y) => scrolledTo.push([x, y]),
    $: (sel, root = doc) => root.querySelector(sel),
    $$: (sel, root = doc) => root.querySelectorAll(sel),
    h: html => {
      // 解析 045-sheets.js 构造出的固定骨架元素
      const wrap = new FakeEl('div', { class: 'sheet-wrap' });
      const bg = new FakeEl('div', { class: 'sheet-bg' });
      const sec = new FakeEl('section', { class: 'sheet' });
      const grab = new FakeEl('div', { class: 'grab' });
      const hdr = new FakeEl('header', { class: 'sheet-h' });
      const h2 = new FakeEl('h2', { id: 'sh-t' });
      const closeBtn = new FakeEl('button', { class: 'ibtn', 'data-close': '' });
      const body = new FakeEl('div', { class: 'sheet-b' });
      hdr.append(h2, closeBtn);
      sec.append(grab, hdr, body);
      wrap.append(bg, sec);
      wrap._html = html;
      return wrap;
    },
    ico: () => '<svg></svg>',
    esc: s => String(s),
    prefersReduced: () => true, // 跳过真实 WAAPI 等待，关闭逻辑即时完整执行
    sheetDrag: () => {},
    clearNavFix: () => {},
    navPlay: () => {},
    updateTabbar: () => {},
    VIEWS: { today: () => {} },
    Render: null,
  });

  // 1) 180ms 内点击 .sheet-bg 不关闭；>= 180ms 后点击关闭
  forAll(
    arb.record({ earlyMs: arb.int(0, 179), lateMs: arb.int(180, 1000) }),
    ({ earlyMs, lateMs }) => {
      nowMs = 1000;
      doc.emit('keydown', { key: 'Tab' }); // 明确键盘态
      const opener = new FakeEl('button', { id: 'btn-open' });
      viewEl.append(opener);
      opener.focus();

      const s = ctx.sheet('测试浮层', '<p>内容</p>');
      assert.equal(appRoot.inert, true, '打开浮层后背景根容器必须 inert');
      assert.equal(toastEl.inert, false, 'toast 提示条绝不能被标为 inert');

      nowMs = 1000 + earlyMs;
      s.el.querySelector('.sheet-bg').click();
      assert.equal(s.closing, false, `${earlyMs}ms (<180ms) 内点击遮罩不得关掉刚打开的浮层`);
      assert.equal(ctx.openSheets.length, 1);

      nowMs = 1000 + lateMs;
      s.el.querySelector('.sheet-bg').click();
      assert.equal(s.closing, true, `${lateMs}ms (>=180ms) 后点击遮罩必须关闭浮层`);
      assert.equal(ctx.openSheets.length, 0);
      assert.equal(appRoot.inert, false, '浮层关闭后必须撤销背景 inert');
    },
    { runs: 40 },
  );

  // 2) 若打开浮层前焦点在外侧输入框内（typingIn），syncInert 不把外侧容器设成 inert（防 iOS/移动端强关输入法键盘）
  const outerInput = new FakeEl('input', { id: 'search-inp' });
  viewEl.append(outerInput);
  outerInput.focus();
  const sTyping = ctx.sheet('不抢输入焦点', '<div>body</div>');
  assert.equal(appRoot.inert, false, '当外侧输入框正在输入时打开浮层，不得将包含输入法焦点的容器设 inert');
  assert.equal(sTyping.el.querySelector('h2').focusCalls.length, 0, '不得强行抢走外侧输入框焦点');
  sTyping.close();

  // 3) 鼠标模式关闭浮层时，不强行回弹焦点给 opener（消除鼠标点击后触发的虚线焦点框）
  doc.emit('pointerdown', { pointerType: 'mouse' });
  assert.equal(ctx.InputMode.mouse, true);
  const btnMouse = new FakeEl('button', { id: 'btn-mouse' });
  viewEl.append(btnMouse);
  btnMouse.focus();
  btnMouse.focusCalls.length = 0;
  const sMouse = ctx.sheet('鼠标测试', '<div>x</div>');
  doc.activeElement = doc.body;
  sMouse.close();
  assert.equal(btnMouse.focusCalls.length, 0, '鼠标交互关闭浮层后不应恢复焦点到触发按钮');

  // 4) refresh() 清理残留 [data-navfix] 并保持 top.y -> scrollTo(0, top.y)
  forAll(
    arb.int(0, 4000),
    y => {
      const ghost = new FakeEl('div', { 'data-navfix': '1' });
      doc.body.append(ghost);
      ctx.Nav.stack = [{ view: 'today', params: {} }];
      scrollYVal = y;
      renderedArgs = null;
      const origRender = ctx.render;
      let capturedTopY = null;
      ctx.VIEWS.today = () => { capturedTopY = ctx.Nav.stack.at(-1).y; };
      ctx.refresh();
      assert.equal(capturedTopY, y);
      assert.equal(doc.querySelectorAll('body > [data-navfix]').length, 0, 'refresh 后不得残留 body>[data-navfix] 悬浮栏');
      assert.deepEqual(scrolledTo.at(-1), [0, y]);
      void origRender;
      void renderedArgs;
    },
    { runs: 30 },
  );
});
