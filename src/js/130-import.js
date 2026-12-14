/* ============ 导入课程 ============ */
/* 课程包与完整备份的识别（兼容改名前「学流」导出的文件） */
const isCoursePack = d => ['renew-course', 'xueliu-course'].includes(d?.format) && !!d.course;
const isBackup = d => ['renew', 'xueliu'].includes(d?.app) && !!d.docs;
/* 过滤外部课程包里结构残缺的卡片，避免损坏或恶意 JSON 导致渲染崩溃 */
const packStrings = v => Array.isArray(v) && v.every(x => typeof x === 'string');
function validPackItem(it) {
  if (!isPlainObj(it) || !TYPES.includes(it.t)) return false;
  if (!['q', 'd', 'x', 'title'].every(k => it[k] == null || typeof it[k] === 'string')) return false;
  // 早期的知识点包允许只有标题和详解。
  if (!it.q?.trim() && !(it.t === 'kp' && (it.title?.trim() || it.d?.trim()))) return false;
  if (!['o', 'st', 'kps', 'requires', 'related'].every(k => it[k] == null || packStrings(it[k]))) return false;
  if (it.unresolved != null && (!isPlainObj(it.unresolved) || !['kps', 'requires', 'related'].every(k => it.unresolved[k] == null || packStrings(it.unresolved[k])))) return false;
  if (it.meta != null && (!isPlainObj(it.meta) || (it.meta.objectives != null && !packStrings(it.meta.objectives)))) return false;
  return auditAnswer(it);
}

