/* ============ 导入课程 ============ */
/* 课程包与完整备份的识别（兼容改名前「学流」导出的文件） */
const isCoursePack = d => ['renew-course', 'xueliu-course'].includes(d?.format) && !!d.course;
const isBackup = d => ['renew', 'xueliu'].includes(d?.app) && !!d.docs;
/* 过滤外部课程包里结构残缺的卡片，避免损坏或恶意 JSON 导致渲染崩溃 */
const validPackItem = it => isPlainObj(it) && TYPES.includes(it.t) && ((it.t !== 'choice' && it.t !== 'multi') || (Array.isArray(it.o) && it.o.length >= 2));
function importPack(pack, name, opt = {}) {
  const src = pack.course; if (!src?.chapters) { if (!opt.silent) toast('课程包内容不完整'); return null; }
  const srcId = safeId(src.id);
  const old = srcId && COURSES.get(srcId);
  if (old && !old.builtin && !pack._copy) {
    if (opt.silent) return updateFromPack(old, src, opt);
    menuSheet(`已经有「${old.title}」`, [
      { icon: 'sync', label: '更新（保留进度）', run: () => updateFromPack(old, src, opt) },
      { icon: 'plus', label: '另存一份', run: () => importPack({ ...pack, _copy: 1 }, name, opt) }
    ]);
    return null;
  }
  const exists = !!(srcId && COURSES.has(srcId)), cid = exists || !srcId ? newId('u') : srcId, idMap = {}, used = new Set(ITEMS.keys());
  const title = String(src.title || name || '导入的课程');
  const course = { id: cid, title: title + (exists ? '（导入）' : ''), cat: String(src.cat || '我的课程'), desc: String(src.desc || ''), color: safeColor(src.color, PALETTE[COURSES.size % PALETTE.length]), ...(opt.remote ? { remote: opt.remote } : {}), chapters: [] };
  src.chapters.forEach((ch, ci) => {
    const chId = `${cid}c${ci + 1}`, chap = { id: chId, title: String(ch.title || `第${ci + 1}章`), sections: [] };
    (ch.sections || []).forEach((s, si) => { const sid = `${chId}s${si + 1}`; chap.sections.push({ id: sid, title: String(s.title || `第${si + 1}节`), points: Array.isArray(s.points) ? s.points.map(String) : [] });
      const items = (s.items || []).filter(validPackItem).map(it => {
        const rawId = safeId(it.id);
        const nid = !exists && rawId && !used.has(rawId) ? (used.add(rawId), rawId) : stableCardId(sid, it, used);
        if (it.id) idMap[it.id] = nid;
        return { ...stripItem(it), id: nid };
      });
      if (items.length) Store.put('sec/' + sid, { items }); });
    course.chapters.push(chap);
  });
  Store.put('course/' + cid, course); addCourse(course, false);
  for (const ch of course.chapters) for (const s of ch.sections) for (const it of Store.get('sec/' + s.id)?.items || []) addItem(it, SECS.get(s.id), false);
  if (isPlainObj(pack.progress)) { const d = srsDoc(cid); for (const [oid, st] of Object.entries(pack.progress)) if (idMap[oid] && isPlainObj(st)) d.c[idMap[oid]] = st; saveSrs(cid); }
  coursePlan(cid); logEvent('导入课程 ' + course.title); saveState();
  if (!opt.silent) {
    toast(`已导入「${course.title}」`); Nav.tab = 'library'; Nav.stack = [{ view: 'library' }, { view: 'course', params: { id: cid } }]; render(true);
  }
  return { action: 'imported', id: cid, title: course.title };
}
/* 用课程包更新已有课程：卡片 id 不变，学习记录（按卡片 id 保存）、笔记、收藏自然保留 */
function updateFromPack(old, src, opt = {}) {
  const cid = old.id, keep = new Set();
  for (const sec of courseSecs(old)) { for (const it of sec.items) ITEMS.delete(it.id); SECS.delete(sec.id); }
  old.chapters.forEach(ch => CHAPS.delete(ch.id)); COURSES.delete(cid);
  const used = new Set(ITEMS.keys());
  const prevDoc = Store.get('course/' + cid) || {};
  const course = { ...prevDoc, id: cid, title: String(src.title || old.title), cat: String(src.cat || old.cat), desc: String(src.desc ?? old.desc), color: safeColor(src.color, old.color), ...(opt.remote ? { remote: opt.remote } : {}), chapters: [] };
  src.chapters.forEach((ch, ci) => {
    const chId = `${cid}c${ci + 1}`, chap = { id: chId, title: String(ch.title || `第${ci + 1}章`), sections: [] };
    (ch.sections || []).forEach((s, si) => { const sid = `${chId}s${si + 1}`; chap.sections.push({ id: sid, title: String(s.title || `第${si + 1}节`), points: Array.isArray(s.points) ? s.points.map(String) : [] }); keep.add('sec/' + sid);
      const items = (s.items || []).filter(validPackItem).map(it => {
        const rawId = safeId(it.id);
        const nid = rawId && !used.has(rawId) ? (used.add(rawId), rawId) : stableCardId(sid, it, used);
        return { ...stripItem(it), id: nid };
      });
      if (items.length) Store.put('sec/' + sid, { items }); else Store.drop('sec/' + sid); });
    course.chapters.push(chap);
  });
  for (const k of Store.keys('sec/' + cid + 'c')) if (!keep.has(k)) Store.drop(k);
  Store.put('course/' + cid, course); addCourse(course, false);
  for (const ch of course.chapters) for (const s of ch.sections) for (const it of Store.get('sec/' + s.id)?.items || []) addItem(it, SECS.get(s.id), false);
  logEvent('更新课程 ' + course.title); saveState();
  if (!opt.silent) {
    toast(`已更新「${course.title}」，学习进度已保留`); Nav.tab = 'library'; Nav.stack = [{ view: 'library' }, { view: 'course', params: { id: cid } }]; render(true);
  }
  return { action: 'updated', id: cid, title: course.title };
}
function parseCourseDSL(text) {
  const course = { title: '', cat: '我的课程', color: '', desc: '', chapters: [] }, errors = [];
  const chapById = new Map();
  let ch = null, sec = null, buf = [];
  const flush = () => {
    if (sec && buf.length) {
      const r = parseDSL(buf.join('\n'), 'tmp');
      sec.items.push(...r.items);
      for (const e of r.errors) errors.push(`${sec.title} · ${e}`);
    }
    buf = [];
  };
  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    const l = raw.replace(/\s+$/, '');
    if (l.startsWith('#!')) continue;
    if (l.startsWith('@course')) {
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
    if (l.startsWith('@chapter')) {
      flush();
      const p = l.slice(8).split('|').map(x => x.trim()), chId = p[0], chTitle = p[1] || p[0];
      const prev = chId && chapById.get(chId);
      if (prev) ch = prev;
      else { ch = { title: chTitle, sections: [] }; course.chapters.push(ch); if (chId) chapById.set(chId, ch); }
      sec = null;
      continue;
    }
    if (l.startsWith('@section')) { flush(); if (!ch) { ch = { title: '第1章', sections: [] }; course.chapters.push(ch); } sec = { title: l.slice(8).trim(), items: [] }; ch.sections.push(sec); continue; }
    if (!sec && /^::/.test(l)) { if (!ch) { ch = { title: '第1章', sections: [] }; course.chapters.push(ch); } sec = { title: ch.title, items: [] }; ch.sections.push(sec); }
    buf.push(l);
  }
  flush();
  Object.defineProperty(course, '_errors', { value: errors, enumerable: false });
  return course;
}
function importCardText(text, name) {
  if (/^@course|^@chapter/m.test(text)) {
    const c = parseCourseDSL(text), errs = c._errors || [];
    if (!c.title) c.title = name || '导入的课程';
    let total = 0;
    c.chapters.forEach(ch => ch.sections.forEach(s => { total += s.items.length; s.items.forEach(it => delete it.id); }));
    if (!total && !c.chapters.length) return toast(errs.length ? `导入失败：${errs[0]}` : '没有解析出课程内容');
    importPack({ course: c }, name);
    if (errs.length) setTimeout(() => toast(`已跳过 ${errs.length} 张格式有误的卡片：${errs[0]}`), 400);
    return;
  }
  pickSection('导入到哪一节？', sid => { const s = sheet('导入到「' + SECS.get(sid).title + '」', `<div id="ic-out"></div>`); showGenerated($('#ic-out', s.body), parseDSL(text, sid, 'i'), SECS.get(sid), false, s); });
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

/* 解析单份课程文本（.renew.json / 裸课程 JSON / 课程 DSL .txt），返回标准化课程包 */
function parseRemoteCoursePayload(text, fallbackName) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('课程文件为空');
  if (raw[0] === '{') {
    let d; try { d = JSON.parse(raw); } catch { throw new Error('JSON 格式有误'); }
    if (isCoursePack(d)) return d;
    if (isPlainObj(d) && Array.isArray(d.chapters) && d.title) return { format: 'renew-course', v: 1, course: d };
    throw new Error('该 JSON 不是温新课程包');
  }
  if (/^@course|^@chapter/m.test(raw)) {
    const c = parseCourseDSL(raw), errs = c._errors || [];
    if (!c.title) c.title = fallbackName || '导入的课程';
    let total = 0;
    c.chapters.forEach(ch => ch.sections.forEach(s => { total += s.items.length; s.items.forEach(it => delete it.id); }));
    if (!total && !c.chapters.length) throw new Error(errs[0] || '没有解析出课程内容');
    return { format: 'renew-course', v: 1, course: c, _errors: errs };
  }
  throw new Error('文件内容不是温新课程（.renew.json 或课程 .txt）');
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
    items.push({
      id: safeId(x.id || ''),
      title: String(x.title || x.id || file),
      cat: String(x.cat || ''),
      color: safeColor(x.color, ''),
      desc: String(x.desc || ''),
      chapters: Number(x.chapters) || 0,
      sections: Number(x.sections) || 0,
      items: Number(x.items) || 0,
      updatedAt: x.updatedAt ? String(x.updatedAt) : '',
      url,
      file: String(file),
    });
  }
  if (!items.length) return null;
  return { title: String(d.title || fallbackTitle || '课程目录'), items };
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
  const list = entries.filter(e => e?.type === 'file' && e.download_url && !SKIP_GH_FILES.test(e.name) && /(\.renew\.json|\.txt)$/i.test(e.name));
  // 同一目录同时存在 foo.renew.json 和 foo.txt 时，优先展示 .renew.json 避免重复
  const packBases = new Set(list.filter(e => /\.renew\.json$/i.test(e.name)).map(e => e.name.replace(/\.renew\.json$/i, '').toLowerCase()));
  const filtered = list.filter(e => /\.renew\.json$/i.test(e.name) || !packBases.has(e.name.replace(/\.txt$/i, '').toLowerCase()));
  return filtered.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true })).map(e => {
    const base = e.name.replace(/(\.renew\.json|\.txt)$/i, '');
    return {
      id: safeId(base),
      title: base,
      cat: '',
      color: '',
      desc: '',
      chapters: 0,
      sections: 0,
      items: 0,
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
  if (!items.length) throw new Error('仓库里没有找到 .renew.json、课程 .txt 或 catalog.json');
  return { sourceUrl, title: label, items };
}

async function fetchDirectUrl(url, sourceUrl, signal) {
  const txt = await fetchTextSafe(url, signal);
  const name = decodeURIComponent((new URL(url).pathname.split('/').pop() || '课程').replace(/(\.renew\.json|\.json|\.txt|\.md)$/i, ''));
  if (txt.trim().startsWith('{')) {
    let d; try { d = JSON.parse(txt); } catch { throw new Error('链接返回的 JSON 格式有误'); }
    const cat = parseCatalogJson(d, url, name);
    if (cat) return { sourceUrl, title: cat.title, items: cat.items };
  }
  const pack = parseRemoteCoursePayload(txt, name);
  const c = pack.course, st = summarizePackCourse(c);
  return {
    sourceUrl,
    title: c.title || name,
    items: [{
      id: safeId(c.id || ''),
      title: c.title || name,
      cat: c.cat || '',
      color: safeColor(c.color, ''),
      desc: c.desc || '',
      chapters: st.chapters,
      sections: st.sections,
      items: st.items,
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
    const txt = await fetchTextSafe(item.url, signal);
    pack = parseRemoteCoursePayload(txt, item.title);
  }
  const remote = { url: item.url, source: sourceUrl, at: Date.now() };
  const res = importPack(pack, item.title, { silent: true, remote });
  if (!res) throw new Error('课程内容不完整');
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
      <p class="small" style="margin:-6px 2px 0">支持 GitHub 公开仓库、<code>catalog.json</code> 目录，或单个 <code>.renew.json</code> / <code>.txt</code> 课程链接。</p>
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
        const st = remoteCourseStatus(it), mt = metaText(it);
        return `<label class="rowi ri-item"><input type="checkbox" data-ri="${i}" ${picked.has(i) ? 'checked' : ''} style="accent-color:var(--accent)"><span class="pdot" style="--c:${it.color || 'var(--accent)'}"></span><span class="grow" style="min-width:0"><div class="t">${esc(it.title)}</div>${it.desc ? `<div class="m ell">${esc(it.desc)}</div>` : ''}${mt ? `<div class="m">${esc(mt)}</div>` : ''}</span><span class="pill ${st.kind === 'update' ? 'acc' : ''}">${st.label}</span></label>`;
      }).join('')}</div>
      <div id="ri-prog"></div>
      <div class="acts"><button class="btn" id="ri-back">换个链接</button><button class="btn pri" id="ri-run" ${picked.size ? '' : 'disabled'}>${ico('download')}<span id="ri-lbl">${btnLabel()}</span></button></div>`;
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
    const txt = await fetchTextSafe(url);
    const pack = parseRemoteCoursePayload(txt, c.title);
    b.s.close();
    updateFromPack(c, pack.course, { remote: { ...c.remote, at: Date.now() } });
    if (pack._errors?.length) setTimeout(() => toast(`已跳过 ${pack._errors.length} 张格式有误的卡片`), 500);
  } catch (e) {
    b.s.close();
    toast('更新失败：' + (e?.message || '请检查网络'));
  }
}
