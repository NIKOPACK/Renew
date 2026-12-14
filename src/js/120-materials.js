/* ============ 资料库 ============ */
const MATS = new Map(), matText = new Map(), matPdf = new Map();
function loadMats() { MATS.clear(); for (const k of Store.keys('mat/')) MATS.set(k.slice(4), Store.get(k)); }
function saveMat(m) { MATS.set(m.id, m); Store.put('mat/' + m.id, m); }
async function matPages(m) {
  if (matText.has(m.id)) return matText.get(m.id); if (!m.text) return [];
  const b = await Files.get(m.text); if (!b) return []; const j = JSON.parse(await b.text()); matText.set(m.id, j.pages || []); return j.pages || [];
}
async function setMatPages(m, pages) {
  const old = m.text; m.text = await Files.put(new Blob([JSON.stringify({ pages })], { type: 'application/json' }), 'application/json');
  matText.set(m.id, pages); m.pages = pages.length; m.chars = pages.reduce((s, p) => s + p.length, 0);
  m.scanned = m.kind !== 'text' && m.chars / Math.max(1, pages.length) < 40; saveMat(m); if (old) Files.del(old);
}
/* 网页版的 pdf.js 解析放在 Worker 里，不占主线程：worker 文件与页面同源，只要告诉 pdf.js 地址（Worker 起不来时它会自己退回主线程）。
   App（capacitor:// 和 Android 的本地服务）里 Worker 能否正常起来没有在真机上验证过，照旧先当普通脚本加载并在主线程里用 */
async function ensurePdfJs() {
  if (window.pdfjsLib) return; await loadScript(VENDOR.pdf);
  if (NATIVE) await loadScript(VENDOR.pdfWorker);
  pdfjsLib.GlobalWorkerOptions.workerSrc = VENDOR.pdfWorker;
}
/* 所有 PDF 共用一个 Worker：不传的话 pdf.js 每打开一份就新起一个，文档又不销毁，Worker 会一直占着内存 */
let pdfWorker = null;
/** @param {ArrayBuffer} data */
function pdfDoc(data) { pdfWorker ||= new pdfjsLib.PDFWorker(); return pdfjsLib.getDocument({ data, isEvalSupported: false, worker: pdfWorker }).promise; }
async function openPdf(m) {
  if (matPdf.has(m.id)) return matPdf.get(m.id);
  const blob = await Files.get(m.file); if (!blob) throw new Error('原文件不在这台设备上，请在资料页重新选择原文件');
  await ensurePdfJs(); const pdf = await pdfDoc(await blob.arrayBuffer()); matPdf.set(m.id, pdf); return pdf;
}
async function renderPdfPage(pdf, i) {
  const pg = await pdf.getPage(i), vp = pg.getViewport({ scale: 1 }), v2 = pg.getViewport({ scale: Math.min(2, 1400 / vp.width) });
  const cv = document.createElement('canvas'); cv.width = v2.width; cv.height = v2.height;
  await pg.render({ canvasContext: cv.getContext('2d'), viewport: v2 }).promise; return new Promise(r => cv.toBlob(r, 'image/jpeg', .85));
}
async function matPageImages(m, a, b, max) {
  const end = Math.min(b, a + max - 1);
  if (m.kind === 'images') return (await Promise.all((m.imgs || []).slice(a - 1, end).map(r => Files.get(r)))).filter(Boolean);
  if (m.kind !== 'pdf') return [];
  const pdf = await openPdf(m), out = []; for (let i = a; i <= Math.min(end, pdf.numPages); i++) out.push(await renderPdfPage(pdf, i)); return out;
}
function splitPages(text, size = 1800) {
  const paras = String(text).replace(/\r/g, '').split(/\n{2,}/), pages = []; let cur = '';
  for (const p of paras) { if (cur && cur.length + p.length > size) { pages.push(cur.trim()); cur = ''; } cur += p + '\n\n'; while (cur.length > size * 1.6) { pages.push(cur.slice(0, size)); cur = cur.slice(size); } }
  if (cur.trim()) pages.push(cur.trim()); return pages.length ? pages : [''];
}
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
async function ingestFile(f, msg) {
  const ext = (f.name.split('.').pop() || '').toLowerCase(), name = f.name.replace(/\.[^.]+$/, '') || f.name;
  const m = { id: newId('m'), name, ext, size: f.size, createdAt: Date.now(), kind: 'text', pages: 0 };
  if (ext === 'pdf' || f.type === 'application/pdf') {
    m.kind = 'pdf'; msg(`正在读取「${name}」…`); await ensurePdfJs();
    const pdf = await pdfDoc(await f.arrayBuffer()), pages = [];
    for (let i = 1; i <= pdf.numPages; i++) { const tc = await (await pdf.getPage(i)).getTextContent(); pages.push(tc.items.map(x => x.str + (x.hasEOL ? '\n' : '')).join('').replace(/[ \t]+\n/g, '\n').trim()); if (i % 8 === 0 || i === pdf.numPages) msg(`正在提取文字 ${i}/${pdf.numPages} 页…`); }
    msg('正在保存原文件…'); m.file = await Files.put(f, 'application/pdf'); matPdf.set(m.id, pdf); await setMatPages(m, pages);
  } else if (ext === 'docx') {
    msg(`正在读取 Word 文档「${name}」…`);
    if (!window.mammoth) await loadScript(VENDOR.mammoth);
    const r = await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() }); await setMatPages(m, splitPages(r.value));
  } else if (['txt', 'md', 'markdown', 'text', 'csv', 'tsv'].includes(ext) || /^text\//.test(f.type)) {
    const t = await f.text(); m.file = await Files.put(new Blob([t], { type: ext === 'md' || ext === 'markdown' ? 'text/markdown' : 'text/plain' }), ext === 'md' || ext === 'markdown' ? 'text/markdown' : 'text/plain'); await setMatPages(m, splitPages(t));
  } else { toast(`暂不支持的文件类型：${f.name}`); return null; }
  logEvent('导入资料 ' + f.name); saveState(); return m;
}
async function ingestImages(files, name, msg) {
  const m = { id: newId('m'), name: name || `照片资料 ${new Date().toLocaleDateString()}`, ext: 'img', kind: 'images', size: 0, createdAt: Date.now(), imgs: [] };
  for (let i = 0; i < files.length; i++) { msg(`正在保存图片 ${i + 1}/${files.length}…`); const r = await Files.put(files[i], files[i].type || 'image/jpeg'); m.imgs.push(r); m.size += files[i].size; }
  await setMatPages(m, files.map(() => '')); logEvent('导入照片资料 ' + files.length + ' 张'); saveState(); return m;
}
async function ingestText(name, text) { const m = { id: newId('m'), name: name || '粘贴的资料', ext: 'txt', kind: 'text', size: text.length, createdAt: Date.now() }; await setMatPages(m, splitPages(text)); return m; }
function matIcon(m) { return m.kind === 'pdf' ? 'file' : m.kind === 'images' ? 'camera' : 'list'; }
function matMeta(m) {
  const c = m.course && COURSES.get(m.course);
  return [m.kind === 'pdf' ? `PDF · ${m.pages} 页` : m.kind === 'images' ? `${m.pages} 张照片` : `文本 · ${m.pages} 段`, m.size ? fmtSize(m.size) : '', m.file || m.imgs ? Files.where(m.file || m.imgs?.[0]) : '', c ? '→ ' + c.title : ''].filter(Boolean).join(' · ');
}