const COURSE_ASSET_SCAN_RE = /asset:([a-zA-Z0-9._-]{1,80})/g;
function scanCourseAssetKeys(c, includeCover = true) {
  const keys = new Set();
  const scan = s => { for (const m of String(s || '').matchAll(COURSE_ASSET_SCAN_RE)) keys.add(m[1]); };
  if (includeCover && c?.cover) scan(c.cover);
  for (const ch of c?.chapters || []) if (ch) for (const s of ch.sections || []) if (s) for (const it of s.items || []) {
    if (!validPackItem(it)) continue;
    scan(it.q); scan(it.d); scan(it.x);
    if (typeof it.a === 'string') scan(it.a);
    for (const o of it.o || []) scan(o);
    for (const st of it.st || []) scan(st);
  }
  return keys;
}
function mapCourseMediaText(text, fn) {
  if (!text) return text;
  const slots = [];
  let s = String(text).replace(/```[\s\S]*?```/g, m => `\u0000${slots.push(m) - 1}\u0000`).replace(/`[^`\n]+`/g, m => `\u0000${slots.push(m) - 1}\u0000`);
  s = s.replace(/!\[([^\]\n]*)\]\(([^)\n]+?)([ \t]+"[^"\n]*")?[ \t]*\)/g, (full, alt, rawSrc, titlePart = '') => {
    const clean = rawSrc.trim().replace(/^<(.+)>$/, '$1');
    const next = fn(clean, alt);
    return next && next !== clean ? `![${alt}](${next}${titlePart})` : full;
  });
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => slots[n]);
}
function mapCourseMedia(course, fn) {
  if (course.cover) { const nc = fn(String(course.cover).trim(), 'cover'); if (nc) course.cover = nc; }
  for (const ch of course.chapters || []) for (const s of ch.sections || []) for (const it of s.items || []) {
    if (it.q) it.q = mapCourseMediaText(it.q, fn);
    if (it.d) it.d = mapCourseMediaText(it.d, fn);
    if (it.x) it.x = mapCourseMediaText(it.x, fn);
    if (typeof it.a === 'string') it.a = mapCourseMediaText(it.a, fn);
    if (Array.isArray(it.o)) it.o = it.o.map(o => mapCourseMediaText(o, fn));
    if (Array.isArray(it.st)) it.st = it.st.map(st => mapCourseMediaText(st, fn));
  }
}
function resolveRelativeMediaUrl(raw, baseUrl) {
  const s = String(raw || '').trim();
  if (!s || !baseUrl || /^(?:https?:|asset:|img:|data:|#)/i.test(s)) return s;
  try {
    const u = new URL(s, baseUrl).href;
    return /^https?:\/\//i.test(u) ? u : s;
  } catch { return s; }
}
function resolveRelativeCourseMedia(course, baseUrl) {
  if (!baseUrl) return;
  mapCourseMedia(course, raw => resolveRelativeMediaUrl(raw, baseUrl));
}
function stagePackAssets(packAssets, baseUrl) {
  const assets = {}, pending = [];
  if (!isPlainObj(packAssets)) return { assets, pending };
  for (const [k, entry] of Object.entries(packAssets)) {
    if (!SAFE_ASSET_KEY_RE.test(k) || !isPlainObj(entry)) continue;
    if (typeof entry.url === 'string' && entry.url.trim()) {
      const resolved = resolveRelativeMediaUrl(entry.url.trim(), baseUrl);
      const safe = safeImgSrc(resolved);
      if (safe) assets[k] = { u: safe };
      continue;
    }
    const mime = typeof entry.type === 'string' && SAFE_IMG_MIME_RE.test(entry.type.trim()) ? entry.type.trim().toLowerCase() : 'image/jpeg';
    let blob = null;
    if (typeof Blob !== 'undefined' && entry.blob instanceof Blob) {
      blob = entry.blob;
    } else if (typeof entry.data === 'string' && entry.data.trim() && typeof atob === 'function' && typeof Blob !== 'undefined') {
      try { blob = b64ToBlob(entry.data.trim(), mime); } catch {}
    }
    if (blob && typeof Files !== 'undefined') {
      const mk = 'pm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      Files.mem.set(mk, blob);
      assets[k] = { m: mk, size: blob.size };
      pending.push({ key: k, memKey: mk, blob, mime });
    }
  }
  return { assets, pending };
}
async function persistPackAssets(cid, pending) {
  if (!pending.length || typeof Files === 'undefined') return;
  for (const item of pending) {
    try {
      const ref = await Files.put(item.blob, item.mime);
      Files.mem.delete(item.memKey);
      const doc = Store.get('course/' + cid), live = COURSES.get(cid);
      if (doc) { doc.assets = { ...(doc.assets || {}), [item.key]: ref }; Store.put('course/' + cid, doc); }
      if (live) live.assets = { ...(live.assets || {}), [item.key]: ref };
    } catch {}
  }
}

function remapImportedLinks(secBuckets, idMap, validIds, kpIds) {
  for (const { items } of secBuckets) {
    for (const it of items) {
      const missing = {};
      for (const key of it.t === 'kp' ? ['requires', 'related'] : ['kps']) {
        const ids = new Set(), refs = cardRefs(it.unresolved?.[key]);
        for (const ref of cardRefs(it[key])) {
          const id = idMap[ref] || ref;
          if (kpIds.has(id)) ids.add(id); else refs.push(ref);
        }
        if (ids.size) it[key] = [...ids]; else delete it[key];
        if (refs.length) missing[key] = cardRefs(refs);
      }
      if (Object.keys(missing).length) it.unresolved = missing; else delete it.unresolved;
      if (it.of) {
        const nof = idMap[it.of] || it.of;
        if (validIds.has(nof)) it.of = nof;
        else delete it.of;
      }
    }
  }
}

// 在替换任何旧内容前拒绝有歧义的主键，避免把进度和题目分配给错误的卡片。
function packProblem(src, replacing = null) {
  if (!Array.isArray(src?.chapters)) return '课程包内容不完整';
  const ids = new Set();
  let valid = 0, skipped = 0;
  for (const ch of src.chapters) {
    if (!Array.isArray(ch?.sections)) return '章节结构不完整';
    for (const sec of ch.sections) {
      if (!isPlainObj(sec) || (sec.items != null && !Array.isArray(sec.items))) return '小节结构不完整';
      for (const it of sec.items || []) {
        if (!validPackItem(it)) { skipped++; continue; }
        valid++;
        if (!it.id) continue;
        if (ids.has(it.id)) return '卡片 ID 重复：' + String(it.id);
        ids.add(it.id);
      }
    }
  }
  // 允许旧包夹带不支持的额外卡片，但不能用不完整的包删掉已导入的卡片。
  if (replacing && (!valid || skipped)) {
    for (const sec of courseSecs(replacing)) for (const it of sec.items) {
      if (!valid) return '课程包内没有有效卡片，已保留原课程';
      if (!isLocalUserItem(it, sec.id) && !ids.has(it._packId || it.id)) return '课程包有残缺卡片，已保留原课程';
    }
  }
  return '';
}
function importedCard(it, sid, cid, rekey, used, idMap, previous = null) {
  const raw = cardKey(it.id), fixed = raw && (!rekey || it._sourceId === raw);
  let id = fixed && (previous?.get(raw) || raw);
  if (id && used.has(id)) {
    // 同名外部课程或另存副本：用课程与源 ID 派生，不依赖标题和章节顺序。
    const base = 'ref-' + h36(cid) + '-' + h36(raw);
    id = base;
    for (let i = 2; used.has(id); i++) id = base + '-' + i;
  }
  if (id) used.add(id); else id = stableCardId(sid, it, used);
  if (it.id) idMap[it.id] = id;
  return { ...stripItem(it), id, ...(fixed && id !== raw ? { _packId: raw } : {}) };
}
function importPack(pack, name, opt = {}) {
  const src = pack.course, problem = packProblem(src);
  if (problem) { if (!opt.silent) toast(problem); return null; }
  const srcId = safeId(src.id);
  const old = srcId && COURSES.get(srcId);
  if (old && !old.builtin && !pack._copy) {
    if (opt.silent) return updateFromPack(old, src, { ...opt, packAssets: pack.assets });
    menuSheet(`已经有「${old.title}」`, [
      { icon: 'sync', label: '更新（保留进度）', run: () => updateFromPack(old, src, { ...opt, packAssets: pack.assets }) },
      { icon: 'plus', label: '另存一份', run: () => importPack({ ...pack, _copy: 1 }, name, opt) }
    ]);
    return null;
  }
  const exists = !!(srcId && COURSES.has(srcId)), cid = exists || !srcId ? newId('u') : srcId, idMap = Object.create(null), used = new Set(ITEMS.keys());
  const rekey = !!(pack._rekey || src._rekey);
  const title = String(src.title || name || '导入的课程');
  const { assets, pending } = stagePackAssets(pack.assets, opt.baseUrl);
  const cov = src.cover ? safeImgSrc(resolveRelativeMediaUrl(src.cover, opt.baseUrl)) : '';
  const course = {
    id: cid, title: title + (exists ? '（导入）' : ''), cat: String(src.cat || '我的课程'), desc: String(src.desc || ''),
    color: safeColor(src.color, PALETTE[COURSES.size % PALETTE.length]),
    ...(cov ? { cover: cov } : {}),
    ...(src.icon ? { icon: String(src.icon) } : {}),
    ...(src.author ? { author: String(src.author) } : {}),
    ...(src.source ? { source: String(src.source) } : {}),
    ...(Object.keys(assets).length ? { assets } : {}),
    ...(opt.remote ? { remote: opt.remote } : {}),
    chapters: []
  };
  const secBuckets = [], validIds = new Set(), kpIds = new Set();
  src.chapters.forEach((ch, ci) => {
    const chId = `${cid}c${ci + 1}`, chap = { id: chId, title: String(ch.title || `第${ci + 1}章`), sections: [] };
    (ch.sections || []).forEach((s, si) => { const sid = `${chId}s${si + 1}`; chap.sections.push({ id: sid, title: String(s.title || `第${si + 1}节`), points: Array.isArray(s.points) ? s.points.map(String) : [] });
      const items = (s.items || []).filter(validPackItem).map(it => {
        const item = importedCard(it, sid, cid, rekey, used, idMap);
        validIds.add(item.id);
        if (it.t === 'kp') kpIds.add(item.id);
        return item;
      });
      if (items.length) secBuckets.push({ sid, items }); });
    course.chapters.push(chap);
  });
  remapImportedLinks(secBuckets, idMap, validIds, kpIds);
  for (const b of secBuckets) Store.put('sec/' + b.sid, { items: b.items });
  Store.put('course/' + cid, course); addCourse(course, false);
  for (const ch of course.chapters) for (const s of ch.sections) for (const it of Store.get('sec/' + s.id)?.items || []) addItem(it, SECS.get(s.id), false);
  if (isPlainObj(pack.progress)) { const d = srsDoc(cid); for (const [oid, st] of Object.entries(pack.progress)) if (idMap[oid] && isPlainObj(st)) d.c[idMap[oid]] = st; saveSrs(cid); }
  const _assetsReady = persistPackAssets(cid, pending);
  coursePlan(cid); logEvent('导入课程 ' + course.title); saveState();
  if (!opt.silent) {
    toast(`已导入「${course.title}」`); Nav.tab = 'library'; Nav.stack = [{ view: 'library' }, { view: 'course', params: { id: cid } }]; render(true);
  }
  return { action: 'imported', id: cid, title: course.title, _assetsReady };
}
const USER_ITEM_SRCS = new Set(['manual', 'ai', 'import', 'variant', 'ask']);
function isLocalUserItem(it, sid) {
  if (!it || typeof it !== 'object') return false;
  if (USER_ITEM_SRCS.has(it.src)) return true;
  if (typeof it.id !== 'string' || !sid) return false;
  if (!it.id.startsWith(sid + '-')) return false;
  const tail = it.id.slice(sid.length + 1);
  // h36() is 32-bit unsigned (<= 7 base36 chars); timestamp-based local IDs (m/g/q + Date.now().toString(36)) are >= 9 chars
  return /^[mgq][a-z0-9]{8,}$/i.test(tail);
}
/* 用课程包更新已有课程：卡片 id 不变，学习记录（按卡片 id 保存）、笔记、收藏与自建/AI/录题卡片自然保留 */
function updateFromPack(old, src, opt = {}) {
  const problem = packProblem(src, old) || src._errors?.[0] || (!src.chapters.some(ch => ch.sections.length) && '课程包缺少小节');
  if (problem) { if (!opt.silent) toast('未更新：' + problem); return null; }
  const cid = old.id, keep = new Set(), previous = new Map();
  const incoming = new Set(src.chapters.flatMap(ch => ch.sections.flatMap(s => (s.items || []).filter(validPackItem).map(it => it.id))));
  const prevSecDocs = new Map();
  for (const sec of courseSecs(old)) {
    if (Store.get('sec/' + sec.id)) prevSecDocs.set(sec.id, Store.get('sec/' + sec.id));
    for (const it of sec.items) {
      if (it._packId) previous.set(it._packId, it.id);
      ITEMS.delete(it.id);
    }
    SECS.delete(sec.id);
  }
  old.chapters.forEach(ch => CHAPS.delete(ch.id)); COURSES.delete(cid);
  const userItemsBySec = new Map(), prevOrderBySec = new Map(), preservedItems = [];
  for (const [sid, doc] of prevSecDocs) {
    if (Array.isArray(doc?.order) && doc.order.length) prevOrderBySec.set(sid, doc.order);
    const local = (doc?.items || []).filter(it => isLocalUserItem(it, sid) && !incoming.has(it._packId || it.id));
    if (local.length) { userItemsBySec.set(sid, local); preservedItems.push(...local); }
  }
  const used = new Set(ITEMS.keys()), idMap = Object.create(null), rekey = !!src._rekey;
  for (const it of preservedItems) if (it.id) used.add(it.id);
  const prevDoc = Store.get('course/' + cid) || {};
  const { assets, pending } = stagePackAssets(opt.packAssets, opt.baseUrl);
  let cov = src.cover ? safeImgSrc(resolveRelativeMediaUrl(src.cover, opt.baseUrl)) : '';
  // 新版未自带封面时保留用户原有的自定义封面
  if (!cov && prevDoc.cover && String(prevDoc.cover).startsWith('asset:cov') && prevDoc.assets?.[prevDoc.cover.slice(6)]) {
    cov = prevDoc.cover;
    const covKey = cov.slice(6);
    if (!assets[covKey]) assets[covKey] = prevDoc.assets[covKey];
  }
  const usedKeys = scanCourseAssetKeys(src, false);
  for (const it of preservedItems) {
    for (const field of [it.q, it.d, it.x, typeof it.a === 'string' ? it.a : '', ...(it.o || []), ...(it.st || [])]) {
      for (const m of String(field || '').matchAll(COURSE_ASSET_SCAN_RE)) usedKeys.add(m[1]);
    }
  }
  if (isPlainObj(prevDoc.assets)) {
    for (const [k, ref] of Object.entries(prevDoc.assets)) {
      if (!assets[k] && usedKeys.has(k)) assets[k] = ref;
    }
    if (typeof Files !== 'undefined') {
      for (const [k, ref] of Object.entries(prevDoc.assets)) {
        if (!assets[k] && ref?.l) Files.del(ref);
      }
    }
  }
  const icon = src.icon ? String(src.icon) : prevDoc.icon;
  const author = src.author ? String(src.author) : prevDoc.author;
  const source = src.source ? String(src.source) : prevDoc.source;
  const course = {
    ...prevDoc, id: cid, title: String(src.title || old.title), cat: String(src.cat || old.cat), desc: String(src.desc ?? old.desc),
    color: safeColor(src.color, old.color),
    ...(opt.remote ? { remote: opt.remote } : {}),
    chapters: []
  };
  if (cov) course.cover = cov; else delete course.cover;
  if (icon) course.icon = icon; else delete course.icon;
  if (author) course.author = author; else delete course.author;
  if (source) course.source = source; else delete course.source;
  if (Object.keys(assets).length) course.assets = assets; else delete course.assets;
  const secBuckets = [], validIds = new Set(), kpIds = new Set();
  for (const it of preservedItems) {
    if (it.id) { validIds.add(it.id); if (it.t === 'kp') kpIds.add(it.id); }
  }
  src.chapters.forEach((ch, ci) => {
    const chId = `${cid}c${ci + 1}`, chap = { id: chId, title: String(ch.title || `第${ci + 1}章`), sections: [] };
    (ch.sections || []).forEach((s, si) => { const sid = `${chId}s${si + 1}`; chap.sections.push({ id: sid, title: String(s.title || `第${si + 1}节`), points: Array.isArray(s.points) ? s.points.map(String) : [] }); keep.add('sec/' + sid);
      const items = (s.items || []).filter(validPackItem).map(it => {
        const item = importedCard(it, sid, cid, rekey, used, idMap, previous);
        validIds.add(item.id);
        if (it.t === 'kp') kpIds.add(item.id);
        return item;
      });
      const local = userItemsBySec.get(sid);
      if (local?.length) {
        const seen = new Set(items.map(x => x.id));
        for (const it of local) if (!seen.has(it.id)) items.push(it);
        userItemsBySec.delete(sid);
      }
      secBuckets.push({ sid, items, order: prevOrderBySec.get(sid) }); });
    course.chapters.push(chap);
  });
  // 若旧版某小节被新版删去，将其中的用户自建/AI/录题卡片保留到第一节，避免无声丢失
  if (userItemsBySec.size && secBuckets.length) {
    const first = secBuckets[0], seen = new Set(first.items.map(x => x.id));
    for (const local of userItemsBySec.values()) for (const it of local) if (!seen.has(it.id)) { first.items.push(it); seen.add(it.id); }
  }
  remapImportedLinks(secBuckets, idMap, validIds, kpIds);
  for (const b of secBuckets) {
    if (b.items.length || b.order?.length) Store.put('sec/' + b.sid, { items: b.items, ...(b.order?.length ? { order: b.order } : {}) });
    else Store.drop('sec/' + b.sid);
  }
  for (const sid of prevSecDocs.keys()) if (!keep.has('sec/' + sid)) Store.drop('sec/' + sid);
  Store.put('course/' + cid, course); addCourse(course, false);
  for (const ch of course.chapters) for (const s of ch.sections) {
    const sec = SECS.get(s.id);
    for (const it of Store.get('sec/' + s.id)?.items || []) addItem(it, sec, false);
    if (typeof applySecOrder === 'function') applySecOrder(sec);
  }
  if (typeof resetFeedState === 'function') resetFeedState();
  const _assetsReady = persistPackAssets(cid, pending);
  if (typeof Att !== 'undefined') { Att.ver++; Att.ev = null; }
  logEvent('更新课程 ' + course.title); saveState();
  if (!opt.silent) {
    toast(`已更新「${course.title}」，学习进度已保留`); Nav.tab = 'library'; Nav.stack = [{ view: 'library' }, { view: 'course', params: { id: cid } }]; render(true);
  }
  return { action: 'updated', id: cid, title: course.title, _assetsReady };
}

function parseFrontmatter(lines) {
  let i = 0;
  while (i < lines.length && (!lines[i].trim() || lines[i].startsWith('#!'))) i++;
  if (i >= lines.length || lines[i].trim() !== '---') return { meta: null, startIdx: 0 };
  let end = -1;
  for (let j = i + 1; j < Math.min(lines.length, i + 64); j++) {
    if (lines[j].trim() === '---') { end = j; break; }
  }
  if (end < 0) return { meta: null, startIdx: 0 };
  const meta = {};
  for (let j = i + 1; j < end; j++) {
    const ln = lines[j].trim();
    if (!ln || ln.startsWith('#')) continue;
    const m = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*(.*)$/.exec(ln);
    if (!m) continue;
    let k = m[1].toLowerCase(), v = m[2].trim();
    // 两端的导出器都用 JSON 字符串转义双引号、反斜线和换行。
    if (v.startsWith('"') && v.endsWith('"')) {
      try { v = JSON.parse(v); } catch { v = v.slice(1, -1); }
    } else if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1);
    if (k === 'category') k = 'cat';
    if (k === 'description') k = 'desc';
    meta[k] = v;
  }
  return { meta, startIdx: end + 1 };
}
const isCourseDSLText = text => /^@course\b|^@chapter\b|^::\s*(?:kp|note|choice|multi|tf|qa|cloze|think)\b/m.test(text)
  || (/^\s*(?:\ufeff)?---[\s\S]{1,1200}\n---/m.test(text) && /^#{1,2}\s+\S/m.test(text));

function parseCourseDSL(text) {
  const lines = String(text).replace(/^\ufeff/, '').replace(/\r/g, '').split('\n').map(raw => raw.replace(/\s+$/, ''));
  const { meta, startIdx } = parseFrontmatter(lines);
  const course = { title: '', cat: '我的课程', color: '', desc: '', chapters: [] }, errors = [];
  if (meta) {
    if (meta.id && safeId(meta.id)) course.id = safeId(meta.id);
    if (meta.title) course.title = meta.title;
    if (meta.color) course.color = safeColor(meta.color, '');
    if (meta.cat) course.cat = meta.cat;
    if (meta.desc) course.desc = meta.desc;
    if (meta.cover) course.cover = meta.cover;
    if (meta.icon) course.icon = meta.icon;
    if (meta.author) course.author = meta.author;
    if (meta.source) course.source = meta.source;
  }
  let hasAtStruct = false, hasMdStruct = false, probeFence = false;
  for (let i = startIdx; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) { probeFence = !probeFence; continue; }
    if (probeFence) continue;
    if (/^@(?:chapter|section)\b/.test(l)) { hasAtStruct = true; break; }
    if (/^#{1,2}\s+\S/.test(l)) hasMdStruct = true;
  }
  const mdMode = !hasAtStruct && (!!meta || hasMdStruct);

  const chapById = new Map();
  let ch = null, sec = null, buf = [], fence = false, secIdx = 0;
  const flush = () => {
    if (sec && buf.length) {
      const r = parseDSL(buf.join('\n'), `tmp${++secIdx}`, 'g', { resolve: false });
      sec.items.push(...r.items);
      for (const e of r.errors) errors.push(`${sec.title} · ${e}`);
    }
    buf = [];
  };
  for (let i = startIdx; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) fence = !fence;
    if (!fence && l.startsWith('#!')) continue;
    if (!fence && l.startsWith('@course')) {
      flush();
      const p = l.slice(7).split('|').map(x => x.trim()), id = safeId(p[0]);
      // 多文件续写："@course id" 单独一行时保留已解析的课程元信息
      if (id && course.id === id && p.length === 1) { ch = null; sec = null; continue; }
      if (id && !course.id) course.id = id;
      if (p[1]) course.title = p[1]; else if (!course.title && p[0]) course.title = p[0];
      if (p[2]) course.color = safeColor(p[2], course.color);
      if (p[3]) course.cat = p[3];
      if (p[4] !== undefined && p[4] !== '') course.desc = p[4];
      ch = null; sec = null;
      continue;
    }
    if (!fence && l.startsWith('@cover')) {
      flush();
      const v = l.slice(6).trim(); if (v) course.cover = v;
      continue;
    }
    if (!fence && l.startsWith('@icon')) {
      flush();
      const v = l.slice(5).trim(); if (v) course.icon = v;
      continue;
    }
    if (!fence && l.startsWith('@meta')) {
      flush();
      const m = /^@meta\s+([a-zA-Z0-9_-]+)\s*[:=]\s*(.+)$/.exec(l);
      if (m) {
        const k = m[1].toLowerCase(), v = m[2].trim();
        if (k === 'author' || k === 'source' || k === 'cover' || k === 'icon') course[k] = v;
      }
      continue;
    }
    if (!fence && l.startsWith('@chapter')) {
      flush();
      const p = l.slice(8).split('|').map(x => x.trim()), chId = p[0], chTitle = p[1] || p[0];
      const prev = chId && chapById.get(chId);
      if (prev) ch = prev;
      else { ch = { ...(chId && safeId(chId) ? { id: safeId(chId) } : {}), title: chTitle, sections: [] }; course.chapters.push(ch); if (chId) chapById.set(chId, ch); }
      sec = null;
      continue;
    }
    if (!fence && l.startsWith('@section')) {
      flush();
      if (!ch) { ch = { title: '第1章', sections: [] }; course.chapters.push(ch); }
      sec = { title: l.slice(8).trim(), items: [] }; ch.sections.push(sec); continue;
    }
    if (mdMode && !fence) {
      const hm1 = /^#\s+(.+)$/.exec(l);
      if (hm1) {
        flush();
        let rawT = hm1[1].trim(), chId = '';
        const idm = /\s+\{#([a-zA-Z0-9_-]{1,64})\}\s*$/.exec(rawT);
        if (idm) { chId = idm[1]; rawT = rawT.slice(0, idm.index).trim(); }
        const prev = chId && chapById.get(chId);
        if (prev) ch = prev;
        else {
          const genId = chId || `${course.id || 'c'}c${course.chapters.length + 1}`;
          ch = { id: genId, title: rawT, sections: [] };
          course.chapters.push(ch);
          if (chId) chapById.set(chId, ch);
        }
        sec = null;
        continue;
      }
      const hm2 = /^##\s+(.+)$/.exec(l);
      if (hm2) {
        flush();
        if (!ch) { ch = { id: `${course.id || 'c'}c1`, title: '第1章', sections: [] }; course.chapters.push(ch); }
        sec = { title: hm2[1].trim(), items: [] }; ch.sections.push(sec);
        continue;
      }
    }
    if (!sec && !fence && /^::/.test(l)) { if (!ch) { ch = { title: '第1章', sections: [] }; course.chapters.push(ch); } sec = { title: ch.title, items: [] }; ch.sections.push(sec); }
    buf.push(l);
  }
  flush();
  // 先分配整课 ID，再建一次索引。跨节向前引用不受前一节清理别名影响。
  const used = new Set(), allKps = [];
  for (const chapter of course.chapters) chapter.sections.forEach((section, i) => {
    const sid = (chapter.id || 'c' + course.chapters.indexOf(chapter)) + 's' + (i + 1);
    for (const it of section.items) {
      if (it._sourceId) { it.id = it._sourceId; used.add(it.id); }
      else it.id = stableCardId(sid, it, used);
      if (it.t === 'kp') allKps.push(it);
    }
  });
  const lookup = buildKpIndex(allKps);
  for (const chapter of course.chapters) for (const section of chapter.sections) resolveKpRefs(section.items, [], lookup);
  Object.defineProperty(course, '_errors', { value: errors, enumerable: false });
  return course;
}
function importCardText(text, name) {
  if (/^@course|^@chapter/m.test(text) || isCourseDSLText(text)) {
    const c = parseCourseDSL(text), errs = c._errors || [];
    if (!c.title) c.title = name || '导入的课程';
    let total = 0;
    c.chapters.forEach(ch => ch.sections.forEach(s => { total += s.items.length; }));
    if (!total && !c.chapters.length) return toast(errs.length ? `导入失败：${errs[0]}` : '没有解析出课程内容');
    c._rekey = 1;
    const res = importPack({ course: c }, name);
    if (res && errs.length) setTimeout(() => toast(`课程格式提示：${errs[0]}`), 400);
    return;
  }
  pickSection('导入到哪一节？', sid => { const sec = SECS.get(sid), s = sheet('导入到「' + sec.title + '」', `<div id="ic-out"></div>`); showGenerated($('#ic-out', s.body), parseSectionDSL(text, sec, 'i'), sec, false, s); });
}
function csvImportSheet(text, name) {
  const sep = text.includes('\t') ? '\t' : ',', rows = [];
  const parseLine = l => { if (sep === '\t') return l.split('\t'); const out = []; let cur = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; };
  for (const l of text.replace(/\r/g, '').split('\n')) { if (!l.trim() || l.startsWith('#')) continue; const c = parseLine(l); if (c.length >= 2 && c[0].trim()) rows.push(c); }
  if (!rows.length) return toast('没有读到内容');
  const clean = s => String(s).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\\\((.+?)\\\)/g, '$$$1$$').trim();
  pickSection(`把 ${rows.length} 行导入到哪一节？`, sid => {
    const items = rows.map((r, i) => ({ id: `${sid}-c${Date.now().toString(36)}${i.toString(36)}`, t: 'qa', q: clean(r[0]), a: clean(r[1]), x: r[2] && !/::/.test(r[2]) ? clean(r[2]) : undefined }));
    const s = sheet('导入问答卡', `<div id="ic-out"></div>`); showGenerated($('#ic-out', s.body), { items, errors: [] }, SECS.get(sid), false, s);
  });
}

/* ============ 网络导入课程（GitHub 仓库 / 课程目录 catalog.json / 单课直链） ============ */
const REMOTE_SRC_KEY = 'course_sources';
const getRemoteSources = () => (Array.isArray(lsGet(REMOTE_SRC_KEY)) ? lsGet(REMOTE_SRC_KEY) : []).filter(x => x && typeof x.url === 'string');
function saveRemoteSource(url, title) {
  const list = getRemoteSources().filter(x => x.url !== url);
  list.unshift({ url, title: title || url, at: Date.now() });
  lsSet(REMOTE_SRC_KEY, list.slice(0, 6));
}
function dropRemoteSource(url) { lsSet(REMOTE_SRC_KEY, getRemoteSources().filter(x => x.url !== url)); }

/* 解析用户输入的链接：支持 github.com/owner/repo(/tree/...|/blob/...)、owner/repo 简写、catalog.json 或单课文件直链 */
function parseRemoteSource(raw) {
  let s = String(raw || '').trim();
  if (!s) throw new Error('请输入课程或仓库链接');
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:\/\//i.test(s)) throw new Error('只支持 http / https 链接');
  // 允许简写 owner/repo 或 owner/repo/subdir（首段不含点号，避免误判 example.com/a.json）
  if (!/^https?:\/\//i.test(s)) {
    if (/^[a-zA-Z0-9-]+(?:\/[a-zA-Z0-9._-]+)+$/.test(s)) {
      const segs = s.replace(/\.git$/i, '').split('/');
      s = segs.length > 2 ? `https://github.com/${segs[0]}/${segs[1]}/tree/main/${segs.slice(2).join('/')}` : `https://github.com/${segs[0]}/${segs[1]}`;
    } else if (/^(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(s)) s = 'http://' + s;
    else s = 'https://' + s;
  }
  let u; try { u = new URL(s); } catch { throw new Error('链接格式不正确'); }
  if (!['https:', 'http:'].includes(u.protocol)) throw new Error('只支持 http / https 链接');
  if (u.hostname === 'github.com' || u.hostname === 'www.github.com') {
    const parts = u.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
    if (parts.length < 2) throw new Error('请输入完整的 GitHub 仓库链接，例如 https://github.com/用户名/仓库名');
    const owner = parts[0], repo = parts[1].replace(/\.git$/i, '');
    if (parts[2] === 'blob' && parts.length >= 5) {
      const branch = parts[3], path = parts.slice(4).join('/');
      return { kind: 'url', url: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`, sourceUrl: u.href, label: `${owner}/${repo}` };
    }
    if (parts[2] === 'tree' && parts.length >= 4) {
      const branch = parts[3], path = parts.slice(4).join('/');
      return { kind: 'github', owner, repo, branch, path, sourceUrl: u.href, label: `${owner}/${repo}${path ? '/' + path : ''}` };
    }
    return { kind: 'github', owner, repo, branch: '', path: '', sourceUrl: u.href, label: `${owner}/${repo}` };
  }
  return { kind: 'url', url: u.href, sourceUrl: u.href, label: u.hostname };
}

function summarizePackCourse(c) {
  const chs = Array.isArray(c?.chapters) ? c.chapters : [];
  let secs = 0, items = 0;
  for (const ch of chs) for (const s of ch.sections || []) { secs++; items += (s.items || []).length; }
  return { chapters: chs.length, sections: secs, items };
}

const ZIP_IMG_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };
function normZipRel(baseDir, relPath) {
  const clean = String(relPath || '').replace(/\\/g, '/').split(/[?#]/)[0].trim();
  const segs = (baseDir && !clean.startsWith('/') ? `${baseDir}/${clean}` : clean).replace(/^\/+/, '').split('/');
  const out = [];
  for (const s of segs) {
    if (!s || s === '.') continue;
    if (s === '..') out.pop();
    else out.push(s);
  }
  return out.join('/');
}
async function parseZipCourse(buffer, fallbackName = '导入的课程') {
  const rawFiles = await Zip.unpack(buffer);
  if (!rawFiles.size) throw new Error('压缩包里没有任何文件');
  // 兼容带单一顶层目录的压缩包（例如 macOS 右键压缩文件夹）
  let files = rawFiles;
  const keys = [...rawFiles.keys()];
  const firstDir = keys[0]?.includes('/') ? keys[0].split('/')[0] + '/' : '';
  if (firstDir && keys.every(k => k.startsWith(firstDir))) {
    files = new Map();
    for (const [k, v] of rawFiles) files.set(k.slice(firstDir.length), v);
  }
  const imgs = new Map(), byBase = new Map();
  for (const [p, bytes] of files) {
    const ext = (p.split('.').pop() || '').toLowerCase();
    const mime = ZIP_IMG_MIME[ext];
    if (!mime) continue;
    const item = { path: p, mime, bytes, name: p.split('/').pop() || p };
    imgs.set(p, item);
    imgs.set(p.toLowerCase(), item);
    const b = item.name.toLowerCase();
    (byBase.get(b) || byBase.set(b, []).get(b)).push(item);
  }
  const dec = new TextDecoder('utf-8');
  const readTxt = p => dec.decode(files.get(p));
  const textPaths = [...files.keys()]
    .filter(p => /\.(?:md|markdown|txt)$/i.test(p) && !/^(?:readme|license|contributing|changelog|code_of_conduct|security)\./i.test(p.split('/').pop() || ''))
    .sort((a, b) => {
      if (a === 'course.md') return -1;
      if (b === 'course.md') return 1;
      return a.localeCompare(b, 'zh-CN', { numeric: true });
    });
  const mdTexts = textPaths.map(p => ({ path: p, dir: p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '', text: readTxt(p) }))
    .filter(x => isCourseDSLText(x.text) || textPaths.length === 1);

  const jsonPath = files.has('course.json') ? 'course.json' : [...files.keys()].find(p => /\.renew\.json$/i.test(p));
  let jsonPack = null;
  if (jsonPath) {
    try {
      const d = JSON.parse(readTxt(jsonPath));
      if (isCoursePack(d)) jsonPack = d;
      else if (isPlainObj(d) && Array.isArray(d.chapters) && d.title) jsonPack = { format: 'renew-course', v: courseFormatVersion(d), course: d };
    } catch {}
  }
  const mainMd = files.has('course.md') ? mdTexts.find(x => x.path === 'course.md') : null;
  const jsonFresh = jsonPack && (!mainMd || !jsonPack.mdSig || jsonPack.mdSig === h36(mainMd.text));

  const findImg = (raw, baseDir = '') => {
    const s = String(raw || '').trim();
    if (!s || /^(?:https?:|asset:|img:|data:|#)/i.test(s)) return null;
    const rel = normZipRel(baseDir, s);
    return imgs.get(rel) || imgs.get(rel.toLowerCase())
      || imgs.get(normZipRel('', s)) || imgs.get(normZipRel('', s).toLowerCase())
      || byBase.get((rel.split('/').pop() || '').toLowerCase())?.[0] || null;
  };
  const makeBlobEntry = (im, preferredKey = '') => {
    if (!im._key) {
      im._key = preferredKey || ('z' + h36(im.path));
    }
    return { key: im._key, entry: { type: im.mime, blob: new Blob([im.bytes], { type: im.mime }), name: im.name } };
  };

  if (jsonFresh) {
    const pack = { ...jsonPack, course: clone(jsonPack.course), assets: { ...(jsonPack.assets || {}) } };
    for (const [k, ent] of Object.entries(pack.assets)) {
      if (!isPlainObj(ent)) continue;
      if (typeof ent.path === 'string' && ent.path.trim()) {
        const im = findImg(ent.path, '');
        if (im) pack.assets[k] = { type: ent.type || im.mime, blob: new Blob([im.bytes], { type: ent.type || im.mime }), name: ent.name || im.name };
        else delete pack.assets[k];
      }
    }
    if (pack.course.cover && !String(pack.course.cover).startsWith('asset:')) {
      const im = findImg(pack.course.cover, '');
      if (im) {
        const { key, entry } = makeBlobEntry(im, 'cover');
        pack.assets[key] = entry;
        pack.course.cover = 'asset:' + key;
      }
    }
    return pack;
  }

  if (!mdTexts.length) throw new Error('压缩包里没有找到 course.json 或课程 .md/.txt 文件');
  const assets = {};
  const usedKeys = new Set();
  const allocKey = (im, preferred = '') => {
    if (im._key) return im._key;
    let k = preferred || ('a' + h36(im.path));
    let n = 2;
    while (usedKeys.has(k)) k = (preferred || ('a' + h36(im.path))) + n++;
    usedKeys.add(k);
    im._key = k;
    assets[k] = { type: im.mime, blob: new Blob([im.bytes], { type: im.mime }), name: im.name };
    return k;
  };
  // 先在每个文件里按该文件所在目录解析相对图片路径，再合并解析整门课程
  const rewrittenParts = mdTexts.map(x => {
    let txt = mapCourseMediaText(x.text, raw => {
      const im = findImg(raw, x.dir);
      return im ? 'asset:' + allocKey(im) : raw;
    });
    const lines = txt.split('\n'), { startIdx } = parseFrontmatter(lines);
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (/^\s*```/.test(ln)) { inFence = !inFence; continue; }
      if (inFence) continue;
      if (i < startIdx) {
        lines[i] = ln.replace(/^(\s*cover\s*:\s*["']?)([^"'\n]+)(["']?\s*)$/i, (full, pre, val, suf) => {
          const im = findImg(val.trim(), x.dir);
          return im ? `${pre}asset:${allocKey(im, 'cover')}${suf}` : full;
        });
      } else if (/^@(?:cover|meta\s+cover\b)/i.test(ln)) {
        lines[i] = ln.replace(/^(@cover\s+|@meta\s+cover\s*[:=]\s*)(.+)$/i, (full, pre, val) => {
          const im = findImg(val.trim(), x.dir);
          return im ? `${pre}asset:${allocKey(im, 'cover')}` : full;
        });
      }
    }
    return lines.join('\n');
  });
  const c = parseCourseDSL(rewrittenParts.join('\n\n'));
  const errs = c._errors || [];
  if (!c.title) c.title = fallbackName || '导入的课程';
  let total = 0;
  c.chapters.forEach(ch => ch.sections.forEach(s => { total += s.items.length; }));
  if (!total && !c.chapters.length) throw new Error(errs[0] || '没有解析出课程内容');
  c._rekey = 1;
  return { format: 'renew-course', v: courseFormatVersion(c), course: c, ...(Object.keys(assets).length ? { assets } : {}), _errors: errs };
}

