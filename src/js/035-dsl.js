/* ============ 卡片文本格式解析 ============ */
const TYPES = ['kp', 'choice', 'multi', 'tf', 'qa', 'cloze', 'think'];
const TYPE_LABEL = { kp: '知识点', choice: '单选题', multi: '多选题', tf: '判断题', qa: '问答题', cloze: '填空题', think: '思考题' };
/* 与 scripts/build_content.py 一致的 UTF-8 DJB2 哈希，保证同一卡片双端生成相同稳定 id */
function h36(s) {
  let h = 5381;
  for (const b of new TextEncoder().encode(String(s))) h = (Math.imul(h, 33) ^ b) >>> 0;
  return h.toString(36);
}
function stableCardId(sid, it, used) {
  const key = sid + it.t + (it.title || String(it.q || '').split('\n')[0]);
  const base = `${sid}-${h36(key)}`;
  let id = base, n = 2;
  while (used.has(id)) id = base + n++;
  used.add(id);
  return id;
}
/* 课程 v3：显式 @id 只在整课导入时作为主键。粘贴片段或 AI 回复仍分配新 ID，
   避免在当前小节覆盖已有卡片。旧的 {#alias} 始终只是引用别名。 */
const KP_KINDS = { concept: '概念', formula: '公式', algorithm: '算法', mechanism: '机制', contrast: '对比', theorem: '定理', structure: '结构' };
const QUESTION_LEVELS = { L1: '记忆', L2: '理解', L3: '应用', L4: '分析', L5: '综合' };
const CARD_ATTR = /^@(id|type|difficulty|minutes|objective|source|level|requires|related)(?:\s+(.*))?$/i;
const cardKey = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && !(id in Object.prototype) ? id : '';
const cardRefs = xs => Array.isArray(xs) ? [...new Set(xs.filter(x => typeof x === 'string' && x.trim() && !/[\r\n]/.test(x)).map(x => x.trim()))] : [];
// 课程包导入与课内质量检查共用同一套答案规则。录入时待确认的问答题保留 unk 标记。
function auditAnswer(it) {
  switch (it.t) {
    case 'tf': return typeof it.a === 'boolean';
    case 'qa': return it.unk && it.a == null || typeof it.a === 'string' && (!!it.unk || !!it.a.trim());
    case 'think': return it.a == null || typeof it.a === 'string';
    case 'cloze': return /\{\{[\s\S]+?\}\}/.test(it.q);
    case 'choice': case 'multi': {
      const idx = it.t === 'choice' ? [it.a] : it.a;
      return Array.isArray(it.o) && it.o.length >= 2 && Array.isArray(idx) && idx.length > 0 &&
        new Set(idx).size === idx.length && idx.every(i => Number.isInteger(i) && i >= 0 && i < it.o.length);
    }
    default: return true;
  }
}
function cardAttributes(t, lines) {
  /** @type {CardTeachingMeta} */
  const meta = {};
  const attrs = {}, errors = [];
  const kp = t === 'kp';
  for (const [, name, raw] of lines) {
    const key = name.toLowerCase(), v = (raw || '').trim();
    if (key === 'id' && cardKey(v) && !attrs._sourceId) attrs._sourceId = v;
    else if (key === 'type' && kp && Object.hasOwn(KP_KINDS, v)) meta.type = v;
    else if (key === 'difficulty' && /^[1-5]$/.test(v)) meta.difficulty = +v;
    else if (key === 'minutes' && /^[1-9][0-9]{0,3}$/.test(v) && +v <= 1440) meta.estimatedMinutes = +v;
    else if (key === 'source' && v) meta.source = v;
    else if (key === 'level' && !kp && Object.hasOwn(QUESTION_LEVELS, v)) meta.level = v;
    else if (key === 'objective' && kp && v) (meta.objectives ||= []).push(v);
    else if (kp && (key === 'requires' || key === 'related') && cardRefs(v.split(/[|｜]/)).length) {
      attrs[key] = cardRefs([...(attrs[key] || []), ...v.split(/[|｜]/)]);
    } else errors.push(`@${key} 无效或不适用于此卡片：${v}`);
  }
  if (Object.keys(meta).length) attrs.meta = meta;
  return { attrs, errors };
}
function cardMetaLines(it) {
  const m = it.meta || {}, out = [];
  for (const [key, value] of [['type', m.type], ['difficulty', m.difficulty], ['minutes', m.estimatedMinutes], ['level', m.level], ['source', m.source]]) {
    if (value != null && ['string', 'number'].includes(typeof value) && !/[\r\n]/.test(value)) out.push(`@${key} ${value}`);
  }
  for (const goal of cardRefs(m.objectives)) out.push('@objective ' + goal);
  return out;
}
function courseFormatVersion(c, fallback = 2) {
  return c.chapters?.some(ch => ch.sections?.some(s => s.items?.some(it => it?.meta || it?.requires?.length || it?.related?.length || it?._sourceId || it?.unresolved))) ? 3 : fallback;
}
const normKpRef = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
function buildKpIndex(kps) {
  const byId = new Map(), byAlias = new Map(), byTitle = new Map();
  const add = (m, k, id) => { if (k) m.set(k, m.has(k) && m.get(k) !== id ? null : id); };
  for (const k of kps || []) {
    if (!k || k.t !== 'kp') continue;
    add(byId, k.id, k.id);
    add(byId, k._sourceId, k.id);
    add(byAlias, normKpRef(k._kpAlias), k.id);
    add(byTitle, normKpRef(k.title), k.id);
  }
  // 重名且无法消歧时返回 null；不应把作答记录随意归给第一张卡。
  return (ref, local = null) => {
    const r = String(ref || '').trim(), n = normKpRef(r);
    if (byId.has(r)) return byId.get(r);
    if (byAlias.has(n)) return byAlias.get(n);
    const match = local?.(r);
    return match === undefined ? byTitle.get(n) : match;
  };
}
function resolveKpRefs(items, extraKps = [], courseLookup = null, localLookup = null) {
  const localKps = items.filter(it => it.t === 'kp');
  const lookupLocal = localLookup || buildKpIndex(localKps);
  const lookupAll = courseLookup || (extraKps.length ? buildKpIndex([...localKps, ...extraKps]) : lookupLocal);
  const unresolved = [];
  let lastKp = null;
  for (const it of items) {
    if (it.t === 'kp') lastKp = it;
    else if (it._inline && lastKp && !it._kpRefs?.length && !it.kps?.length) it.kps = [lastKp.id];
    for (const key of it.t === 'kp' ? ['requires', 'related'] : ['kps']) {
      const refs = key === 'kps' ? it._kpRefs : it[key];
      if (!refs?.length) continue;
      const ids = new Set();
      for (const ref of refs) {
        const id = lookupAll(ref, lookupLocal);
        if (id) ids.add(id);
        else {
          unresolved.push({ item: it, ref, key });
          ((it.unresolved ||= {})[key] ||= []).push(ref);
        }
      }
      if (ids.size) it[key] = [...ids]; else delete it[key];
    }
    delete it._kpAlias; delete it._kpRefs; delete it._inline;
  }
  return { unresolved };
}
function parseDSL(text, sid, tag = 'g', opts = {}) {
  const src = String(text).replace(/\r/g, '').replace(/^\s*```[a-z]*\n([\s\S]*)\n```\s*$/i, '$1');
  const items = [], errors = []; let cur = null, prMode = false, sawPr = false, outerFence = false; const stamp = Date.now().toString(36);
  const close = () => {
    outerFence = false;
    if (!cur) return; let mode = 'body', fence = false;
    const attributes = [], body = [], opts = [], expl = [], steps = [], second = [], kpRefs = []; let ans = null;
    for (const ln of cur.lines) {
      if (/^\s*```/.test(ln)) fence = !fence;
      const attr = !fence && CARD_ATTR.exec(ln);
      if (attr) { attributes.push(attr); continue; }
      const km = !fence && cur.t !== 'kp' && /^@kp\s+(.+)$/i.exec(ln);
      if (km) {
        for (const r of km[1].split(/[|｜]/)) { const x = r.trim(); if (x && !kpRefs.includes(x)) kpRefs.push(x); }
        continue;
      }
      if (mode === 'expl') { expl.push(ln); continue; }
      if (!fence && ln.startsWith('??')) { mode = 'expl'; const r = ln.slice(2).trim(); if (r) expl.push(r); continue; }
      if ((cur.t === 'qa' || cur.t === 'kp') && !fence && ln.trim() === '---' && mode === 'body') { mode = 'second'; continue; }
      if (mode === 'second') { second.push(ln); continue; }
      const m = !fence && /^([A-F])[.．、]\s*(.*)$/.exec(ln);
      if ((cur.t === 'choice' || cur.t === 'multi') && m) { opts.push(m[2]); continue; }
      if (!fence && (ln.startsWith('= ') || ln === '=')) { ans = ln.slice(1).trim(); continue; }
      if (cur.t === 'think' && !fence && ln.startsWith('>>')) { steps.push(ln.slice(2).trim()); continue; }
      if (ans != null && cur.t === 'think') { ans += '\n' + ln; continue; }
      body.push(ln);
    }
    const parsed = cardAttributes(cur.t, attributes);
    if (parsed.errors.length) errors.push(...parsed.errors.map(e => (cur.title || body[0] || cur.t) + ' · ' + e));
    /** @type {CourseCard} */
    const it = { ...parsed.attrs, t: cur.t, q: body.join('\n').trim() };
    if (cur.title) it.title = cur.title; if (cur.imp) it.imp = cur.imp;
    if (cur.t === 'kp' && cur.kpAlias) it._kpAlias = cur.kpAlias;
    try {
      if (it.t === 'kp') { if (!it.q) throw '缺少要点'; const d = second.join('\n').trim(); if (d) it.d = d; if (!it.title) it.title = plain(it.q).slice(0, 16); }
      else if (it.t === 'choice' || it.t === 'multi') {
        const am = /^\s*([A-F](?:[\s,，、+/]*[A-F])*)(?=$|[\s(（:：。;；])/.exec((ans || '').toUpperCase());
        const idx = am ? [...new Set([...am[1]].filter(x => x >= 'A' && x <= 'F').map(x => x.charCodeAt(0) - 65))] : [];
        if (opts.length < 2 || !idx.length || idx.some(i => i >= opts.length)) throw '选择题缺少选项或答案';
        it.o = opts; if (it.t === 'multi' || idx.length > 1) { it.t = 'multi'; it.a = idx; } else it.a = idx[0];
      } else if (it.t === 'tf') { if (!/^(对|错|正确|错误|true|false)$/i.test(ans || '')) throw '判断题答案应为 对/错'; it.a = /^(对|正确|true)$/i.test(ans); }
      else if (it.t === 'qa') { it.a = second.join('\n').trim(); if (!it.a) throw '问答缺答案'; }
      else if (it.t === 'cloze') { if (!/\{\{[\s\S]+?\}\}/.test(it.q)) throw '填空缺少 {{ }}'; }
      else if (it.t === 'think') { it.st = steps; if (ans) it.a = ans.trim(); }
      if (!it.q) throw '缺少题干';
      if (expl.length) it.x = expl.join('\n').trim();
      if (prMode && it.t !== 'kp') it.pr = 1;
      if (kpRefs.length) it._kpRefs = kpRefs;
      it.id = `${sid}-${tag}${stamp}${items.length.toString(36)}`; items.push(it);
    } catch (e) { errors.push(`${TYPE_LABEL[cur.t] || cur.t}「${(cur.title || body[0] || '').slice(0, 20)}」：${e}`); }
    cur = null;
  };
  for (const raw of src.split('\n')) {
    const ln = raw.replace(/\s+$/, '');
    if (cur && /^\s*```/.test(ln)) outerFence = !outerFence;
    if (!outerFence && ln.startsWith('#!')) continue;
    if (!outerFence && ln.startsWith('@')) {
      if (cur && (CARD_ATTR.test(ln) || (cur.t !== 'kp' && /^@kp(?:\s+|$)/i.test(ln)))) { cur.lines.push(ln); continue; }
      close(); if (/^@practice/.test(ln)) { prMode = true; sawPr = true; } continue;
    }
    const m = !outerFence && /^::\s*([a-z]+)\s*(.*)$/.exec(ln);
    if (m) {
      close(); let t = m[1]; if (t === 'note') t = 'kp';
      if (!TYPES.includes(t)) { errors.push('未知类型 ' + m[1]); continue; }
      let rawTitle = m[2], kpAlias = '';
      if (t === 'kp') {
        const am = /\s*\{#([a-zA-Z0-9_-]{1,64})\}\s*/.exec(rawTitle);
        if (am) { kpAlias = am[1]; rawTitle = (rawTitle.slice(0, am.index) + ' ' + rawTitle.slice(am.index + am[0].length)).trim(); }
      }
      cur = { t, title: rawTitle.replace(/★/g, '').trim(), imp: Math.min(3, (rawTitle.match(/★/g) || []).length), kpAlias, lines: [] }; continue;
    }
    if (cur) cur.lines.push(ln);
  }
  close();
  if (!sawPr) items.forEach(it => { if (it.t !== 'kp') it.pr = 1; });
  else items.forEach(it => { if (it.t !== 'kp' && !it.pr && !it._kpRefs?.length) it._inline = 1; });
  if (opts.resolve !== false) {
    const extra = opts.extraKps || [];
    const local = extra.length ? buildKpIndex([...items, ...extra.filter(k => k.sec === sid)]) : null;
    resolveKpRefs(items, extra, null, local);
    for (const it of items) delete it._sourceId;
  }
  return { items, errors };
}
function parseSectionDSL(text, sec, tag) {
  const c = COURSES.get(sec.course);
  return parseDSL(text, sec.id, tag, { extraKps: courseSecs(c).flatMap(secKps) });
}
function itemToDSL(it, kpMap = null) {
  const L = [`::${it.t}${it.title ? ' ' + it.title : ''}${it.imp ? ' ' + '★'.repeat(it.imp) : ''}`];
  if (it.q) L.push(it.q);
  if (it.t === 'kp' && it.d) L.push('---', it.d);
  if (it.t === 'choice' || it.t === 'multi') { it.o.forEach((o, i) => L.push(`${String.fromCharCode(65 + i)}. ${o}`)); L.push('= ' + [].concat(it.a).map(i => String.fromCharCode(65 + i)).join('')); }
  if (it.t === 'tf') L.push('= ' + (it.a ? '对' : '错'));
  if (it.t === 'qa') L.push('---', it.a);
  if (it.t === 'think') { (it.st || []).forEach(s => L.push('>> ' + s)); if (it.a) L.push('= ' + it.a); }
  for (const key of it.t === 'kp' ? ['requires', 'related'] : ['kps']) {
    const names = cardRefs(it[key]).map(id => kpMap?.get?.(id) || (typeof ITEMS !== 'undefined' ? ITEMS.get(id)?.title : '') || id);
    names.push(...cardRefs(it.unresolved?.[key]));
    if (names.length) L.push('@' + (key === 'kps' ? 'kp' : key) + ' ' + [...new Set(names)].join(' | '));
  }
  if (it.x) L.push('?? ' + it.x);
  if (kpMap instanceof Map && cardKey(it.id)) L.push('@id ' + it.id);
  L.push(...cardMetaLines(it));
  return L.join('\n');
}
function ansText(it) {
  if (it.t === 'choice' || it.t === 'multi') return [].concat(it.a).map(i => String.fromCharCode(65 + i)).join('');
  if (it.t === 'tf') return it.a ? '对' : '错'; return '';
}