/* ---- AI 识别扫描版 / 照片文字 ---- */
async function ocrSheet(m) {
  const lim = AI.limits?.images; if (!AI.require()) return; if (!lim) return toast('当前模型不支持图片，请在设置里换成支持图片的模型');
  const pages = await matPages(m), todo = pages.map((t, i) => t.trim() ? null : i + 1).filter(Boolean);
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px"><p class="small" style="margin:0">${todo.length} 页待识别</p><div class="row"><label class="field grow"><span>起始页</span><input class="inp" id="oc-a" inputmode="numeric" value="${todo[0] || 1}"></label><label class="field grow"><span>结束页</span><input class="inp" id="oc-b" inputmode="numeric" value="${Math.min(m.pages, (todo[0] || 1) + 19)}"></label></div><div class="acts"><button class="btn pri" id="oc-go">${ico('wand')}开始识别</button><button class="btn" id="oc-stop" hidden>${ico('stop', '', 'fill')}停止</button></div><div id="oc-out" class="small"></div></div>`);
  const s = sheet('AI 识别文字', body); let stop = false, ctl; s.onclose = () => { stop = true; ctl?.abort(); };
  $('#oc-stop', body).onclick = () => { stop = true; ctl?.abort(); };
  $('#oc-go', body).onclick = async () => {
    const a = Math.max(1, +$('#oc-a', body).value || 1), b = Math.min(m.pages, +$('#oc-b', body).value || a), out = $('#oc-out', body);
    $('#oc-go', body).hidden = true; $('#oc-stop', body).hidden = false; stop = false;
    for (let i = a; i <= b && !stop; i += lim.maxCount) {
      const j = Math.min(b, i + lim.maxCount - 1); out.innerHTML = `<div class="prog"><span class="spin"></span>正在识别第 ${i}-${j} 页…</div>`;
      try {
        const imgs = await matPageImages(m, i, j, lim.maxCount); ctl = new AbortController();
        const { text } = await AI.fn(`下面 ${imgs.length} 张图片依次是资料的第 ${i} 到第 ${i + imgs.length - 1} 页。请逐页完整转写其中的文字：保留标题层级（用 #）、列表和表格（Markdown），公式用 LaTeX（$...$），忽略页眉页脚。每页开头单独一行写 "=== 第N页 ==="（N 为上面的页码）。只输出转写内容。`, { images: imgs, signal: ctl.signal, cache: false });
        const parts = text.split(/^===\s*第\s*(\d+)\s*页\s*===\s*$/m);
        for (let k = 1; k < parts.length; k += 2) { const n = +parts[k]; if (n >= 1 && n <= pages.length) pages[n - 1] = parts[k + 1].trim(); }
        if (parts.length < 3) pages[i - 1] = text.trim();
        await setMatPages(m, pages);
      } catch (e) { out.innerHTML = `<span style="color:var(--bad)">${esc(e?.code ? AI.err(e) : e.message || e)}</span>`; if (e?.code !== 'rate_limited') break; await sleep(15000); }
    }
    if (!stop) out.innerHTML = '识别完成，已保存。'; $('#oc-go', body).hidden = false; $('#oc-stop', body).hidden = true; refresh();
  };
}