/* 解析单份课程文本（.renew.json / 裸课程 JSON / 课程 Markdown / 课程 DSL .txt），返回标准化课程包 */
function parseRemoteCoursePayload(text, fallbackName, baseUrl = '') {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('课程文件为空');
  if (raw[0] === '{') {
    let d; try { d = JSON.parse(raw); } catch { throw new Error('JSON 格式有误'); }
    if (isCoursePack(d)) return d;
    if (isPlainObj(d) && Array.isArray(d.chapters) && d.title) return { format: 'renew-course', v: courseFormatVersion(d, 1), course: d };
    throw new Error('该 JSON 不是温新课程包');
  }
  if (isCourseDSLText(raw)) {
    const c = parseCourseDSL(raw), errs = c._errors || [];
    if (!c.title) c.title = fallbackName || '导入的课程';
    if (baseUrl) resolveRelativeCourseMedia(c, baseUrl);
    let total = 0;
    c.chapters.forEach(ch => ch.sections.forEach(s => { total += s.items.length; }));
    if (!total && !c.chapters.length) throw new Error(errs[0] || '没有解析出课程内容');
    c._rekey = 1;
    return { format: 'renew-course', v: courseFormatVersion(c), course: c, _errors: errs };
  }
  throw new Error('文件内容不是温新课程（.renew.json、.md 或课程 .txt）');
}

