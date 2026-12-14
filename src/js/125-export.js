/* ============ 导出 ============ */
const stripItem = it => {
  const o = {};
  for (const k of ['id', 't', 'title', 'imp', 'q', 'd', 'o', 'a', 'x', 'st', 'pr', 'src', 'of', 'unk', 'kpsBy']) if (it[k] !== undefined) o[k] = it[k];
  const lines = cardMetaLines(it).map(line => CARD_ATTR.exec(line)).filter(Boolean);
  const meta = cardAttributes(it.t, lines).attrs.meta;
  if (meta) o.meta = meta;
  for (const key of it.t === 'kp' ? ['requires', 'related'] : ['kps']) {
    const refs = cardRefs(it[key]), missing = cardRefs(it.unresolved?.[key]);
    if (refs.length) o[key] = refs;
    if (missing.length) (o.unresolved ||= {})[key] = missing;
  }
  return o;
};
function courseKpRefMap(cOrSec) {
  const m = new Map();
  const add = list => { for (const it of list || []) if (it?.t === 'kp' && it.id) m.set(it.id, cardKey(it.id) || it.title); };
  if (Array.isArray(cOrSec?.chapters)) {
    for (const ch of cOrSec.chapters) for (const s of ch.sections || []) add(SECS.get(s.id) ? secItems(s) : s.items);
  } else if (cOrSec) add(SECS.get(cOrSec.id) ? secItems(cOrSec) : cOrSec.items);
  return m;
}
function coursePack(c, withProg) {
  const course = {
    id: c.id, title: c.title, cat: c.cat, color: c.color, desc: c.desc,
    ...(c.cover ? { cover: c.cover } : {}),
    ...(c.icon ? { icon: c.icon } : {}),
    ...(c.author ? { author: c.author } : {}),
    ...(c.source ? { source: c.source } : {}),
    chapters: c.chapters.map(ch => ({ id: ch.id, title: ch.title, sections: ch.sections.map(s => ({ id: s.id, title: s.title, points: s.points || [], items: secItems(s).map(stripItem) })) }))
  };
  const assets = {};
  if (isPlainObj(c.assets)) {
    for (const k of scanCourseAssetKeys(course)) {
      const ref = c.assets[k];
      if (ref?.u) assets[k] = { url: ref.u };
    }
  }
  const hasV2 = !!(course.cover || course.icon || course.author || course.source || Object.keys(assets).length);
  const pack = { format: 'renew-course', v: courseFormatVersion(course, hasV2 ? 2 : 1), exportedAt: new Date().toISOString(), course };
  if (Object.keys(assets).length) pack.assets = assets;
  if (withProg) { pack.progress = {}; for (const s of courseSecs(c)) for (const it of secItems(s)) { const st = getSt(it); if (st) pack.progress[it.id] = st; } }
  return pack;
}
async function coursePackWithAssets(c, withProg) {
  const pack = coursePack(c, withProg);
  if (!isPlainObj(c.assets) || typeof Files === 'undefined') return pack;
  const assets = { ...(pack.assets || {}) };
  for (const k of scanCourseAssetKeys(pack.course)) {
    const ref = c.assets[k];
    if (!ref || ref.u) continue;
    try {
      const blob = await Files.get(ref);
      if (!blob || blob.size > 8e6) continue;
      assets[k] = { type: blob.type || 'image/jpeg', data: await blobToB64(blob) };
    } catch {}
  }
  if (Object.keys(assets).length) { pack.v = Math.max(pack.v, 2); pack.assets = assets; }
  return pack;
}
const texForAnki = s => String(s || '').replace(/\$\$([\s\S]+?)\$\$/g, '\\[$1\\]').replace(/\$([^$\n]+?)\$/g, '\\($1\\)');
function itemMD(it, n) {
  const L = [];
  if (it.t === 'kp') { L.push(`### ${it.title || '知识点'}${it.imp >= 2 ? ' ⭐' : ''}`, '', it.q, ''); if (it.d) L.push('**详解**', '', it.d, ''); return L.join('\n'); }
  L.push(`#### 练习 ${n}（${TYPE_LABEL[it.t]}）`, '', it.title && it.t === 'think' ? `**${it.title}**\n\n${it.q}` : it.q.replace(/\{\{([\s\S]+?)\}\}/g, '____'), '');
  if (it.o) L.push(it.o.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('\n'), '');
  if (it.t === 'think' && it.st?.length) L.push('**思路提示**', '', it.st.map((s, i) => `${i + 1}. ${s}`).join('\n'), '');
  const ans = it.t === 'qa' || it.t === 'think' ? it.a : it.t === 'cloze' ? (it.q.match(/\{\{([\s\S]+?)\}\}/g) || []).map(x => x.slice(2, -2)).join('；') : ansText(it);
  if (ans) L.push(`**答案**：${ans}`, '');
  if (it.x) L.push('**解答**', '', it.x, '');
  return L.join('\n');
}
function sectionMD(s, lvl = '##') { const kps = secKps(s), qs = secQs(s); return [`${lvl} ${s.title}`, '', ...kps.map(it => itemMD(it)), qs.length ? '### 本节练习\n' : '', ...qs.map((it, i) => itemMD(it, i + 1))].join('\n'); }
function courseMD(c) { return [`# ${c.title}`, '', c.desc ? `> ${c.desc}\n` : '', ...c.chapters.map(ch => [`# ${ch.title}`, '', ...ch.sections.map(s => sectionMD(s))].join('\n'))].join('\n'); }
function ankiTSV(c) {
  const clean = s => texForAnki(s).replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
  const rows = ['#separator:tab', '#html:true', '#tags column:3'];
  for (const s of courseSecs(c)) for (const it of secItems(s)) {
    let front, back;
    if (it.t === 'kp') { front = it.title || plain(it.q).slice(0, 30); back = it.q + (it.d ? '\n\n' + it.d : ''); }
    else { front = (it.title ? it.title + '\n' : '') + it.q.replace(/\{\{([\s\S]+?)\}\}/g, '____') + (it.o ? '\n' + it.o.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join('\n') : ''); back = '答案：' + (it.t === 'qa' || it.t === 'think' ? it.a || '' : it.t === 'cloze' ? (it.q.match(/\{\{([\s\S]+?)\}\}/g) || []).map(x => x.slice(2, -2)).join('；') : ansText(it)) + (it.x ? '\n\n' + it.x : ''); }
    rows.push([clean(front), clean(back), `${c.title}::${s.title}`.replace(/\s+/g, '_')].join('\t'));
  }
  return rows.join('\n');
}
function sectionDSL(s, kpMap = courseKpRefMap(s)) {
  const learn = learnItems(s), prac = practiceItems(s);
  const parts = learn.map(it => itemToDSL(it, kpMap));
  // 若存在随堂小测（learn 中有题目）或存在本节练习，显式写出 @practice，保证导出再导入时学习/练习划分无损还原
  if (prac.length || learn.some(isQ)) { parts.push('@practice'); parts.push(...prac.map(it => itemToDSL(it, kpMap))); }
  return parts.join('\n\n');
}
function courseDSL(c) {
  const kpMap = courseKpRefMap(c);
  const head = [`@course ${c.id} | ${c.title} | ${c.color} | ${c.cat} | ${c.desc || ''}`];
  if (c.cover) head.push(`@cover ${c.cover}`);
  if (c.icon) head.push(`@icon ${c.icon}`);
  if (c.author) head.push(`@meta author: ${c.author}`);
  if (c.source) head.push(`@meta source: ${c.source}`);
  return [head.join('\n'), ...c.chapters.map(ch => [`\n@chapter ${ch.id} | ${ch.title}`, ...ch.sections.map(s => { const body = sectionDSL(s, kpMap); return body ? `@section ${s.title}\n\n${body}` : `@section ${s.title}`; })].join('\n'))].join('\n');
}
function courseSourceMD(c) {
  const kpMap = courseKpRefMap(c);
  const yq = s => JSON.stringify(String(s ?? ''));
  const fm = ['---', `id: ${c.id}`, `title: ${yq(c.title)}`, `color: ${yq(c.color)}`, `cat: ${yq(c.cat)}`, `desc: ${yq(c.desc || '')}`];
  if (c.cover) fm.push(`cover: ${yq(c.cover)}`);
  if (c.icon) fm.push(`icon: ${yq(c.icon)}`);
  if (c.author) fm.push(`author: ${yq(c.author)}`);
  if (c.source) fm.push(`source: ${yq(c.source)}`);
  fm.push('---');
  return [fm.join('\n'), ...c.chapters.map(ch => [`\n# ${ch.title} {#${ch.id}}`, ...ch.sections.map(s => { const body = sectionDSL(s, kpMap); return body ? `\n## ${s.title}\n\n${body}` : `\n## ${s.title}`; })].join('\n'))].join('\n');
}
const MIME_EXT = { 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif' };
async function collectCourseExportAssets(c) {
  const out = new Map();
  if (!isPlainObj(c.assets)) return out;
  const usedPaths = new Set();
  for (const k of scanCourseAssetKeys(c)) {
    const ref = c.assets[k];
    if (!ref) continue;
    let blob = null;
    if ((ref.l || ref.a || ref.m) && typeof Files !== 'undefined') {
      try { blob = await Files.get(ref); } catch {}
    } else if (ref.u && !/^https?:\/\//i.test(ref.u) && typeof fetch === 'function') {
      try { const r = await fetch(ref.u); if (r.ok) blob = await r.blob(); } catch {}
    }
    if (!blob) continue;
    const mime = SAFE_IMG_MIME_RE.test(blob.type || '') ? blob.type.toLowerCase() : 'image/jpeg';
    const ext = MIME_EXT[mime] || '.jpg';
    const base = c.cover === 'asset:' + k ? 'cover' : k;
    let relPath = `assets/${base}${ext}`, n = 2;
    while (usedPaths.has(relPath)) relPath = `assets/${base}-${n++}${ext}`;
    usedPaths.add(relPath);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    out.set(k, { key: k, path: relPath, type: mime, bytes });
  }
  return out;
}
async function courseZipBlob(c, withProg = false) {
  const expAssets = await collectCourseExportAssets(c);
  const cloned = clone(c);
  mapCourseMedia(cloned, raw => raw.startsWith('asset:') && expAssets.has(raw.slice(6)) ? expAssets.get(raw.slice(6)).path : raw);
  const courseMd = courseSourceMD(cloned);
  const pack = coursePack(c, withProg);
  pack.v = Math.max(pack.v, 2);
  pack.mdSig = h36(courseMd);
  if (expAssets.size) {
    pack.assets = { ...(pack.assets || {}) };
    for (const [k, a] of expAssets) pack.assets[k] = { type: a.type, path: a.path };
  }
  const entries = [
    { name: 'course.md', data: courseMd },
    { name: 'course.json', data: JSON.stringify(pack) },
    ...[...expAssets.values()].map(a => ({ name: a.path, data: a.bytes, store: true }))
  ];
  return Zip.pack(entries);
}
async function courseMDExport(c) {
  const expAssets = await collectCourseExportAssets(c);
  const safe = s => s.replace(/[\\/:*?"<>|]/g, '_');
  let mdTxt = courseMD(c);
  if (!expAssets.size) return Files.save(safe(c.title) + '.md', mdTxt, 'text/markdown');
  mdTxt = mapCourseMediaText(mdTxt, raw => raw.startsWith('asset:') && expAssets.has(raw.slice(6)) ? expAssets.get(raw.slice(6)).path : raw);
  if (c.cover && c.cover.startsWith('asset:') && expAssets.has(c.cover.slice(6))) {
    mdTxt = `![封面](${expAssets.get(c.cover.slice(6)).path})\n\n` + mdTxt;
  }
  const blob = await Zip.pack([
    { name: `${safe(c.title)}.md`, data: mdTxt },
    ...[...expAssets.values()].map(a => ({ name: a.path, data: a.bytes, store: true }))
  ]);
  return Files.save(safe(c.title) + '-讲义.zip', blob, 'application/zip');
}
function exportSheet(c, sec) {
  const safe = s => s.replace(/[\\/:*?"<>|]/g, '_');
  const items = sec ? [
    { icon: 'file', label: 'Markdown', run: () => Files.save(safe(sec.title) + '.md', sectionMD(sec, '#'), 'text/markdown') },
    { icon: 'list', label: '卡片文本', run: () => Files.save(safe(sec.title) + '.txt', sectionDSL(sec), 'text/plain') }
  ] : [
    { icon: 'book', label: '课程压缩包（.renew.zip，含图片）', run: async () => Files.save(safe(c.title) + '.renew.zip', await courseZipBlob(c, false), 'application/zip') },
    { icon: 'sync', label: '课程压缩包（含进度与图片）', run: async () => Files.save(safe(c.title) + '-含进度.renew.zip', await courseZipBlob(c, true), 'application/zip') },
    { icon: 'file', label: 'Markdown 讲义', run: () => courseMDExport(c) },
    { icon: 'download', label: '课程包 JSON（.renew.json）', run: async () => Files.save(safe(c.title) + '.renew.json', JSON.stringify(await coursePackWithAssets(c, false)), 'application/json') },
    { icon: 'edit', label: 'Markdown 源码（.md）', run: () => Files.save(safe(c.title) + '.renew.md', courseSourceMD(c), 'text/markdown') },
    { icon: 'layers', label: 'Anki', run: () => Files.save(safe(c.title) + '-anki.txt', ankiTSV(c), 'text/plain') },
    { icon: 'list', label: '卡片文本（.txt）', run: () => Files.save(safe(c.title) + '.txt', courseDSL(c), 'text/plain') }
  ];
  menuSheet('导出「' + (sec ? sec.title : c.title) + '」', items);
}
