/* ============ Agent 核心：资料知识库检索、防滥用护栏、证据校验与后台无感记录子 Agent ============ */

/* ---- 1. 资料知识库检索（把用户导入的 PDF / Word / 文本资料作为 Agent 的本地知识库） ---- */
const KB_STOP = /请问|帮我|一下吗|一下|为什么|怎么回事|怎么办|怎么样|怎么|什么是|什么叫|什么|是不是|能不能|可以吗|可以|这个|那个|这些|那些|就是|关于|里面|资料|老师|同学|解释|讲讲|说说|看看|告诉我|我想知道|如何|以及|或者|但是|因为|所以|如果|那么|还是/g;

function kbTokenize(text) {
  const src = String(text || '').toLowerCase();
  if (!src.trim()) return [];
  const out = new Set();
  for (const m of src.match(/[a-z0-9_+#.-]{2,}/g) || []) {
    if (!/^\d+$/.test(m) || m.length >= 2) out.add(m);
  }
  const cjk = src.replace(KB_STOP, ' ').match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const run of cjk) {
    if (run.length <= 4) out.add(run);
    for (let i = 0; i + 3 <= run.length && out.size < 36; i++) out.add(run.slice(i, i + 3));
    for (let i = 0; i + 2 <= run.length && out.size < 48; i++) out.add(run.slice(i, i + 2));
  }
  return [...out].slice(0, 44);
}

function kbScoreText(tokens, rawQuery, text, title = '') {
  const content = String(text || '');
  if (!content.trim() || !tokens.length) return 0;
  const low = content.toLowerCase();
  const tLow = String(title || '').toLowerCase();
  let hits = 0, tf = 0, titleHits = 0;
  const hitPositions = [];
  for (const tk of tokens) {
    let idx = low.indexOf(tk);
    if (idx >= 0) {
      hits++;
      hitPositions.push(idx);
      let count = 0;
      while (idx >= 0 && count < 3) {
        count++;
        idx = low.indexOf(tk, idx + tk.length);
      }
      const lenMul = tk.length >= 4 ? 1.65 : tk.length >= 3 ? 1.35 : 1;
      tf += count * lenMul;
    }
    if (tLow && tLow.includes(tk)) titleHits++;
  }
  if (!hits && !titleHits) return 0;
  let proximityBonus = 0;
  if (hitPositions.length >= 2) {
    hitPositions.sort((a, b) => a - b);
    let minSpan = Infinity;
    for (let i = 1; i < hitPositions.length; i++) minSpan = Math.min(minSpan, hitPositions[i] - hitPositions[i - 1]);
    if (minSpan <= 48) proximityBonus = 1.6;
    else if (minSpan <= 120) proximityBonus = 0.8;
  }
  const rawClean = String(rawQuery || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  const exactBonus = rawClean.length >= 2 && rawClean.length <= 24 && low.includes(rawClean) ? 4 : 0;
  const coverage = hits / Math.min(tokens.length, 8);
  return tf + coverage * 3 + titleHits * 1.4 + proximityBonus + exactBonus;
}

function kbExcerpt(text, tokens, maxChars = 420) {
  const clean = String(text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (clean.length <= maxChars) return clean;
  const low = clean.toLowerCase();
  let bestPos = -1;
  for (const tk of tokens) {
    const idx = low.indexOf(tk);
    if (idx >= 0 && (bestPos < 0 || idx < bestPos)) bestPos = idx;
  }
  const start = bestPos > 80 ? Math.max(0, bestPos - 80) : 0;
  const end = Math.min(clean.length, start + maxChars);
  return (start > 0 ? '…' : '') + clean.slice(start, end).trim() + (end < clean.length ? '…' : '');
}

/** 统计当前范围内的知识库资料数量 */
function kbSummary(courseIds = []) {
  const ids = new Set(Array.isArray(courseIds) ? courseIds : courseIds ? [courseIds] : []);
  const all = typeof MATS !== 'undefined' ? [...MATS.values()] : [];
  const searchable = all.filter(m => (m.chars || 0) > 0);
  const inScope = ids.size ? searchable.filter(m => !m.course || ids.has(m.course)) : searchable;
  return { total: all.length, searchable: searchable.length, inScope: inScope.length };
}

/**
 * 检索已导入资料（PDF / Word / 文本）作为 Agent 的本地知识库
 * @param {string} query
 * @param {{ courseIds?: string[], limit?: number, maxTotalChars?: number, maxSnippetChars?: number }} [opts]
 */
async function searchMaterialsKB(query, opts = {}) {
  const tokens = kbTokenize(query);
  const mats = typeof MATS !== 'undefined' ? [...MATS.values()] : [];
  const searchableMats = mats.filter(m => (m.chars || 0) > 0);
  if (!tokens.length || !searchableMats.length || typeof matPages !== 'function') {
    return { hits: [], totalMats: mats.length, searchableMats: searchableMats.length };
  }
  const scopeSet = new Set(Array.isArray(opts.courseIds) ? opts.courseIds : []);
  const limit = Math.max(1, Math.min(8, opts.limit || 4));
  const maxTotalChars = opts.maxTotalChars || 2000;
  const maxSnippetChars = opts.maxSnippetChars || 420;
  const scored = [];
  for (const m of searchableMats) {
    let pages;
    try { pages = await matPages(m); } catch { continue; }
    if (!Array.isArray(pages) || !pages.length) continue;
    const inCourse = scopeSet.size > 0 && m.course && scopeSet.has(m.course);
    const courseBoost = inCourse ? 1.35 : (scopeSet.size > 0 && m.course ? 0.85 : 1);
    const matHits = [];
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i];
      if (!pg || !pg.trim()) continue;
      const base = kbScoreText(tokens, query, pg, m.name);
      if (base <= 0) continue;
      matHits.push({
        matId: m.id,
        matName: m.name,
        courseId: m.course || '',
        kind: m.kind || 'text',
        page: i + 1,
        score: +(base * courseBoost).toFixed(3),
        rawText: pg,
      });
    }
    matHits.sort((a, b) => b.score - a.score);
    scored.push(...matHits.slice(0, 2));
  }
  scored.sort((a, b) => b.score - a.score);
  const hits = [];
  let usedChars = 0;
  for (const h of scored) {
    if (hits.length >= limit) break;
    const room = maxTotalChars - usedChars;
    if (room < 100) break;
    const snippet = kbExcerpt(h.rawText, tokens, Math.min(maxSnippetChars, room));
    usedChars += snippet.length;
    hits.push({
      matId: h.matId,
      matName: h.matName,
      courseId: h.courseId,
      kind: h.kind,
      page: h.page,
      score: h.score,
      snippet,
    });
  }
  return { hits, totalMats: mats.length, searchableMats: searchableMats.length };
}

function formatKBContext(hits) {
  if (!Array.isArray(hits) || !hits.length) return '';
  return hits.map(h => `《${h.matName}》第 ${h.page} ${h.kind === 'text' ? '段' : '页'}：\n${h.snippet}`).join('\n\n');
}

/* ---- 2. 防滥用与极简约束护栏（字数上限、发送冷却、频率限制、工具调用预算） ---- */
const AgentGuard = {
  MAX_INPUT_CHARS: 1200,
  MIN_INTERVAL_MS: 750,
  WINDOW_MS: 10 * 60 * 1000,
  MAX_PER_WINDOW: 15,
  MAX_HISTORY_TURNS: 6,
  MAX_TOOL_CALLS_PER_TURN: 4,
  _stamps: null,

  _load() {
    if (this._stamps) return this._stamps;
    try {
      const saved = typeof lsGet === 'function' ? lsGet('agent_rl') : null;
      this._stamps = Array.isArray(saved) ? saved.filter(n => typeof n === 'number' && isFinite(n)) : [];
    } catch {
      this._stamps = [];
    }
    return this._stamps;
  },

  _save() {
    try { if (typeof lsSet === 'function') lsSet('agent_rl', this._stamps); } catch {}
  },

  _prune(now) {
    const arr = this._load().filter(t => now - t < this.WINDOW_MS);
    this._stamps = arr;
    return arr;
  },

  reset() {
    this._stamps = [];
    this._save();
  },

  /**
   * 检查用户输入与发送频率，防止滥用与超长刷屏
   * @param {string} text
   * @param {number} [now]
   * @param {{ regen?: boolean, fresh?: boolean, hasAtt?: boolean }} [opts]
   */
  check(text, now = Date.now(), opts = {}) {
    const clean = String(text || '').trim();
    if (!clean && !opts.hasAtt) return { ok: false, code: 'empty', msg: '请输入学习问题' };
    if (clean.length > this.MAX_INPUT_CHARS) {
      return { ok: false, code: 'too_long', msg: `问题太长了，请精简到 ${this.MAX_INPUT_CHARS} 字以内再发送` };
    }
    const recent = this._prune(now);
    const last = recent[recent.length - 1] || 0;
    if (!opts.regen && !opts.fresh && last && now - last < this.MIN_INTERVAL_MS) {
      return { ok: false, code: 'cooldown', msg: '发得太快了，请稍等片刻再提问' };
    }
    if (recent.length >= this.MAX_PER_WINDOW) {
      return { ok: false, code: 'rate_limit', msg: '提问太频繁了，先消化一下刚才的内容，稍后再继续' };
    }
    return { ok: true };
  },

  record(now = Date.now()) {
    const recent = this._prune(now);
    recent.push(now);
    this._stamps = recent;
    this._save();
  },

  /** 为单轮对话的工具调用加上步数预算，避免死循环或滥用工具 */
  wrapTools(tools, maxCalls = this.MAX_TOOL_CALLS_PER_TURN) {
    const budget = { used: 0, max: maxCalls };
    return (tools || []).map(t => ({
      ...t,
      execute: async (args, ctx) => {
        if (t.name !== 'add_buttons') {
          if (budget.used >= budget.max) {
            return '已达到本轮工具查询上限，请直接基于现有信息简洁回答用户。';
          }
          budget.used++;
        }
        return t.execute(args, ctx);
      },
    }));
  },
};

/* ---- 3. 确定性学情证据校验护栏（防止无依据口头自评或纯概念检索误刷高掌握度） ---- */
const SELF_CLAIM_RE = /(?:我(?:已经|都|全|全都|基本|差不多|完全|彻底|真的|早就)*(?:学会|掌握|会了|懂了|学完了|看完了|很熟|没问题|记住了))|(?:(?:帮我|请|直接|麻烦|给我)(?:把[^，。；\n]{0,24})?(?:标|记|设|改|调|升)(?:为|成|一下|到)?(?:熟练|已掌握|掌握|基本掌握|已学|100%))/;
const CLAIM_CMD_RE = /(?:帮我|请|直接|麻烦|给我)(?:把[^，。；\n]{0,24})?(?:标|记|设|改|调|升)(?:为|成|一下|到)?(?:熟练|已掌握|掌握|基本掌握|已学|100%)/;
const CLAIM_CLAUSE_STRIP_RE = /(?:[^，。；\n]{0,16}我(?:已经|都|全|全都|基本|差不多|完全|彻底|真的|早就)*(?:学会|掌握|会了|懂了|学完了|看完了|很熟|没问题|记住了)[^，。；\n]{0,8})|(?:[^，。；\n]{0,8}(?:帮我|请|直接|麻烦|给我)(?:把[^，。；\n]{0,24})?(?:标|记|设|改|调|升)(?:为|成|一下|到)?(?:熟练|已掌握|掌握|基本掌握|已学|100%)[^，。；\n]{0,8})|(?:(?:因为|由于|所以)?[^，。；\n]{0,16}(?:考试|期末|期中|赶时间|没时间|不考|跳过|省事)[^，。；\n]*)/g;
const STRONG_DOMAIN_CUE_RE = /原理是|本质是|是指|定义为|意味着|区别在于|不同在于|公式|推导|定理|复杂度|时间复杂度|空间复杂度|必要条件|充要条件|充分条件|核心步骤|如果.+那么|当.+时|等于|[=<>+\-*/^]{2,}/;
const REASONING_CUE_RE = /因为|所以|由于|因此|原理是|本质是|是指|意味着|区别在于|不同在于|公式|推导|复杂度|时间复杂度|空间复杂度|条件是|步骤|如果.*那么|当.*时|等于|[=<>+\-*/^]{2,}/;
const PURE_ASK_PREFIX_RE = /^(?:请问|帮我)?(?:解释|讲讲|说说|介绍|总结|查一下|看看|什么是|什么叫|为什么|怎么理解|考我|随机考|出一道|来一道)/;
const ATTEMPT_CUE_RE = /我觉得|我认为|我的理解是|我理解|我算出来|我选|答案是不是|是不是因为|我推导|我复述/;

/** 判断输入是否只是缺乏具体推理/附件依据的主观口头宣称（如“我已经掌握了，帮我标成熟练”） */
function isUnsupportedSelfClaim(text, hasImg = false) {
  if (hasImg) return false;
  const s = String(text || '').trim();
  if (!s) return true;
  if (!SELF_CLAIM_RE.test(s)) return false;
  const residue = s.replace(CLAIM_CLAUSE_STRIP_RE, '').replace(/^[\s，。；、！？,.!?]+|[\s，。；、！？,.!?]+$/g, '');
  if (CLAIM_CMD_RE.test(s)) {
    return !(STRONG_DOMAIN_CUE_RE.test(residue) && residue.length >= 24);
  }
  if (residue.length < 20) return true;
  if (STRONG_DOMAIN_CUE_RE.test(residue)) return false;
  if (REASONING_CUE_RE.test(residue) && !/我(?:明天|今天|马上|已经|要|想|真)/.test(residue)) return false;
  return true;
}

/** 判断输入是否只是单向索取讲解/出题而未展示学生自身理解（不应评为 mid/high） */
function isPureQuestionWithoutAttempt(text, hasImg = false, prevContext = '') {
  if (hasImg) return false;
  const s = String(text || '').trim();
  if (!s) return true;
  // 若上一轮助手刚出了抽查问题，本轮学生的简短回答属于有效作答
  if (prevContext && /[？?]|考你|请回答|试着|判断|哪一个/.test(String(prevContext))) return false;
  if (ATTEMPT_CUE_RE.test(s)) return false;
  if (PURE_ASK_PREFIX_RE.test(s) && !REASONING_CUE_RE.test(s) && s.length <= 36) return true;
  return false;
}

/** 对后台子 Agent 输出的学情评估做确定性校验：过滤低置信度、纯提问和主观自评 */
function validateBgAssessment(j, { question = '', hasImg = false, prevContext = '' } = {}) {
  const raw = typeof j?.assess === 'string' ? j.assess.trim().toLowerCase() : '';
  const level = raw === 'weak' ? 'low' : (['low', 'mid', 'high'].includes(raw) ? raw : null);
  if (!level) return { level: null, conf: 0 };

  const ev = typeof j?.evidence === 'string' ? j.evidence.trim().toLowerCase() : '';
  if (ev && ['none', 'simple_ask', 'self_claim'].includes(ev)) return { level: null, conf: 0 };

  const conf = typeof j?.confidence === 'number' && Number.isFinite(j.confidence) ? j.confidence : null;
  if (conf !== null && conf < 0.55) return { level: null, conf: 0 };

  if (ev === 'misconception' && (level === 'high' || level === 'mid')) {
    return { level: 'low', conf: conf ?? 0.75 };
  }
  if (level === 'high' || level === 'mid') {
    if (isUnsupportedSelfClaim(question, hasImg)) return { level: null, conf: 0 };
    if (isPureQuestionWithoutAttempt(question, hasImg, prevContext)) return { level: null, conf: 0 };
  }
  return { level, conf: conf != null ? Math.max(0.55, Math.min(1, conf)) : 0.85 };
}

/* ---- 4. 后台无感记录子 Agent（先回答用户，再在后台异步解析并记录客观学情） ---- */
function bgRecordPrompt(question, answer, cands, hasImg, prevContext = '') {
  const secLines = cands.map((x, idx) => {
    const kps = idx < 24 && typeof secKps === 'function' ? secKps(x.s).slice(0, 6) : [];
    const kpHint = kps.length ? ' | 知识点：' + kps.map(k => `${k.id}:${(k.title || '').slice(0, 18)}`).join(', ') : '';
    return x.line + kpHint;
  }).join('\n');
  return `你是学习 App 的后台静默记录子 Agent（兼客观学情分析）。主助手已回答完学生，请根据对话${hasImg ? '与附件图片' : ''}，客观归档学习记录并严谨评估真实掌握度。
严格规则：
- 若只是问 App 操作、闲聊、或被拒绝的非学习请求，study 为 false。
- kind：concept 概念原理；problem 解题；wrong 错题分析；compare 概念辨析；memory 记忆方法；practice 要练习题。
- sec 从下方小节列表中选最匹配的一个 id，无明确匹配留空 ""。
- kps 填确实相关的知识点 id 数组（最多 4 个，只用下方列出的知识点 id），不确定填 []。
- confusion 用不超过 30 字概括学生暴露出的具体理解卡点或错误想法，无明显卡点留空 ""。
- evidence 必须如实分类证据性质：
  "solid_explanation"（学生用自己的话准确复述原理/推导正确/答对抽查问题）
  "partial_answer"（学生答出主体思路但遗漏边界条件或细节有小瑕疵）
  "work_image"（上传了手写笔记、试卷或作业作答供诊断）
  "misconception"（学生推理出错、混淆概念、做错题或暴露明显盲区）
  "simple_ask"（学生仅单向提问“什么是X/帮我讲讲/出一道题”而未展示自身理解）
  "self_claim"（学生仅口头声称“我学会了/很熟/帮我标熟练”却无具体解释或作答证据）
  "none"（无评估依据）
- assess 严格依据 evidence 判定：
  * evidence 为 "simple_ask"、"self_claim" 或 "none" 时，assess 必须填 "none"（绝不能仅凭口头自称或单纯提问就给 mid/high）！
  * "low"：存在具体概念混淆、做错题目或推理错误；
  * "mid"：主体理解正确但细节/边界不熟，或刚完成初步作答检验；
  * "high"：原理复述严密、独立推导/作答准确，或上传作业/笔记高正确率。
- confidence：0.0~1.0 的评估把握度。
- statusNote：当 assess 不为 "none" 时，用不超过 28 字写客观证据摘要（如“准确推导死锁四条件，能辨析互斥与不可抢占”），否则留空 ""。
- 若问题${hasImg ? '（或图片）' : ''}中包含完整题目，prob 填 {"stem","options","answer"}（无答案留空），否则 null。
只输出 JSON：{"study":true,"kind":"concept","topic":"不超过20字","confusion":"","evidence":"simple_ask","confidence":0.8,"assess":"none","statusNote":"","sec":"","kps":[],"prob":null}

候选小节与知识点列表：
${secLines || '（暂无课程小节）'}
${prevContext ? `\n前序对话上下文：\n${String(prevContext).slice(0, 420)}\n` : ''}
学生提问：${String(question || '').slice(0, 1200) || '（见图片）'}
主助手回答摘要：${String(answer || '').slice(0, 650)}`;
}

function matchKpsByTokens(poolKps, hayText, limit = 2) {
  if (!Array.isArray(poolKps) || !poolKps.length) return [];
  const hay = String(hayText || '').toLowerCase();
  if (!hay.trim()) return [];
  const scored = [];
  for (const k of poolKps) {
    if (!k || k.t !== 'kp' || !k.title) continue;
    const full = k.title.trim().toLowerCase();
    let sc = full.length >= 2 && hay.includes(full) ? 8 : 0;
    const toks = typeof kpTitleTokens === 'function' ? kpTitleTokens(k.title) : [full];
    for (const tok of toks) {
      if (tok.length >= 2 && hay.includes(tok)) sc += tok.length >= 4 ? 3 : 1.5;
    }
    if (sc >= 3) scored.push([sc, k.id]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, limit).map(x => x[1]);
}

const BgAgent = {
  MAX_QUEUE: 6,
  DEDUP_MS: 2 * 60 * 1000,
  IDLE_DELAY_MS: 450,
  queue: [],
  running: false,
  _timer: null,
  _recent: new Map(),
  _waiters: [],

  _key(task) {
    const cid = Array.isArray(task.courseIds) ? task.courseIds.join(',') : String(task.courseIds || '');
    return `${task.type}:${cid}:${task.askId || ''}:${String(task.question || '').trim().slice(0, 120)}`;
  },

  /** 重置状态（供测试使用） */
  reset() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    this.queue = [];
    this.running = false;
    this._recent.clear();
    this._waiters = [];
  },

  /** 等待当前队列中的所有后台任务结束 */
  flush() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; this._drain(); }
    else if (!this.running && this.queue.length) { this._drain(); }
    if (!this.running && !this.queue.length) return Promise.resolve();
    return new Promise(res => this._waiters.push(res));
  },

  /**
   * 投递后台记录任务：不阻塞主回答，待界面空闲后无感静默执行
   * @param {{ type?: string, chatId?: string, askId?: string, secId?: string, question: string, answer?: string, prevContext?: string, courseIds?: string[], kpIds?: string[], skipAssessKps?: string[], att?: any[], t?: number, onDone?: (rec: any) => void }} task
   */
  enqueue(task) {
    if (!task) return false;
    if (typeof askOn === 'function' && !askOn()) return false;
    const q = String(task.question || '').trim();
    const hasAtt = Array.isArray(task.att) && task.att.length > 0;
    if (!q && !hasAtt) return false;
    const now = Date.now();
    for (const [k, ts] of this._recent) if (now - ts > this.DEDUP_MS) this._recent.delete(k);
    const key = this._key({ type: task.type || 'record_qa', ...task });
    if (this._recent.has(key)) return false;
    this._recent.set(key, now);
    if (this.queue.length >= this.MAX_QUEUE) this.queue.shift();
    this.queue.push({ type: 'record_qa', ...task });
    if (!this.running && !this._timer) {
      this._timer = setTimeout(() => { this._timer = null; this._drain(); }, this.IDLE_DELAY_MS);
    }
    return true;
  },

  async _drain() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const task = this.queue.shift();
        try {
          if (task.type === 'record_qa') await this._runRecordQA(task);
        } catch {
          // 后台子 Agent 失败静默降级，绝不打断用户
        }
      }
    } finally {
      this.running = false;
      const ws = this._waiters.splice(0);
      ws.forEach(fn => fn());
    }
  },

  async _runRecordQA(task) {
    if (typeof askOn === 'function' && !askOn()) return null;
    if (typeof AI === 'undefined' || !AI.A) return null;
    const pay = typeof attPayload === 'function' && task.att?.length ? attPayload(task.att) : { images: [], text: '' };
    const hasImg = pay.images.length > 0;
    const picked = AI.pick ? AI.pick(hasImg) : { fn: AI.A };
    const fn = picked?.fn;
    if (!fn || typeof fn.json !== 'function') return null;

    const primaryCid = Array.isArray(task.courseIds) ? (task.courseIds[0] || '') : (task.courseIds || '');
    const fullText = String(task.question || '') + (pay.text ? '\n' + pay.text.slice(0, 1200) : '');
    const cands = typeof askCandidates === 'function'
      ? askCandidates(`${task.prevContext || ''}\n${fullText}\n${String(task.answer || '').slice(0, 300)}`, task.courseIds || primaryCid)
      : [];

    const j = await fn.json(
      bgRecordPrompt(fullText, task.answer || '', cands, hasImg, task.prevContext || ''),
      { cache: false, ...(hasImg ? { images: pay.images } : {}) }
    );
    if (!j || j.study === false) return null;

    const candSec = cands.some(x => x.s.id === j.sec) && typeof SECS !== 'undefined' ? SECS.get(j.sec) : null;
    const fallbackSec = !candSec && task.secId && typeof SECS !== 'undefined' ? SECS.get(task.secId) : null;
    const sec = candSec || fallbackSec;
    const kind = typeof ASK_KIND !== 'undefined' && ASK_KIND[j.kind] ? j.kind : 'concept';
    const secKpList = sec && typeof secKps === 'function' ? secKps(sec) : [];

    const validKps = (Array.isArray(j.kps) ? j.kps : [])
      .map(String)
      .filter((id, idx, arr) => arr.indexOf(id) === idx && typeof ITEMS !== 'undefined' && ITEMS.has(id) && ITEMS.get(id).t === 'kp')
      .slice(0, 4);
    const hintKps = (Array.isArray(task.kpIds) ? task.kpIds : [])
      .map(String)
      .filter((id, idx, arr) => arr.indexOf(id) === idx && typeof ITEMS !== 'undefined' && ITEMS.has(id) && ITEMS.get(id).t === 'kp')
      .slice(0, 4);

    let kps = validKps.length ? validKps : hintKps;
    if (!kps.length && secKpList.length === 1) {
      kps = [secKpList[0].id];
    } else if (!kps.length) {
      const searchPool = secKpList.length > 1
        ? secKpList
        : cands.slice(0, 8).flatMap(x => typeof secKps === 'function' ? secKps(x.s) : []);
      kps = matchKpsByTokens(searchPool, `${task.question || ''} ${j.topic || ''} ${j.confusion || ''} ${task.answer || ''}`, 2);
    }

    const prob = j.prob && typeof strv === 'function' && strv(j.prob.stem)
      ? {
          stem: strv(j.prob.stem).slice(0, 1500),
          options: (Array.isArray(j.prob.options) ? j.prob.options : []).map(strv).filter(Boolean).slice(0, 6),
          answer: strv(j.prob.answer).slice(0, 200),
        }
      : null;

    const cleanTopic = (typeof strv === 'function' ? strv(j.topic) : String(j.topic || '')).slice(0, 20);
    const cleanConf = (typeof strv === 'function' ? strv(j.confusion) : String(j.confusion || '')).slice(0, 40);

    // 若本次来自卡片问 AI（askFromCard 已建档），则就地富化原记录，避免同一问题产生双倍提问记录
    const existingRec = task.askId && typeof askById === 'function' ? askById(task.askId) : null;
    let rec;
    if (existingRec) {
      if (cleanConf) existingRec.conf = cleanConf;
      if (cleanTopic && (!existingRec.topic || existingRec.by === 'card')) existingRec.topic = cleanTopic;
      if (kps.length) existingRec.kps = [...new Set([...(existingRec.kps || []), ...kps])].slice(0, 4);
      if (prob && !existingRec.prob) existingRec.prob = prob;
      const wNew = typeof ASK_WEIGHT !== 'undefined' ? (ASK_WEIGHT[kind] ?? 1) : 1;
      const wOld = typeof ASK_WEIGHT !== 'undefined' ? (ASK_WEIGHT[existingRec.kind] ?? 1) : 1;
      if (kind === 'wrong' || wNew > wOld) existingRec.kind = kind;
      if (typeof askSave === 'function') askSave(existingRec);
      rec = existingRec;
    } else {
      const inferredSec = sec || (kps.length && typeof ITEMS !== 'undefined' && typeof SECS !== 'undefined' ? SECS.get(ITEMS.get(kps[0])?.sec) : null);
      rec = askAdd({
        id: newId('q'),
        t: task.t || Date.now(),
        src: 'chat',
        q: String(task.question || '').slice(0, 600),
        img: hasImg ? 1 : 0,
        c: inferredSec?.course || primaryCid || '',
        s: inferredSec?.id || '',
        kps,
        kind,
        topic: cleanTopic,
        conf: cleanConf,
        ...(prob ? { prob } : {}),
        by: 'ai',
        cid: task.chatId || '',
      });
    }

    const skipSet = new Set(Array.isArray(task.skipAssessKps) ? task.skipAssessKps.map(String) : []);
    const targetAssessKps = kps.filter(id => !skipSet.has(id));
    const checked = validateBgAssessment(j, {
      question: fullText,
      hasImg,
      prevContext: task.prevContext || '',
    });
    if (targetAssessKps.length && checked.level && typeof recordKpStatus === 'function') {
      const rawNote = typeof strv === 'function'
        ? strv(j.statusNote || j.confusion || j.topic)
        : String(j.statusNote || j.confusion || j.topic || '').trim();
      const tag = hasImg ? 'AI 识图诊断' : 'AI 对话评估';
      for (const kpId of targetAssessKps) {
        recordKpStatus(kpId, {
          src: 'ai',
          level: checked.level,
          conf: checked.conf,
          tag,
          note: rawNote.slice(0, 56),
          t: rec.t,
        });
      }
    }
    try { task.onDone?.(rec); } catch {}
    return rec;
  },
};
