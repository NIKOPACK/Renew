/* ============ Agent 核心：资料知识库检索、防滥用护栏、后台无感记录子 Agent ============ */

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
    for (let i = 0; i + 2 <= run.length; i++) out.add(run.slice(i, i + 2));
  }
  return [...out].slice(0, 40);
}

function kbScoreText(tokens, rawQuery, text, title = '') {
  const content = String(text || '');
  if (!content.trim() || !tokens.length) return 0;
  const low = content.toLowerCase();
  const tLow = String(title || '').toLowerCase();
  let hits = 0, tf = 0, titleHits = 0;
  for (const tk of tokens) {
    let idx = low.indexOf(tk);
    if (idx >= 0) {
      hits++;
      let count = 0;
      while (idx >= 0 && count < 3) {
        count++;
        idx = low.indexOf(tk, idx + tk.length);
      }
      tf += count * (tk.length >= 3 ? 1.35 : 1);
    }
    if (tLow && tLow.includes(tk)) titleHits++;
  }
  if (!hits && !titleHits) return 0;
  const rawClean = String(rawQuery || '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  const exactBonus = rawClean.length >= 2 && rawClean.length <= 24 && low.includes(rawClean) ? 4 : 0;
  const coverage = hits / Math.min(tokens.length, 8);
  return tf + coverage * 3 + titleHits * 1.4 + exactBonus;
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
    // 每份资料最多取 2 页，保证多份资料时视角均衡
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
  MIN_INTERVAL_MS: 2000,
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
   * @param {{ regen?: boolean, hasAtt?: boolean }} [opts]
   */
  check(text, now = Date.now(), opts = {}) {
    const clean = String(text || '').trim();
    if (!clean && !opts.hasAtt) return { ok: false, code: 'empty', msg: '请输入学习问题' };
    if (clean.length > this.MAX_INPUT_CHARS) {
      return { ok: false, code: 'too_long', msg: `问题太长了，请精简到 ${this.MAX_INPUT_CHARS} 字以内再发送` };
    }
    const recent = this._prune(now);
    const last = recent[recent.length - 1] || 0;
    if (!opts.regen && last && now - last < this.MIN_INTERVAL_MS) {
      return { ok: false, code: 'cooldown', msg: '发得太快了，请稍等 2 秒再提问' };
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
        // add_buttons 是回复收尾的快捷跳转，不占查询预算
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

/* ---- 3. 后台无感记录子 Agent（先回答用户，再在后台异步解析并记录学习情况） ---- */
function bgRecordPrompt(question, answer, cands, hasImg) {
  const secLines = cands.map(x => {
    const kps = typeof secKps === 'function' ? secKps(x.s).slice(0, 6) : [];
    const kpHint = kps.length ? ' | 知识点：' + kps.map(k => `${k.id}:${(k.title || '').slice(0, 16)}`).join(', ') : '';
    return x.line + kpHint;
  }).join('\n');
  return `你是学习 App 的后台静默记录子 Agent。主助手已经回答完学生，现在请你根据问答内容（含用户复述、线下学习反馈或上传的笔记/作业），判断这是否属于有效学习交互，并将其归档到对应课程小节与知识点。
规则：
- 若只是问 App 怎么用、闲聊、或被拒绝的非学习请求，study 为 false。
- kind：concept 概念原理；problem 解题；wrong 错题分析；compare 概念辨析；memory 记忆方法；practice 要练习题。
- sec 必须从下方小节列表中选一个 id，没有明确匹配就留空，不要硬选。
- kps 为字符串数组，只填该小节下确实相关的知识点 id（最多 2 个），不确定就留空数组 []。
- confusion 用不超过 30 字概括学生具体卡点或薄弱点，看不出留空。
- assess：若从对话或上传内容能明显看出学生对该知识点的掌握情况，填 "low"（薄弱/做错/概念混淆）、"mid"（基本理解但有细节漏洞或刚学过）、"high"（复述准确/推导正确/掌握扎实）；若仅是普通检索无法判断掌握度，填 "none"。
- statusNote：当 assess 不为 "none" 时，用不超过 28 字写一句客观学情小结（如“已在线下学完，能复述核心步骤但边界条件易混”），否则留空。
- 若问题${hasImg ? '（或图片）' : ''}中包含完整题目，prob 填 {"stem","options","answer"}（原题未给答案则 answer 留空），否则 null。
只输出 JSON：{"study":true,"kind":"concept","topic":"不超过20字","confusion":"","assess":"none","statusNote":"","sec":"","kps":[],"prob":null}

小节与知识点列表：
${secLines || '（暂无课程小节）'}

学生提问：${String(question || '').slice(0, 1200) || '（见图片）'}
主助手回答摘要：${String(answer || '').slice(0, 600)}`;
}

const BgAgent = {
  MAX_QUEUE: 6,
  DEDUP_MS: 2 * 60 * 1000,
  queue: [],
  running: false,
  _recent: new Map(),
  _waiters: [],

  _key(task) {
    const cid = Array.isArray(task.courseIds) ? task.courseIds.join(',') : String(task.courseIds || '');
    return `${task.type}:${cid}:${String(task.question || '').trim().slice(0, 120)}`;
  },

  /** 重置状态（供测试使用） */
  reset() {
    this.queue = [];
    this.running = false;
    this._recent.clear();
    this._waiters = [];
  },

  /** 等待当前队列中的所有后台任务结束 */
  flush() {
    if (!this.running && !this.queue.length) return Promise.resolve();
    return new Promise(res => this._waiters.push(res));
  },

  /**
   * 投递后台记录任务：不阻塞主回答，无感静默执行
   * @param {{ type?: string, chatId?: string, question: string, answer?: string, courseIds?: string[], kpIds?: string[], att?: any[], t?: number, onDone?: (rec: any) => void }} task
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
    if (!this.running) setTimeout(() => this._drain(), 0);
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
    const picked = AI.pick ? AI.pick(pay.images.length > 0) : { fn: AI.A };
    const fn = picked?.fn;
    if (!fn || typeof fn.json !== 'function') return null;
    const primaryCid = Array.isArray(task.courseIds) ? (task.courseIds[0] || '') : (task.courseIds || '');
    const fullText = String(task.question || '') + (pay.text ? '\n' + pay.text.slice(0, 1200) : '');
    const cands = typeof askCandidates === 'function'
      ? askCandidates(fullText + '\n' + String(task.answer || '').slice(0, 300), primaryCid)
      : [];
    const j = await fn.json(
      bgRecordPrompt(fullText, task.answer || '', cands, pay.images.length > 0),
      { cache: false, ...(pay.images.length ? { images: pay.images } : {}) }
    );
    if (!j || j.study === false) return null;
    const sec = cands.some(x => x.s.id === j.sec) && typeof SECS !== 'undefined' ? SECS.get(j.sec) : null;
    const kind = typeof ASK_KIND !== 'undefined' && ASK_KIND[j.kind] ? j.kind : 'concept';
    const secKpList = sec && typeof secKps === 'function' ? secKps(sec) : [];
    const validKps = (Array.isArray(j.kps) ? j.kps : [])
      .map(String)
      .filter(id => typeof ITEMS !== 'undefined' && ITEMS.has(id) && ITEMS.get(id).t === 'kp')
      .slice(0, 2);
    const hintKps = (Array.isArray(task.kpIds) ? task.kpIds : [])
      .map(String)
      .filter(id => typeof ITEMS !== 'undefined' && ITEMS.has(id) && ITEMS.get(id).t === 'kp')
      .slice(0, 2);
    let kps = validKps.length ? validKps : hintKps;
    if (!kps.length && secKpList.length === 1) {
      kps = [secKpList[0].id];
    } else if (!kps.length && secKpList.length > 1) {
      const hay = `${task.question || ''} ${j.topic || ''} ${task.answer || ''}`.toLowerCase();
      const matched = secKpList.find(k => k.title && k.title.length >= 2 && hay.includes(k.title.toLowerCase()));
      if (matched) kps = [matched.id];
    }
    const prob = j.prob && typeof strv === 'function' && strv(j.prob.stem)
      ? {
          stem: strv(j.prob.stem).slice(0, 1500),
          options: (Array.isArray(j.prob.options) ? j.prob.options : []).map(strv).filter(Boolean).slice(0, 6),
          answer: strv(j.prob.answer).slice(0, 200),
        }
      : null;
    const rec = askAdd({
      id: newId('q'),
      t: task.t || Date.now(),
      src: 'chat',
      q: String(task.question || '').slice(0, 600),
      img: pay.images.length ? 1 : 0,
      c: sec?.course || primaryCid || '',
      s: sec?.id || '',
      kps,
      kind,
      topic: (typeof strv === 'function' ? strv(j.topic) : String(j.topic || '')).slice(0, 20),
      conf: (typeof strv === 'function' ? strv(j.confusion) : String(j.confusion || '')).slice(0, 40),
      ...(prob ? { prob } : {}),
      by: 'ai',
      cid: task.chatId || '',
    });
    const rawAssess = typeof j.assess === 'string' ? j.assess.trim().toLowerCase() : '';
    if (kps.length && ['low', 'weak', 'mid', 'high'].includes(rawAssess) && typeof recordKpStatus === 'function') {
      const level = rawAssess === 'weak' ? 'low' : rawAssess;
      const rawNote = typeof strv === 'function' ? strv(j.statusNote || j.confusion || j.topic) : String(j.statusNote || j.confusion || j.topic || '').trim();
      const tag = pay.images.length ? 'AI 识图诊断' : 'AI 对话评估';
      for (const kpId of kps) {
        recordKpStatus(kpId, { src: 'ai', level, tag, note: rawNote.slice(0, 56), t: rec.t });
      }
    }
    try { task.onDone?.(rec); } catch {}
    return rec;
  },
};