function parseCatalogJson(d, baseUrl, fallbackTitle) {
  if (!isPlainObj(d) || !Array.isArray(d.courses) || d.course) return null;
  const items = [];
  for (const x of d.courses) {
    if (!isPlainObj(x)) continue;
    const file = x.file || x.url || (x.id ? `${x.id}.renew.json` : '');
    if (!file) continue;
    let url; try { url = new URL(file, baseUrl).href; } catch { continue; }
    if (!/^https?:/i.test(url)) continue;
    let cover = '';
    if (typeof x.cover === 'string' && x.cover.trim()) {
      try { const cu = new URL(x.cover.trim(), baseUrl).href; if (/^https?:/i.test(cu)) cover = cu; } catch {}
    }
    items.push({
      id: safeId(x.id || ''),
      title: String(x.title || x.id || file),
      cat: String(x.cat || ''),
      color: safeColor(x.color, ''),
      desc: String(x.desc || ''),
      cover,
      chapters: Number(x.chapters) || 0,
      sections: Number(x.sections) || 0,
      items: Number(x.items) || 0,
      images: Number(x.images) || 0,
      updatedAt: x.updatedAt ? String(x.updatedAt) : '',
      url,
      file: String(file),
    });
  }
  if (!items.length) return null;
  return { title: String(d.title || fallbackTitle || '课程目录'), items };
}

