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
const normKpRef = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
function buildKpIndex(kps) {
  const byId = new Map(), byAlias = new Map(), byTitle = new Map(), byNorm = new Map();
  for (const k of kps || []) {
    if (!k || k.t !== 'kp') continue;
    if (k.id) byId.set(k.id, k.id);
    if (k._kpAlias) byAlias.set(String(k._kpAlias).toLowerCase(), k.id);
    const t = String(k.title || '').trim();
    if (t) {
      if (!byTitle.has(t)) byTitle.set(t, k.id);
      const nt = normKpRef(t);
      if (nt && !byNorm.has(nt)) byNorm.set(nt, k.id);
    }
  }
  return ref => {
    const r = String(ref || '').trim(); if (!r) return '';
    return byId.get(r) || byAlias.get(r.toLowerCase()) || byTitle.get(r) || byNorm.get(normKpRef(r)) || '';
  };
}
function resolveKpRefs(items, extraKps = []) {
  const localKps = items.filter(it => it.t === 'kp');
  const lookupLocal = buildKpIndex(localKps);
  const lookupAll = extraKps?.length ? buildKpIndex([...localKps, ...extraKps]) : lookupLocal;
  const unresolved = [];
  let lastKp = null;
  for (const it of items) {
    if (it.t === 'kp') { lastKp = it; continue; }
    if (Array.isArray(it._kpRefs) && it._kpRefs.length) {
      const kps = [];
      for (const r of it._kpRefs) {
        const kid = lookupLocal(r) || lookupAll(r);
        if (kid) { if (!kps.includes(kid)) kps.push(kid); }
        else unresolved.push({ item: it, ref: r });
      }
      if (kps.length) it.kps = kps;
    } else if (it._inline && lastKp && !it.kps?.length) {
      it.kps = [lastKp.id];
    }
  }
  for (const it of items) { delete it._kpAlias; delete it._kpRefs; delete it._inline; }
  return { unresolved };
}
function parseDSL(text, sid, tag = 'g', opts = {}) {
  let src = String(text).replace(/\r/g, '').replace(/^\s*```[a-z]*\n/i, '').replace(/\n```\s*$/, '');
  const items = [], errors = []; let cur = null, prMode = false, sawPr = false, outerFence = false; const stamp = Date.now().toString(36);
  const close = () => {
    outerFence = false;
    if (!cur) return; let mode = 'body', fence = false;
    const body = [], opts = [], expl = [], steps = [], second = [], kpRefs = []; let ans = null;
    for (const ln of cur.lines) {
      if (/^\s*```/.test(ln)) fence = !fence;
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
    const it = { t: cur.t, q: body.join('\n').trim() };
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
      if (cur && cur.t !== 'kp' && /^@kp(?:\s+|$)/i.test(ln)) { cur.lines.push(ln); continue; }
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
  if (opts.resolve !== false) resolveKpRefs(items, opts.extraKps || []);
  return { items, errors };
}
function itemToDSL(it, kpMap = null) {
  const L = [`::${it.t}${it.title ? ' ' + it.title : ''}${it.imp ? ' ' + '★'.repeat(it.imp) : ''}`];
  if (it.q) L.push(it.q);
  if (it.t === 'kp' && it.d) L.push('---', it.d);
  if (it.t === 'choice' || it.t === 'multi') { it.o.forEach((o, i) => L.push(`${String.fromCharCode(65 + i)}. ${o}`)); L.push('= ' + [].concat(it.a).map(i => String.fromCharCode(65 + i)).join('')); }
  if (it.t === 'tf') L.push('= ' + (it.a ? '对' : '错'));
  if (it.t === 'qa') L.push('---', it.a);
  if (it.t === 'think') { (it.st || []).forEach(s => L.push('>> ' + s)); if (it.a) L.push('= ' + it.a); }
  if (it.t !== 'kp' && Array.isArray(it.kps) && it.kps.length) {
    const names = [...new Set(it.kps.map(id => kpMap?.get?.(id) || (typeof ITEMS !== 'undefined' ? ITEMS.get(id)?.title : '') || id).filter(Boolean))];
    if (names.length) L.push('@kp ' + names.join(' | '));
  }
  if (it.x) L.push('?? ' + it.x);
  return L.join('\n');
}
function ansText(it) {
  if (it.t === 'choice' || it.t === 'multi') return [].concat(it.a).map(i => String.fromCharCode(65 + i)).join('');
  if (it.t === 'tf') return it.a ? '对' : '错'; return '';
}