/* ---- AI 自动整理：分析目录 → 对应页码 → 逐节生成 ---- */
const DENSITY = { lite: { label: '精简', kp: 3, q: 2, chars: 900 }, std: { label: '标准', kp: 5, q: 5, chars: 550 }, full: { label: '详尽', kp: 6, q: 8, chars: 350 } };
const normT = s => String(s || '').replace(/[\s　·•.,，、:：;；()（）《》<>\[\]【】"'“”‘’\-—_*#|]/g, '').toLowerCase();
function locateSections(list, pages, tocEnd) {
  const np = pages.map(normT); let from = Math.min(tocEnd, Math.max(0, np.length - 1)); const found = [];
  for (const s of list) {
    const full = normT(s.title), core = normT(String(s.title).replace(/^(第\s*[\d一二三四五六七八九十百]+\s*[章节篇部分讲]|[\dA-Za-z]+(\.\d+)*)\s*/, ''));
    let hit = -1;
    for (let i = from; i < np.length; i++) { if ((full.length >= 3 && np[i].includes(full)) || (core.length >= 3 && np[i].includes(core))) { hit = i; break; } }
    found.push(hit); if (hit >= 0) from = hit;
  }
  const diffs = list.map((s, i) => found[i] >= 0 && +s.page ? found[i] + 1 - +s.page : null).filter(x => x != null).sort((a, b) => a - b);
  const offset = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 0;
  const starts = []; let prev = Math.min(pages.length, tocEnd + 1);
  list.forEach((s, i) => { let st = found[i] >= 0 ? found[i] + 1 : +s.page ? +s.page + offset : prev; st = Math.max(1, Math.min(pages.length, st)); if (st < prev && found[i] < 0) st = prev; starts.push(st); prev = st; });
  const ends = starts.map((st, i) => starts.slice(i + 1).find(x => x > st) || pages.length);
  return { starts, ends, offset, hits: found.filter(x => x >= 0).length };
}
function tocMaterial(pages, a, b) { return pages.slice(a - 1, b).map((t, i) => `【第${a + i}页】\n${t}`).join('\n\n'); }
const needsPageImage = (m, text) => m.kind !== 'text' && (!text.trim() || (m.scanned && text.trim().length < 40));
function organizeSheet(m, preset = {}) {
  if (!m.pages) return toast('资料是空的');
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px"></div>`); const s = sheet('AI 整理资料', body); let ctl; s.onclose = () => ctl?.abort();
  const st = {
    mode: /** @type {CourseGenerationJob['mode']} */ (preset.course ? 'fill' : 'new'),
    density: /** @type {CourseGenerationJob['density']} */ ('std'),
    course: preset.course || shownCourses()[0]?.id, tocA: 1, tocB: Math.min(m.pages, m.kind === 'text' ? 6 : 16)
  };
  const step1 = () => {
    body.onchange = null;
    body.innerHTML = `<div class="card card-in" style="display:flex;gap:12px;align-items:center;box-shadow:none;background:var(--surface-2)">${ico(matIcon(m))}<div class="grow"><b>${esc(m.name)}</b><div class="small">${esc(matMeta(m))}${m.scanned ? ' · 扫描版' : ''}</div></div></div>
    <div class="field"><span>整理成</span><div class="seg" id="og-mode"><button data-v="new" aria-pressed="${st.mode === 'new'}">新课程</button><button data-v="fill" aria-pressed="${st.mode === 'fill'}">补充到已有课程</button></div></div>
    ${st.mode === 'new' ? `<div class="row"><label class="field grow"><span>课程名（可空，AI 会起名）</span><input class="inp" id="og-t" value="${esc(st.title || '')}"></label><label class="field grow"><span>分类</span><input class="inp" id="og-c" value="${esc(st.cat || '')}" list="og-cats"><datalist id="og-cats">${[...new Set(shownCourses().map(c => c.cat))].map(c => `<option value="${esc(c)}">`).join('')}</datalist></label></div>`
      : `<label class="field"><span>补充到</span><select class="inp" id="og-course">${shownCourses().map(c => `<option value="${c.id}" ${c.id === st.course ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select></label>`}
    <div class="row"><label class="field grow"><span>目录在第几页起</span><input class="inp" id="og-a" inputmode="numeric" value="${st.tocA}"></label><label class="field grow"><span>到第几页</span><input class="inp" id="og-b" inputmode="numeric" value="${st.tocB}"></label></div>

    <div class="field"><span>内容密度（随资料长度增加）</span><div class="seg" id="og-d">${Object.entries(DENSITY).map(([k, d]) => `<button data-v="${k}" aria-pressed="${st.density === k}">${d.label}<span class="n">约 ${d.chars} 字/点</span></button>`).join('')}</div></div>
    <button class="btn pri block" id="og-go">${ico('wand')}分析目录并对应页码</button><div id="og-out"></div>`;
    $$('#og-mode button', body).forEach(b => b.onclick = () => { keep(); st.mode = b.dataset.v; step1(); });
    $$('#og-d button', body).forEach(b => b.onclick = () => { st.density = b.dataset.v; $$('#og-d button', body).forEach(x => x.setAttribute('aria-pressed', x === b)); });
    $('#og-go', body).onclick = analyze;
  };
  const keep = () => { st.title = $('#og-t', body)?.value.trim() ?? st.title; st.cat = $('#og-c', body)?.value.trim() ?? st.cat; st.course = $('#og-course', body)?.value || st.course; st.tocA = Math.max(1, +$('#og-a', body).value || 1); st.tocB = Math.min(m.pages, Math.max(st.tocA, +$('#og-b', body).value || st.tocA)); };
  const analyze = async () => {
    keep(); if (!AI.require()) return;
    if (!Number.isInteger(st.tocA) || !Number.isInteger(st.tocB) || st.tocA > m.pages) return toast('请检查目录范围');
    const out = $('#og-out', body); out.innerHTML = '<div class="prog"><span class="spin"></span>AI 正在阅读目录…</div>'; $('#og-go', body).disabled = true;
    try {
      const pages = await matPages(m), toc = tocMaterial(pages, st.tocA, st.tocB);
      const useImg = m.scanned && toc.replace(/【第\d+页】|\s/g, '').length < 200;
      if (useImg && st.tocB - st.tocA + 1 > (AI.limits?.images?.maxCount || 0)) throw new Error('目录图片超过模型上限，请缩小目录范围或先识别文字');
      if (!useImg && toc.length > 30000) throw new Error('目录范围超过 3 万字，请缩小目录页范围后再分析');
      const images = useImg ? await matPageImages(m, st.tocA, st.tocB, AI.limits?.images?.maxCount || 5) : [];
      if (useImg && images.length !== st.tocB - st.tocA + 1) throw new Error('目录图片读取不完整，请检查资料');
      if (s.closing) return;
      const src = useImg ? '目录页见附带图片。' : `资料共 ${pages.length} 页（PDF 页码）。以下是第 ${st.tocA}-${st.tocB} 页的文字：\n"""\n${toc}\n"""`;
      ctl = new AbortController();
      if (st.mode === 'new') {
        const r = await AI.fn.json(`你在为手机刷卡学习 App 规划课程。根据下面资料的目录（或开头内容），尽量忠实沿用原书的章节顺序、编号和术语列出章和节。每节粒度适合 10~25 分钟学完（仅在原书子节过于琐碎时适度合并，或单节过长时合理拆分，并保留原书节号便于对照）；每节按目录实际内容列出独立知识点，不限制固定数量；没有足够依据的留空；"page" 填目录上印的该节起始页码（数字，看不到就填 null）。
只输出 JSON：{"title":"课程名","cat":"分类","desc":"一句话简介","chapters":[{"title":"第1章 xxx","sections":[{"title":"1.1 xxx","page":12,"points":["…"]}]}]}
用户给的课程名：${st.title || '无'}；分类：${st.cat || '无'}
${src}`, { signal: ctl.signal, cache: false, ...(images.length ? { images } : {}) });
        if (!Array.isArray(r?.chapters) || !r.chapters.length) throw { code: 'invalid_json' };
        const flat = []; r.chapters.forEach((ch, ci) => (ch.sections?.length ? ch.sections : [{ title: ch.title, page: ch.page, points: [] }]).forEach(x => flat.push({ ci, title: String(x.title), page: x.page, points: (x.points || []).map(String) })));
        const loc = locateSections(flat, pages, st.tocB);
        flat.forEach((x, i) => { x.a = loc.starts[i]; x.b = loc.ends[i]; x.on = true; });
        st.outline = { title: st.title || r.title || m.name, cat: st.cat || r.cat || '我的课程', desc: r.desc || '', chapters: r.chapters.map(ch => String(ch.title)), flat, offset: loc.offset, hits: loc.hits };
      } else {
        const c = COURSES.get(st.course), secs = courseSecs(c);
        const r = await AI.fn.json(`下面是一门课程在 App 里的小节列表（id 和标题），以及一份教材资料的目录。请找出资料中与每个小节对应的内容，给出该节在目录上印的起始页码。资料里没有的小节不要列出。
只输出 JSON：{"map":[{"sec":"小节id","page":12}]}
小节列表：
${secs.map(x => `${x.id} ${CHAPS.get(x.chap).title} / ${x.title}`).join('\n')}
${src}`, { signal: ctl.signal, cache: false, ...(images.length ? { images } : {}) });
        const map = new Map((r?.map || []).filter(x => SECS.has(x.sec)).map(x => [x.sec, x.page]));
        const flat = secs.map(x => ({ sec: x.id, title: x.title, points: x.points, page: map.get(x.id) ?? null, ch: CHAPS.get(x.chap).title }));
        const loc = locateSections(flat, pages, st.tocB);
        flat.forEach((x, i) => { x.a = loc.starts[i]; x.b = loc.ends[i]; x.on = map.has(x.sec); });
        st.outline = { flat, offset: loc.offset, hits: loc.hits };
      }
      sourcePages = pages; step2();
    } catch (e) { out.innerHTML = `<p class="small" style="color:var(--bad)">${esc(e?.code ? AI.err(e) : e.message || e)}</p>`; $('#og-go', body).disabled = false; }
  };
  let sourcePages = [], preview = true;
  const step2 = () => {
    const o = st.outline, n = () => o.flat.filter(x => x.on).length;
    body.innerHTML = `${st.mode === 'new' ? `<div class="row"><label class="field grow"><span>课程名</span><input class="inp" id="o2-t" value="${esc(o.title)}"></label><label class="field grow"><span>分类</span><input class="inp" id="o2-c" value="${esc(o.cat)}"></label></div>` : `<b>补充到「${esc(COURSES.get(st.course).title)}」</b>`}
    <div class="card card-in" style="box-shadow:none;background:var(--surface-2);display:flex;flex-direction:column;gap:8px"><div class="small" style="margin:0">已定位 ${o.hits}/${o.flat.length} 节 · 页码偏移 ${o.offset}</div><div class="row"><span class="small grow" style="margin:0">整体平移页码</span><button class="btn sm" data-shift="-1">−1</button><button class="btn sm" data-shift="1">＋1</button></div></div>
    <div class="menu" id="o2-list" style="max-height:none">${o.flat.map((x, i) => `${st.mode === 'new' && (i === 0 || o.flat[i - 1].ci !== x.ci) ? `<div class="eyebrow" style="padding:10px 14px 4px">${esc(o.chapters[x.ci])}</div>` : st.mode === 'fill' && (i === 0 || o.flat[i - 1].ch !== x.ch) ? `<div class="eyebrow" style="padding:10px 14px 4px">${esc(x.ch)}</div>` : ''}<label style="display:flex;align-items:center;gap:10px;padding:8px 14px;border-top:1px solid var(--line)"><input type="checkbox" data-on="${i}" ${x.on ? 'checked' : ''} style="accent-color:var(--accent)"><span class="grow" style="font-size:14px;font-weight:600;min-width:0">${esc(x.title)}</span><input class="inp num" data-a="${i}" value="${x.a}" inputmode="numeric" style="width:58px;min-height:36px;padding:4px 6px;text-align:center"><span class="muted">–</span><input class="inp num" data-b="${i}" value="${x.b}" inputmode="numeric" style="width:58px;min-height:36px;padding:4px 6px;text-align:center"></label>`).join('')}</div>
    ${st.mode === 'new' ? `<details class="teach-fields"><summary>编辑知识点清单</summary><div class="teach-body">${o.flat.map((x, i) => `<label class="field"><span>${esc(x.title)}</span><textarea class="inp" rows="3" data-points="${i}" placeholder="每行一个知识点">${esc(x.points.join('\n'))}</textarea></label>`).join('')}</div></details>` : ''}
    <label class="row"><input type="checkbox" id="o2-preview" ${preview ? 'checked' : ''}>先保存草稿，逐节核对后加入学习</label>
    <p class="small" style="margin:0">长章节会分批整理。每批完成后保存进度，可随时暂停。</p>
    <div class="acts"><button class="btn" id="o2-back">返回</button><button class="btn pri" id="o2-go">${ico('wand')}开始整理 <span id="o2-n">${n()}</span> 节</button></div>`;
    const sync = () => { preview = $('#o2-preview', body).checked; $$('[data-points]', body).forEach(el => o.flat[+el.dataset.points].points = cardRefs(el.value.split('\n'))); $$('[data-on]', body).forEach(c => o.flat[+c.dataset.on].on = c.checked); $$('[data-a]', body).forEach(c => o.flat[+c.dataset.a].a = Math.max(1, +c.value || 1)); $$('[data-b]', body).forEach(c => o.flat[+c.dataset.b].b = Math.max(1, +c.value || 1)); $('#o2-n', body).textContent = n(); if (st.mode === 'new') { o.title = $('#o2-t', body).value.trim() || o.title; o.cat = $('#o2-c', body).value.trim() || o.cat; } };
    body.onchange = sync;
    $$('[data-shift]', body).forEach(b => b.onclick = () => { sync(); o.flat.forEach(x => { x.a = Math.max(1, Math.min(m.pages, x.a + +b.dataset.shift)); x.b = Math.max(x.a, Math.min(m.pages, x.b + +b.dataset.shift)); }); o.offset += +b.dataset.shift; step2(); });
    $('#o2-back', body).onclick = step1;
    $('#o2-go', body).onclick = async () => {
      sync(); if (!n()) return toast('至少选择一个小节');
      const selected = o.flat.filter(x => x.on);
      if (Runner.job) return toast('请先完成或暂停当前整理任务');
      let count = 0;
      try {
        for (const x of selected) count += bookBatches(m, sourcePages, x, st.density, AI.limits?.images?.maxCount || 0).length;
      } catch (e) { return toast(e.message); }
      if (!await confirmBox('确认整理范围', `已选 ${n()} 节，预计向 AI 服务发送 ${count} 次内容生成请求，按服务商规则计费。${n() > 1 ? '为关联前后小节，每节会附上本任务前面最多 36 个知识点标题。' : ''}整理期间请保持页面打开。`, '开始整理')) return;
      if (s.closing || Runner.job) return;
      let cid = st.course, steps = [];
      if (st.mode === 'new') {
        cid = newId('u'); const chapters = o.chapters.map((t, ci) => ({ id: `${cid}c${ci + 1}`, title: t, sections: [] }));
        o.flat.forEach(x => { const ch = chapters[x.ci]; const sid = `${ch.id}s${ch.sections.length + 1}`; ch.sections.push({ id: sid, title: x.title, points: x.points }); x.sec = sid; });
        const course = { id: cid, title: o.title, cat: o.cat, desc: o.desc || `由资料「${m.name}」整理`, color: PALETTE[COURSES.size % PALETTE.length], chapters: chapters.filter(c => c.sections.length), src: m.id };
        Store.put('course/' + cid, course); addCourse(course, false); coursePlan(cid);
      }
      steps = selected.map(x => ({ sec: x.sec, a: x.a, b: x.b, points: x.points || [], st: 'wait' }));
      m.course = cid; saveMat(m);
      /** @type {CourseGenerationJob} */
      const job = { id: newId('j'), mat: m.id, course: cid, mode: st.mode, preview, density: st.density, title: `${m.name} → ${COURSES.get(cid).title}`, steps, status: 'paused', createdAt: Date.now() };
      Store.put('job/' + job.id, job); logEvent('创建整理任务 ' + job.title); saveState(); s.close();
      Nav.tab = 'library'; Nav.stack = [{ view: 'library' }, { view: 'course', params: { id: cid } }, { view: 'cmats', params: { id: cid } }]; render(true); Runner.run(job.id);
    };
  };
  step1();
}
/** @returns {CourseGenerationJob[]} */
const jobs = () => Store.keys('job/').map(k => Store.get(k)).filter(j => Array.isArray(j?.steps)).sort((a, b) => b.createdAt - a.createdAt);
const saveJob = j => Store.put('job/' + j.id, j);
// 教材按连续的正文或扫描页分组。批次只存文本响应，不把照片或原书再复制进任务文档。
function bookBatches(m, pages, step, density, maxImages) {
  const a = step.a, b = step.b, spans = [], batches = [];
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > m.pages) throw new Error('资料页码范围无效，请检查目录');
  for (let p = a; p <= b; p++) {
    const text = String(pages[p - 1] || '');
    const scan = needsPageImage(m, text);
    const last = spans.at(-1);
    if (last && last.scan === scan && (!scan || p - last.a < maxImages)) last.b = p;
    else spans.push({ scan, a: p, b: p });
  }
  const base = Object.hasOwn(DENSITY, density) ? DENSITY[density] : DENSITY.std;
  const unit = m.kind === 'text' ? '段' : '页';
  const source = (first, last) => `第 ${first}${first === last ? '' : '–' + last} ${unit}`;
  const points = cardRefs(step.points);
  for (const span of spans) {
    const start = Math.floor(points.length * (span.a - a) / (b - a + 1));
    const end = Math.floor(points.length * (span.b - a + 1) / (b - a + 1));
    const outline = points.slice(start, end);
    const pageEnds = [];
    let material = '';
    if (span.scan) {
      if (!maxImages) throw new Error('该范围包含扫描页，请先识别文字或换用支持图片的模型');
    } else {
      const slice = pages.slice(span.a - 1, span.b);
      if (!slice.join('').trim()) throw new Error('所选资料没有可用的正文');
      for (const [i, text] of slice.entries()) {
        material += `【第${span.a + i}${unit}】\n${text}` + (i < slice.length - 1 ? '\n\n' : '');
        pageEnds.push(material.length);
      }
    }
    const kpN = Math.max(base.kp, outline.length, Math.ceil(material.length / base.chars));
    const qN = Math.ceil(kpN * base.q / base.kp);
    let pos = 0, page = 0;
    for (const batch of generationBatches({ points: outline, material, kpN, qN })) {
      if (span.scan) {
        batches.push({ ...batch, scan: span, source: source(span.a, span.b) });
      } else {
        // 文本分批可以在页中断开。按实际覆盖的字符区间标出页码，避免每批都写整节范围。
        while (pageEnds[page] <= pos) page++;
        const first = span.a + page;
        pos += batch.material.length;
        while (pageEnds[page] < pos) page++;
        batches.push({ ...batch, source: source(first, span.a + page) });
      }
    }
  }
  return batches;
}
function jobStatus(job) {
  return job.steps.some(s => !['done', 'skip', 'draft'].includes(s.st)) ? 'paused'
    : job.steps.some(s => s.st === 'draft') ? 'review' : 'done';
}
// 仅使用本任务在前面小节生成的知识点。发送时排除重名和不便精确引用的长标题。
function earlierBookKps(job, step, draftsOnly = false) {
  const list = [], counts = new Map();
  for (const prev of job.steps) {
    if (prev === step) break;
    if (SECS.get(prev.sec)?.course !== job.course) continue;
    const items = prev.st === 'draft' ? prev.draft || [] : !draftsOnly && prev.st === 'done'
      ? (prev.kpIds || []).map(id => ITEMS.get(id)).filter(kp => kp?.sec === prev.sec && visible(kp)) : [];
    for (const it of items) if (it.t === 'kp' && it.title) {
      const key = normKpRef(it.title);
      counts.set(key, (counts.get(key) || 0) + 1);
      list.push({ id: it.id, title: it.title });
    }
  }
  if (draftsOnly) return list;
  return list.filter(kp => counts.get(normKpRef(kp.title)) === 1 && /^[^\n\r|｜；]{1,48}$/u.test(kp.title)).slice(-36);
}
function finishBookStep(step, picked) {
  step.st = 'done'; step.n = picked.length;
  step.kpIds = picked.filter(it => it.t === 'kp').map(it => it.id);
  delete step.draft; delete step.parts; delete step.signature; delete step.prior;
}
/** @param {CourseGenerationJob} job @param {CourseGenerationStep} step */
async function generateBookStep(job, step, m, sec, signal) {
  const pages = await matPages(m);
  const batches = bookBatches(m, pages, step, job.density, AI.limits?.images?.maxCount || 0);
  const signature = h36(JSON.stringify(batches));
  if (step.signature !== signature) {
    step.signature = signature;
    step.parts = [];
    delete step.prior;
  }
  // 续传时沿用首批看到的标题与 ID，即使用户已在另一份草稿里改过标题。
  step.prior ??= earlierBookKps(job, step);
  step.total = batches.length;
  const result = await generateCardBatches(sec, batches, {
    signal, texts: step.parts, prior: step.prior, strict: true, focus: '按所给页段的定义、符号和典型例题编写。不要猜测资料未提供的内容。',
    getImages: async batch => {
      const { a, b } = batch.scan;
      const imgs = await matPageImages(m, a, b, b - a + 1);
      if (imgs.length !== b - a + 1) throw new Error('扫描页读取不完整，请检查资料');
      return imgs;
    },
    checkpoint: () => { if (Store.get('job/' + job.id)) saveJob(job); jobUI(); }
  });
  if (signal.aborted || SECS.get(sec.id) !== sec || !MATS.has(m.id)) throw { code: 'cancelled' };
  const audit = selectedCardAudit(sec, result.items);
  if (step.draft || job.preview || audit.issues.some(x => x.severity === 'error')) {
    step.st = 'draft';
    step.draft = result.items;
    step.msg = auditSummary(audit);
  } else {
    saveItems(sec.id, result.items);
    finishBookStep(step, result.items);
  }
  delete step.parts; delete step.signature; delete step.prior;
}
function previewBookJob(job) {
  const body = h('<div></div>'), s = sheet('核对教材草稿', body);
  const save = () => { job.status = jobStatus(job); saveJob(job); jobUI(); };
  function list() {
    const drafts = job.steps.filter(x => x.st === 'draft');
    if (!drafts.length) return s.close();
    body.innerHTML = `<p class="small">草稿保存在本机，确认后才会加入学习。重新生成会替换该节草稿。</p><div class="menu">${drafts.map((step, i) =>
      `<button data-preview="${i}"><span class="grow">${esc(SECS.get(step.sec)?.title || '小节已删除')}<small>${esc(step.msg)}</small></span>${ico('chev', 'chev')}</button>`).join('')}</div>`;
    $$('[data-preview]', body).forEach(b => b.onclick = () => {
      const step = drafts[+b.dataset.preview], sec = SECS.get(step.sec);
      if (!sec || sec.course !== job.course) return toast('小节已删除');
      const pending = earlierBookKps(job, step, true);
      const detail = sheet(sec.title, '<div id="draft-out"></div><button class="btn block" data-retry>重新生成本节</button>');
      showGenerated($('#draft-out', detail.body), { items: step.draft, errors: [] }, sec, false, detail, picked => {
        finishBookStep(step, picked); save();
      }, items => {
        step.draft = items; step.msg = auditSummary(selectedCardAudit(sec, items)); save();
      }, pending);
      detail.onclose = list;
      $('[data-retry]', detail.body).onclick = async () => {
        if (!await confirmBox('重新生成本节', '使用当前 AI 服务重新整理这一节，成功后替换草稿。', '重新生成')) return;
        if (Runner.job || !AI.require()) return;
        detail.close(); s.close();
        Runner.run(job.id, step);
      };
    });
  }
  list();
}
const Runner = {
  job: null, ctl: null, stop: false,
  async run(id, only = null) {
    if (this.job) return toast('已有整理任务在进行，请等它完成或暂停');
    if (!AI.require()) return;
    const job = Store.get('job/' + id); if (!job) return;
    const m = MATS.get(job.mat), c = COURSES.get(job.course);
    if (!m || !c) return toast('资料或课程已被删除');
    this.job = job; this.stop = false; job.status = 'running'; saveJob(job); jobUI();
    try {
      for (const step of job.steps) {
        if (this.stop) break;
        if (only ? step !== only : ['done', 'skip', 'draft'].includes(step.st)) continue;
        const sec = SECS.get(step.sec);
        if (!sec || sec.course !== c.id) { step.st = 'skip'; continue; }
        step.st = 'run'; step.msg = ''; this.ctl = new AbortController(); jobUI();
        try {
          await generateBookStep(job, step, m, sec, this.ctl.signal);
        } catch (e) {
          step.st = step.draft ? 'draft' : e?.code === 'cancelled' ? 'wait' : 'err';
          step.msg = e?.code ? AI.err(e) : String(e?.message || e);
          if (['auth', 'quota', 'not_granted', 'sampling_disabled', 'session_expired', 'not_declared', 'rate_limited'].includes(e?.code)) this.stop = true;
        }
        if (!Store.get('job/' + id)) break;
        saveJob(job); jobUI();
      }
    } finally {
      job.status = jobStatus(job);
      this.job = null; this.ctl = null;
      if (Store.get('job/' + id)) saveJob(job);
      jobUI();
    }
    if (!Store.get('job/' + id)) return;
    if (job.status === 'done') { toast('整理完成：' + c.title); logEvent('整理完成 ' + job.title); saveState(); }
    else if (job.status === 'review') toast('请在整理任务中核对草稿');
  },
  pause() { this.stop = true; this.ctl?.abort(); }
};
function jobProg(j) { const d = j.steps.filter(x => ['done', 'skip'].includes(x.st)).length; return { d, t: j.steps.length, err: j.steps.filter(x => x.st === 'err').length, items: j.steps.reduce((s, x) => s + (x.n || 0), 0) }; }
function jobUI() {
  updatePill();
  const v = Nav.stack[Nav.stack.length - 1]?.view; if (v === 'materials' || v === 'material' || v === 'cmats') { const y = scrollY; render(false); scrollTo(0, y); }
}
function updatePill() {
  const j = Runner.job, pill = $('#jobpill'), v = Nav.stack[Nav.stack.length - 1]?.view;
  if (j && v !== 'session' && v !== 'materials' && v !== 'cmats' && v !== 'ai') {
    const p = jobProg(j), html = `<span class="spin" style="width:16px;height:16px;border-width:2px"></span><span>AI 整理中 ${p.d}/${p.t}</span>`;
    if (pill) pill.innerHTML = html; else { const el = h(`<button id="jobpill" class="jobpill">${html}</button>`); el.onclick = () => { const jc = Runner.job?.course; jc && COURSES.has(jc) ? go('cmats', { id: jc }) : go('materials'); }; document.body.append(el); }
  } else pill?.remove();
}

/* ---- 资料页 ---- */
function bindJobButtons(v) {
  $$('[data-jpreview]', v).forEach(b => b.onclick = () => previewBookJob(Store.get('job/' + b.dataset.jpreview)));
  $$('[data-jrun]', v).forEach(b => b.onclick = () => Runner.run(b.dataset.jrun));
  $$('[data-jpause]', v).forEach(b => b.onclick = () => Runner.pause());
  $$('[data-jcourse]', v).forEach(b => b.onclick = () => { Nav.tab = 'library'; Nav.stack = [{ view: 'library' }, { view: 'course', params: { id: b.dataset.jcourse } }]; render(true); });
  $$('[data-jdel]', v).forEach(b => b.onclick = async () => { if (await confirmBox('删除任务', '任务进度和未确认的草稿会删除，已保存到课程的内容会保留。', '删除', true)) { Store.drop('job/' + b.dataset.jdel); refresh(); } });
}
function pasteSheet(course) {
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px"><label class="field"><span>名称</span><input class="inp" id="ps-n" placeholder="如：第三章课堂笔记"></label><label class="field"><span>内容</span><textarea class="inp" id="ps-t" style="min-height:240px" placeholder="粘贴内容"></textarea></label><button class="btn pri" id="ps-ok">保存为资料</button></div>`);
  const s = sheet('粘贴资料', body);
  $('#ps-ok', body).onclick = async () => {
    const t = $('#ps-t', body).value; if (!t.trim()) return toast('内容是空的');
    if (/^::\s*(kp|note|choice|multi|tf|qa|cloze|think)\b/m.test(t) || /^@course/m.test(t)) { s.close(); return importCardText(t, $('#ps-n', body).value.trim()); }
    const m = await ingestText($('#ps-n', body).value.trim(), t); if (course) { m.course = course; saveMat(m); } s.close(); go('material', { id: m.id }); toast('已保存，已加入 AI 知识库');
  };
}
function busySheet(title) { const body = h(`<div style="display:flex;flex-direction:column;gap:12px;padding:10px 0 20px"><div class="prog" id="bz"><span class="spin"></span><span>准备中…</span></div></div>`); const s = sheet(title, body); return { s, msg: t => { const el = $('#bz span:last-child', body); if (el) el.textContent = t; } }; }
async function importFiles(files, opt = {}) {
  if (!files.length) return;
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  const imgs = sorted.filter(f => /^image\//.test(f.type)), others = sorted.filter(f => !/^image\//.test(f.type));
  const b = busySheet('导入'), made = [], courseTexts = [];
  try {
    for (const f of others) {
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (ext === 'zip' || ext === 'renew' || /zip/i.test(f.type)) {
        b.msg('正在解压 ' + f.name);
        const baseName = f.name.replace(/\.(?:renew\.zip|renew|zip)$/i, '');
        const pack = await parseZipCourse(await f.arrayBuffer(), baseName);
        const res = importPack(pack, baseName);
        if (res?._assetsReady) await res._assetsReady;
        if (res && pack._errors?.length) setTimeout(() => toast(`课程格式提示：${pack._errors[0]}`), 400);
        continue;
      }
      if (ext === 'json') {
        b.msg('正在读取 ' + f.name);
        const data = JSON.parse(await f.text());
        if (isCoursePack(data)) {
          const res = importPack(data);
          if (res?._assetsReady) await res._assetsReady;
          continue;
        }
        if (isBackup(data)) { b.s.close(); return importData(data); }
        toast('无法识别的 JSON 文件：' + f.name); continue;
      }
      if (['csv', 'tsv'].includes(ext)) { const t = await f.text(); b.s.close(); return csvImportSheet(t, f.name); }
      if (['txt', 'md', 'markdown'].includes(ext)) {
        const t = await f.text();
        if (isCourseDSLText(t)) {
          courseTexts.push({ name: f.name.replace(/(\.renew)?\.[^.]+$/, ''), text: t });
          continue;
        }
      }
      const m = await ingestFile(f, b.msg); if (m) made.push(m);
    }
    // 同时选中课程源码（.md / .txt）与本地配图时，把源码引用到的图片打包为课程资产
    let looseImgs = imgs;
    if (courseTexts.length && imgs.length) {
      const imgByName = new Map();
      for (const im of imgs) {
        imgByName.set(im.name, im);
        imgByName.set(im.name.toLowerCase(), im);
      }
      const usedImgs = new Set();
      const matchedAssets = {};
      const matchFile = raw => {
        const clean = String(raw || '').trim().split(/[?#]/)[0];
        const base = clean.split('/').pop();
        return base && (imgByName.get(base) || imgByName.get(base.toLowerCase()));
      };
      const hasCourse = courseTexts.some(x => /^@course|^@chapter/m.test(x.text) || /^\s*(?:\ufeff)?---[\s\S]{1,1200}\n---/m.test(x.text));
      const groups = [];
      if (hasCourse) {
        const byId = new Map(); let lastId = '';
        for (const x of courseTexts) {
          const m = x.text.match(/^@course\s+([^\s|]+)/m) || x.text.match(/^id\s*:\s*["']?([^\s"'\n]+)/m);
          const id = m ? m[1] : (lastId || x.name); lastId = id;
          const g = byId.get(id) || { name: x.name, parts: [] }; g.parts.push(x.text); byId.set(id, g);
        }
        groups.push(...byId.values());
      } else groups.push({ name: courseTexts[0].name, parts: courseTexts.map(x => x.text) });
      const ensurePackAsset = async (im, prefix = 'a') => {
        if (!im._assetKey) {
          const blob = await shrinkImage(im, prefix === 'cov' ? 960 : 1600);
          im._assetKey = prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
          matchedAssets[im._assetKey] = { type: blob.type || 'image/jpeg', data: await blobToB64(blob), name: im.name };
          usedImgs.add(im);
        }
        return 'asset:' + im._assetKey;
      };
      for (const g of groups) {
        const txt = g.parts.join('\n\n');
        if (!/^@course|^@chapter|^\s*(?:\ufeff)?---/m.test(txt)) { importCardText(txt, g.name); continue; }
        const c = parseCourseDSL(txt), errs = c._errors || [];
        if (!c.title) c.title = g.name || '导入的课程';
        if (c.cover) { const im = matchFile(c.cover); if (im) c.cover = await ensurePackAsset(im, 'cov'); }
        const pend = [];
        mapCourseMedia(c, raw => { const im = matchFile(raw); if (im) pend.push(im); return raw; });
        for (const im of pend) await ensurePackAsset(im);
        mapCourseMedia(c, raw => { const im = matchFile(raw); return im && im._assetKey ? 'asset:' + im._assetKey : raw; });
        let total = 0;
        c.chapters.forEach(ch => ch.sections.forEach(s => { total += s.items.length; }));
        if (!total && !c.chapters.length) { toast(errs[0] || '没有解析出课程内容'); continue; }
        c._rekey = 1;
        const res = importPack({ format: 'renew-course', v: courseFormatVersion(c), course: c, assets: matchedAssets }, g.name);
        if (res?._assetsReady) await res._assetsReady;
        if (res && errs.length) setTimeout(() => toast(`课程格式提示：${errs[0]}`), 400);
      }
      courseTexts.length = 0;
      looseImgs = imgs.filter(im => !usedImgs.has(im));
    }
    if (looseImgs.length) made.push(await ingestImages(looseImgs, '', b.msg));
  } catch (e) { b.s.close(); return toast('导入失败：' + (e.message || e)); }
  b.s.close();
  if (courseTexts.length) {
    // 多文件课程（如 1-ch1.txt、2-ch2.txt 以 @course id 续写）：按文件名顺序合并，同一门课一次性导入
    const hasCourse = courseTexts.some(x => /^@course|^@chapter/m.test(x.text));
    if (hasCourse) {
      const byId = new Map(); let lastId = '';
      for (const x of courseTexts) {
        const m = x.text.match(/^@course\s+([^\s|]+)/m);
        const id = m ? m[1] : (lastId || x.name);
        lastId = id;
        const g = byId.get(id) || { name: x.name, parts: [] };
        g.parts.push(x.text); byId.set(id, g);
      }
      for (const g of byId.values()) importCardText(g.parts.join('\n\n'), g.name);
    } else {
      importCardText(courseTexts.map(x => x.text).join('\n\n'), courseTexts[0].name);
    }
  }
  if (opt.course) for (const m of made) { m.course = opt.course; saveMat(m); }
  if (made.length === 1) { go('material', { id: made[0].id }); toast('已导入，已加入 AI 知识库'); }
  else if (made.length) { refresh(); toast(`已导入 ${made.length} 份资料到 AI 知识库`); }
}

/* ---- 资料详情 ---- */
let matPageFrom = 0;
async function pageSheet(m, i) {
  const pages = await matPages(m), body = h(`<div style="display:flex;flex-direction:column;gap:12px"><div id="pg-img"></div><div class="md" style="font-size:15px">${pages[i]?.trim() ? md(pages[i]) : '<p class="small">这一页没有提取到文字。</p>'}</div><div class="acts"><button class="btn sm" id="pg-prev" ${i ? '' : 'disabled'}>上一页</button><button class="btn sm" id="pg-next" ${i < pages.length - 1 ? '' : 'disabled'}>下一页</button></div></div>`);
  const s = sheet(`第 ${i + 1} ${m.kind === 'text' ? '段' : '页'}`, body);
  $('#pg-prev', body).onclick = () => { s.close(); pageSheet(m, i - 1); }; $('#pg-next', body).onclick = () => { s.close(); pageSheet(m, i + 1); };
  if (m.kind !== 'text') {
    try {
      const [img] = await matPageImages(m, i + 1, i + 1, 1); if (!img || s.closing) return; // 图还没出来弹层就关了
      const u = URL.createObjectURL(img); s.onclose = () => URL.revokeObjectURL(u);
      $('#pg-img', body).innerHTML = `<img alt="第 ${i + 1} 页" src="${u}" style="width:100%;border-radius:12px;border:1px solid var(--line)">`;
    } catch {}
  }
}
async function openOriginal(m) {
  try { const ref = m.file || m.imgs?.[0]; const b = await Files.get(ref); if (!b) throw new Error('原文件不在这台设备上'); window.open(URL.createObjectURL(b), '_blank'); }
  catch (e) { toast(e.message || '无法打开原文件'); }
}