const isZipUrl = u => /\.(?:renew\.zip|zip|renew)(?:[?#]|$)/i.test(String(u || ''));

async function fetchBufferSafe(url, signal) {
  let res;
  try { res = await fetch(url, { signal, cache: 'no-cache' }); }
  catch (e) { if (e?.name === 'AbortError') throw e; throw new Error('网络请求失败，请检查网络或跨域访问权限'); }
  if (!res.ok) {
    /** @type {any} */
    const err = new Error(res.status === 404 ? '链接不存在（404）' : res.status === 403 ? '访问受限（403）' : `请求失败（HTTP ${res.status}）`);
    err.status = res.status;
    throw err;
  }
  return { buf: await res.arrayBuffer(), type: res.headers?.get('content-type') || '' };
}

async function fetchTextSafe(url, signal, headers) {
  let res;
  try { res = await fetch(url, { signal, cache: 'no-cache', ...(headers ? { headers } : {}) }); }
  catch (e) { if (e?.name === 'AbortError') throw e; throw new Error('网络请求失败，请检查网络或跨域访问权限'); }
  if (!res.ok) {
    /** @type {any} */
    const err = new Error(res.status === 404 ? '链接不存在（404）' : res.status === 403 ? '访问受限（403）' : `请求失败（HTTP ${res.status}）`);
    err.status = res.status;
    throw err;
  }
  return await res.text();
}

const SKIP_GH_FILES = /^(readme|license|contributing|changelog|code_of_conduct|security)(\.|$)|^(package(-lock)?|tsconfig|capacitor\.config)\.json$/i;
function pickGitHubCourseFiles(entries) {
  const list = entries.filter(e => e?.type === 'file' && e.download_url && !SKIP_GH_FILES.test(e.name) && /(\.renew\.zip|\.renew\.json|\.renew|\.zip|\.md|\.txt)$/i.test(e.name));
  // 同一目录存在同名文件时，优先级：.renew.zip / .renew > .renew.json > .zip > .md > .txt
  const baseOf = n => n.replace(/(\.renew\.zip|\.renew\.json|\.renew\.md|\.renew|\.zip|\.md|\.txt)$/i, '').toLowerCase();
  const rankOf = n => /\.renew\.zip$|\.renew$/i.test(n) ? 5 : /\.renew\.json$/i.test(n) ? 4 : /\.zip$/i.test(n) ? 3 : /\.md$/i.test(n) ? 2 : 1;
  const best = new Map();
  for (const e of list) {
    const b = baseOf(e.name);
    if (!best.has(b) || rankOf(e.name) > rankOf(best.get(b).name)) best.set(b, e);
  }
  const filtered = [...best.values()];
  return filtered.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true })).map(e => {
    const base = e.name.replace(/(\.renew\.zip|\.renew\.json|\.renew\.md|\.renew|\.zip|\.txt|\.md)$/i, '');
    return {
      id: safeId(base),
      title: base,
      cat: '',
      color: '',
      desc: '',
      cover: '',
      chapters: 0,
      sections: 0,
      items: 0,
      images: 0,
      size: Number(e.size) || 0,
      url: e.download_url,
      file: e.name,
      guessId: true,
    };
  });
}

async function fetchGitHubSource(src, signal) {
  const { owner, repo, branch, path, sourceUrl, label } = src;
  const sub = path ? path.replace(/^\/+|\/+$/g, '') + '/' : '';
  // 1) 优先直拉 raw.githubusercontent.com 的 catalog.json（不消耗 GitHub API 60次/小时配额）
  const tryBranches = branch ? [branch] : ['main', 'master'];
  for (const br of tryBranches) {
    const rawCat = `https://raw.githubusercontent.com/${owner}/${repo}/${br}/${sub}catalog.json`;
    try {
      const txt = await fetchTextSafe(rawCat, signal);
      const cat = parseCatalogJson(JSON.parse(txt), rawCat, label);
      if (cat) return { sourceUrl, title: cat.title, items: cat.items };
    } catch (e) { if (e?.name === 'AbortError') throw e; }
  }
  // 2) 回退到 GitHub Contents API：无需 catalog.json 也能自动发现仓库里的 .renew.json / .txt 课程文件
  const apiUrl = p => `https://api.github.com/repos/${owner}/${repo}/contents/${encodeURIComponent(p).replace(/%2F/g, '/')}${branch ? `?ref=${encodeURIComponent(branch)}` : ''}`;
  const ghHeaders = { Accept: 'application/vnd.github+json' };
  let entries;
  try { entries = JSON.parse(await fetchTextSafe(apiUrl(path || ''), signal, ghHeaders)); }
  catch (e) {
    if (e?.name === 'AbortError') throw e;
    if (e?.status === 404) throw new Error('找不到该 GitHub 仓库或目录，请确认仓库为公开仓库且路径正确');
    if (e?.status === 403) throw new Error('GitHub 接口请求受限（每小时配额已满），请在仓库根目录放置 catalog.json 或稍后再试');
    throw e;
  }
  if (!Array.isArray(entries)) {
    if (entries?.download_url) return await fetchDirectUrl(entries.download_url, sourceUrl, signal);
    throw new Error('无法读取该目录内容');
  }
  // 仓库目录里如果有 catalog.json 或 index.json，优先读取
  const catEntry = entries.find(e => e.type === 'file' && /^(catalog|index)\.json$/i.test(e.name) && e.download_url);
  if (catEntry) {
    try {
      const cat = parseCatalogJson(JSON.parse(await fetchTextSafe(catEntry.download_url, signal)), catEntry.download_url, label);
      if (cat) return { sourceUrl, title: cat.title, items: cat.items };
    } catch (e) { if (e?.name === 'AbortError') throw e; }
  }
  let items = pickGitHubCourseFiles(entries);
  // 根目录没有课程文件时，自动探测 courses/ 或 content/ 子目录
  if (!items.length && !path) {
    for (const dir of ['courses', 'content']) {
      const subDir = entries.find(e => e.type === 'dir' && e.name.toLowerCase() === dir);
      if (!subDir) continue;
      try {
        const subEntries = JSON.parse(await fetchTextSafe(apiUrl(subDir.path), signal, ghHeaders));
        if (!Array.isArray(subEntries)) continue;
        const subCat = subEntries.find(e => e.type === 'file' && /^(catalog|index)\.json$/i.test(e.name) && e.download_url);
        if (subCat) {
          const cat = parseCatalogJson(JSON.parse(await fetchTextSafe(subCat.download_url, signal)), subCat.download_url, label);
          if (cat) return { sourceUrl, title: cat.title, items: cat.items };
        }
        items = pickGitHubCourseFiles(subEntries);
        if (items.length) break;
      } catch (e) { if (e?.name === 'AbortError') throw e; }
    }
  }
  if (!items.length) throw new Error('仓库里没有找到 .renew.json、.md、课程 .txt 或 catalog.json');
  return { sourceUrl, title: label, items };
}

async function fetchDirectUrl(url, sourceUrl, signal) {
  const name = decodeURIComponent((new URL(url).pathname.split('/').pop() || '课程').replace(/(\.renew\.zip|\.renew\.json|\.renew\.md|\.renew|\.zip|\.json|\.txt|\.md)$/i, ''));
  let pack;
  if (isZipUrl(url)) {
    const { buf } = await fetchBufferSafe(url, signal);
    pack = await parseZipCourse(buf, name);
  } else {
    const txt = await fetchTextSafe(url, signal);
    if (txt.startsWith('PK\x03\x04')) {
      const { buf } = await fetchBufferSafe(url, signal);
      pack = await parseZipCourse(buf, name);
    } else {
      if (txt.trim().startsWith('{')) {
        let d; try { d = JSON.parse(txt); } catch { throw new Error('链接返回的 JSON 格式有误'); }
        const cat = parseCatalogJson(d, url, name);
        if (cat) return { sourceUrl, title: cat.title, items: cat.items };
      }
      pack = parseRemoteCoursePayload(txt, name, url);
    }
  }
  const c = pack.course, st = summarizePackCourse(c);
  const cov = c.cover && !String(c.cover).startsWith('asset:') ? safeImgSrc(resolveRelativeMediaUrl(c.cover, url)) : '';
  return {
    sourceUrl,
    title: c.title || name,
    items: [{
      id: safeId(c.id || ''),
      title: c.title || name,
      cat: c.cat || '',
      color: safeColor(c.color, ''),
      desc: c.desc || '',
      cover: cov,
      chapters: st.chapters,
      sections: st.sections,
      items: st.items,
      images: Object.keys(pack.assets || {}).length,
      url,
      file: name,
      pack,
    }],
  };
}

async function fetchRemoteCatalog(rawInput, signal) {
  const src = parseRemoteSource(rawInput);
  if (src.kind === 'github') return await fetchGitHubSource(src, signal);
  return await fetchDirectUrl(src.url, src.sourceUrl, signal);
}

function remoteCourseStatus(item) {
  if (!item.id) return { kind: 'new', label: '新课程' };
  const old = COURSES.get(item.id);
  if (!old) return { kind: 'new', label: '新课程' };
  if (old.builtin) return { kind: 'copy', label: '另存为新课' };
  return { kind: 'update', label: '可更新' };
}

async function importRemoteItem(item, sourceUrl, signal) {
  let pack = item.pack;
  if (!pack) {
    if (isZipUrl(item.url) || isZipUrl(item.file)) {
      const { buf } = await fetchBufferSafe(item.url, signal);
      pack = await parseZipCourse(buf, item.title);
    } else {
      const txt = await fetchTextSafe(item.url, signal);
      pack = parseRemoteCoursePayload(txt, item.title, item.url);
    }
  }
  const remote = { url: item.url, source: sourceUrl, at: Date.now() };
  const res = importPack(pack, item.title, { silent: true, remote, baseUrl: item.url });
  if (!res) throw new Error(packProblem(pack.course) || pack._errors?.[0] || '课程内容不完整');
  if (res._assetsReady) await res._assetsReady;
  return { ...res, warnCount: (pack._errors || []).length };
}

function remoteImportSheet(initialUrl = '') {
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px"></div>`);
  const s = sheet('从网络导入课程', body);
  let ctl = null, curCatalog = null, picked = new Set();
  s.onclose = () => ctl?.abort();

  const renderStep1 = (urlVal = initialUrl, errMsg = '') => {
    const recents = getRemoteSources();
    body.innerHTML = `<label class="field"><span>课程链接或 GitHub 仓库</span>
      <input class="inp" id="ri-url" type="url" inputmode="url" placeholder="https://github.com/用户名/仓库名 或课程文件链接" value="${esc(urlVal)}" autocomplete="off"></label>
      <p class="small" style="margin:-6px 2px 0">支持 GitHub 公开仓库、<code>catalog.json</code> 目录，或单个 <code>.renew.zip</code> / <code>.renew.json</code> / <code>.md</code> / <code>.txt</code> 课程链接。</p>
      <div class="acts"><button class="btn pri" id="ri-go">${ico('web')}获取课程</button><button class="btn" id="ri-stop" hidden>${ico('stop', '', 'fill')}取消</button></div>
      <div id="ri-msg">${errMsg ? `<p class="small" style="color:var(--bad);margin:0">${esc(errMsg)}</p>` : ''}</div>
      ${recents.length ? `<div class="gh" style="margin-top:4px"><b>最近使用的链接</b></div><div class="group">${recents.map((r, i) => `<div class="rowi ri-hist"><button class="grow" data-ru="${i}" style="text-align:left;min-width:0"><div class="t ell">${esc(r.title)}</div><div class="m ell">${esc(r.url)}</div></button><button class="ibtn" data-rdel="${i}" aria-label="移除" style="color:var(--ink-3)">${ico('x')}</button></div>`).join('')}</div>` : ''}`;
    const inp = $('#ri-url', body), goBtn = $('#ri-go', body), stopBtn = $('#ri-stop', body), msg = $('#ri-msg', body);
    const runFetch = async () => {
      const raw = inp.value.trim(); if (!raw) { inp.focus(); return toast('请先输入链接'); }
      ctl?.abort(); ctl = new AbortController();
      goBtn.disabled = true; stopBtn.hidden = false;
      msg.innerHTML = `<div class="prog"><span class="spin"></span>正在获取课程列表…</div>`;
      try {
        curCatalog = await fetchRemoteCatalog(raw, ctl.signal);
        picked = new Set(curCatalog.items.length <= 3 ? curCatalog.items.map((_, i) => i) : []);
        saveRemoteSource(curCatalog.sourceUrl, curCatalog.title);
        renderStep2();
      } catch (e) {
        if (e?.name === 'AbortError') msg.innerHTML = '';
        else msg.innerHTML = `<p class="small" style="color:var(--bad);margin:0">${esc(e?.message || '获取失败')}</p>`;
        goBtn.disabled = false; stopBtn.hidden = true;
      }
    };
    goBtn.onclick = runFetch;
    stopBtn.onclick = () => ctl?.abort();
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); runFetch(); } };
    $$('[data-ru]', body).forEach(b => b.onclick = () => { inp.value = recents[+b.dataset.ru].url; runFetch(); });
    $$('[data-rdel]', body).forEach(b => b.onclick = e => { e.stopPropagation(); dropRemoteSource(recents[+b.dataset.rdel].url); renderStep1(inp.value); });
    setTimeout(() => inp.focus(), 60);
  };

  const renderStep2 = () => {
    const items = curCatalog.items;
    const metaText = it => {
      const segs = [];
      if (it.cat) segs.push(it.cat);
      if (it.chapters) segs.push(`${it.chapters} 章`);
      if (it.sections) segs.push(`${it.sections} 节`);
      if (it.items) segs.push(`${it.items} 张`);
      if (it.images) segs.push(`${it.images} 张图`);
      if (!segs.length && it.size) segs.push(fmtSize(it.size));
      if (!segs.length && it.file) segs.push(it.file);
      return segs.join(' · ');
    };
    const btnLabel = () => {
      if (!picked.size) return '请选择课程';
      let nNew = 0, nUpd = 0;
      for (const i of picked) { remoteCourseStatus(items[i]).kind === 'update' ? nUpd++ : nNew++; }
      if (nNew && nUpd) return `导入 ${nNew} 门 · 更新 ${nUpd} 门`;
      if (nUpd) return `更新 ${nUpd} 门课程（保留进度）`;
      return `导入 ${nNew} 门课程`;
    };
    body.innerHTML = `<div class="row" style="gap:8px"><div class="grow" style="min-width:0"><b class="ell" style="display:block">${esc(curCatalog.title)}</b><div class="small" style="margin:2px 0 0">共 ${items.length} 门课程 · 同 ID 已安装课程更新时保留进度</div></div>${items.length > 1 ? `<button class="link" id="ri-all">${picked.size === items.length ? '取消全选' : '全选'}</button>` : ''}</div>
      <div class="group ri-list" id="ri-list">${items.map((it, i) => {
        const st = remoteCourseStatus(it), mt = metaText(it), cov = it.cover ? safeImgSrc(it.cover) : '';
        return `<label class="rowi ri-item"><input type="checkbox" data-ri="${i}" ${picked.has(i) ? 'checked' : ''} style="accent-color:var(--accent)">${cov ? `<img class="ri-cov" src="${esc(cov)}" alt="" loading="lazy">` : `<span class="pdot" style="--c:${it.color || 'var(--accent)'}"></span>`}<span class="grow" style="min-width:0"><div class="t">${esc(it.title)}</div>${it.desc ? `<div class="m ell">${esc(it.desc)}</div>` : ''}${mt ? `<div class="m">${esc(mt)}</div>` : ''}</span><span class="pill ${st.kind === 'update' ? 'acc' : ''}">${st.label}</span></label>`;
      }).join('')}</div>
      <div id="ri-prog"></div>
      <div class="acts"><button class="btn" id="ri-back">换个链接</button><button class="btn pri" id="ri-run" ${picked.size ? '' : 'disabled'}>${ico('download')}<span id="ri-lbl">${btnLabel()}</span></button></div>`;
    $$('.ri-cov', body).forEach(im => im.addEventListener('error', () => im.remove(), { once: true }));
    const runBtn = $('#ri-run', body), lbl = $('#ri-lbl', body), prog = $('#ri-prog', body);
    const syncBtn = () => {
      runBtn.disabled = !picked.size; lbl.textContent = btnLabel();
      const allBtn = $('#ri-all', body); if (allBtn) allBtn.textContent = picked.size === items.length ? '取消全选' : '全选';
    };
    $$('[data-ri]', body).forEach(cb => cb.onchange = () => { const i = +cb.dataset.ri; cb.checked ? picked.add(i) : picked.delete(i); syncBtn(); });
    $('#ri-all', body)?.addEventListener('click', () => {
      const wantAll = picked.size < items.length;
      picked = wantAll ? new Set(items.map((_, i) => i)) : new Set();
      $$('[data-ri]', body).forEach(cb => { cb.checked = wantAll; });
      syncBtn();
    });
    $('#ri-back', body).onclick = () => renderStep1(curCatalog.sourceUrl);
    runBtn.onclick = async () => {
      const sel = [...picked].sort((a, b) => a - b); if (!sel.length) return;
      ctl?.abort(); ctl = new AbortController();
      runBtn.disabled = true; $('#ri-back', body).disabled = true;
      $$('[data-ri]', body).forEach(cb => { cb.disabled = true; });
      let imported = 0, updated = 0, lastId = '';
      const failed = [];
      for (let k = 0; k < sel.length; k++) {
        const it = items[sel[k]];
        prog.innerHTML = `<div class="prog"><span class="spin"></span>正在导入 (${k + 1}/${sel.length})：${esc(it.title)}…</div>`;
        try {
          const r = await importRemoteItem(it, curCatalog.sourceUrl, ctl.signal);
          if (r.action === 'updated') updated++; else imported++;
          lastId = r.id;
        } catch (e) {
          if (e?.name === 'AbortError') return;
          failed.push(`${it.title}（${e?.message || '失败'}）`);
        }
      }
      if (imported + updated > 0) {
        s.close();
        const parts = [];
        if (imported) parts.push(`导入 ${imported} 门`);
        if (updated) parts.push(`更新 ${updated} 门（保留进度）`);
        if (failed.length) parts.push(`${failed.length} 门失败`);
        toast(parts.join('，'));
        Nav.tab = 'library';
        Nav.stack = imported + updated === 1 && lastId ? [{ view: 'library' }, { view: 'course', params: { id: lastId } }] : [{ view: 'library' }];
        render(true);
      } else {
        prog.innerHTML = `<p class="small" style="color:var(--bad);margin:0">导入失败：${esc(failed.join('；'))}</p>`;
        runBtn.disabled = false; $('#ri-back', body).disabled = false;
        $$('[data-ri]', body).forEach(cb => { cb.disabled = false; });
      }
    };
  };

  renderStep1(initialUrl);
  return s;
}

async function updateRemoteCourse(c) {
  const url = c?.remote?.url; if (!url) return toast('这门课没有关联网络链接');
  if (!/^https?:\/\//i.test(url)) return toast('链接无效');
  const b = busySheet('从网络更新');
  b.msg(`正在获取「${c.title}」…`);
  try {
    let pack;
    if (isZipUrl(url)) {
      const { buf } = await fetchBufferSafe(url);
      pack = await parseZipCourse(buf, c.title);
    } else {
      const txt = await fetchTextSafe(url);
      pack = parseRemoteCoursePayload(txt, c.title, url);
    }
    b.s.close();
    const res = updateFromPack(c, pack.course, { remote: { ...c.remote, at: Date.now() }, packAssets: pack.assets, baseUrl: url });
    if (res?._assetsReady) await res._assetsReady;
    if (res && pack._errors?.length) setTimeout(() => toast(`课程格式提示：${pack._errors[0]}`), 500);
  } catch (e) {
    b.s.close();
    toast('更新失败：' + (e?.message || '请检查网络'));
  }
}
