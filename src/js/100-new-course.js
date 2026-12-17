/* ============ 新建课程 ============ */
function outlineToText(o) { return o.chapters.map(ch => `# ${ch.title}\n` + ch.sections.map(s => `## ${s.title}\n` + (s.points || []).map(p => `- ${p}`).join('\n')).join('\n')).join('\n\n'); }
function parseOutline(text) {
  const chapters = []; let ch = null, sec = null;
  for (const raw of String(text).split('\n')) {
    const l = raw.trim(); if (!l) continue;
    if (/^#\s/.test(l)) { ch = { title: l.replace(/^#\s+/, ''), sections: [] }; chapters.push(ch); sec = null; }
    else if (/^##\s/.test(l)) { if (!ch) { ch = { title: '第1章', sections: [] }; chapters.push(ch); } sec = { title: l.replace(/^##\s+/, ''), points: [] }; ch.sections.push(sec); }
    else if (/^[-*]\s/.test(l)) { if (!sec) { if (!ch) { ch = { title: '第1章', sections: [] }; chapters.push(ch); } sec = { title: ch.title, points: [] }; ch.sections.push(sec); } sec.points.push(l.replace(/^[-*]\s+/, '')); }
    else { if (!ch) { ch = { title: l, sections: [] }; chapters.push(ch); } else { sec = { title: l, points: [] }; ch.sections.push(sec); } }
  }
  chapters.forEach(c => { if (!c.sections.length) c.sections.push({ title: c.title, points: [] }); });
  return chapters;
}
const PALETTE = ['#8a4fb8', '#c0483f', '#2f7f9e', '#6f8a1e', '#b0681f', '#46609c', '#b0447a', '#2e8b6e'];
/* 新建课程：直接创建空白课程，或导入现成资料 / 课程包 */
function newCourseSheet() {
  const body = h(`<div><div class="ncs">
    <button class="ncs-o pri" id="nc-new">${tileIco('plus')}<b>手动创建</b></button>
    <button class="ncs-o" id="nc-imp">${tileIco('upload')}<b>导入文件</b></button>
    <input type="file" hidden multiple id="nc-f" accept=".zip,.renew,application/zip,.json,application/json,.txt,text/plain,.md,.markdown,.csv,.tsv,.pdf,.docx,image/*"></div>
    <div class="group icons" style="margin-top:12px"><button class="rowi" id="nc-url"><span class="tico" style="--c:var(--accent)">${tileIco('web')}</span><span class="grow"><div class="t">从网络导入</div><div class="m">输入 GitHub 仓库或课程链接获取并导入</div></span>${ico('chev', 'chev')}</button></div></div>`);
  const s = sheet('新建课程', body);
  $('#nc-new', body).onclick = () => { s.close(); manualCourseSheet(); };
  $('#nc-imp', body).onclick = () => $('#nc-f', body).click();
  $('#nc-url', body).onclick = () => { s.close(); remoteImportSheet(); };
  $('#nc-f', body).onchange = e => { const fs = [...e.target.files]; if (!fs.length) return; s.close(); importFiles(fs); };
}
let AIDraft = null;
function manualCourseSheet() {
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px">
    <label class="field"><span>课程名称</span><input class="inp" id="mc-t" placeholder="如：计算机操作系统、考研英语" maxlength="40"></label>
    <label class="field"><span>分类（可选）</span><input class="inp" id="mc-c" placeholder="如：计算机、外语" maxlength="20"></label>
    <button class="btn pri block" id="mc-ok">${ico('check')}创建并打开</button>
  </div>`);
  const s = sheet('创建课程', body), inp = $('#mc-t', body);
  setTimeout(() => inp.focus(), 120);
  const submit = () => {
    const title = inp.value.trim(); if (!title) return toast('请填写课程名称');
    const c = createCourse({ title, cat: $('#mc-c', body).value.trim() || '我的课程', chapters: [{ title: '第1章', sections: [{ title: '1.1 第一节', points: [] }] }] });
    s.close(); go('course', { id: c.id }); toast('已创建课程');
  };
  $('#mc-ok', body).onclick = submit;
  inp.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) submit(); };
}
/* 按目录建课程（AI 助手的 create_course 和测试共用）；目录可以先为空，之后再编辑 */
function createCourse(o) {
  const id = 'u' + Date.now().toString(36);
  const course = { id, title: String(o.title || '').trim() || '新课程', cat: String(o.cat || '').trim() || '我的课程', desc: String(o.desc || '').trim(), color: PALETTE[COURSES.size % PALETTE.length],
    chapters: (o.chapters || []).map((ch, i) => ({ id: `${id}c${i + 1}`, title: ch.title, sections: (ch.sections || []).map((x, j) => ({ id: `${id}c${i + 1}s${j + 1}`, title: x.title, points: x.points || [] })) })) };
  Store.put('course/' + id, course); addCourse(course, false); coursePlan(id); saveState(); logEvent('新建课程 ' + course.title);
  return COURSES.get(id);
}
function collectCourseAssetKeys(c, includeCover = true) {
  const keys = new Set();
  const scan = s => {
    for (const m of String(s || '').matchAll(/asset:([a-zA-Z0-9._-]{1,80})/g)) keys.add(m[1]);
  };
  if (includeCover && c?.cover) scan(c.cover);
  for (const ch of c?.chapters || []) for (const s of ch.sections || []) for (const it of s.items || []) {
    scan(it.q); scan(it.d); scan(it.x);
    if (typeof it.a === 'string') scan(it.a);
    for (const o of it.o || []) scan(o);
    for (const st of it.st || []) scan(st);
  }
  return keys;
}
function courseCoverSheet(c) {
  if (!c || c.builtin) return;
  const doc = Store.get('course/' + c.id); if (!doc) return;
  const body = h(`<div class="cov-edit">
    <div class="cov-prev" id="ce-prev"></div>
    <div class="cov-side">
      <div class="acts"><button class="btn pri sm" id="ce-pick">${ico('imgadd')}选择图片</button><button class="btn sm" id="ce-clr">恢复默认</button></div>
      <div class="row" style="gap:6px"><input class="inp sm grow" id="ce-url" type="url" placeholder="或输入图片链接 https://..." value="${esc(c.cover && !c.cover.startsWith('asset:') ? c.cover : '')}"><button class="btn sm" id="ce-use">使用</button></div>
      <div class="cov-pal" id="ce-pal">${PALETTE.map(col => `<button class="cov-sw${col.toLowerCase() === c.color.toLowerCase() ? ' on' : ''}" data-col="${col}" style="--sw:${col}" aria-label="主题色 ${col}"></button>`).join('')}</div>
    </div>
    <input type="file" hidden accept="image/*" id="ce-f">
  </div>`);
  const s = sheet('设置封面', body);
  const drawPrev = () => {
    const pv = $('#ce-prev', body);
    $('#ce-clr', body).hidden = !c.cover;
    pv.innerHTML = coverHTML(c);
    hydrateCourseImgs(pv, c.id);
  };
  const dropOldCoverAsset = oldCov => {
    if (!oldCov || !oldCov.startsWith('asset:')) return;
    const oldKey = oldCov.slice(6);
    if (!collectCourseAssetKeys(c, false).has(oldKey) && doc.assets?.[oldKey]) {
      Files.del(doc.assets[oldKey]);
      delete doc.assets[oldKey];
    }
  };
  const applyChange = (nextCover, nextColor) => {
    const prevCov = c.cover;
    if (nextCover !== undefined) {
      $('#ce-url', body).value = nextCover.startsWith('asset:') ? '' : nextCover;
      if (nextCover) { c.cover = nextCover; doc.cover = nextCover; }
      else { delete c.cover; delete doc.cover; }
    }
    if (nextColor) { c.color = nextColor; doc.color = nextColor; }
    if (prevCov && prevCov !== c.cover) dropOldCoverAsset(prevCov);
    if (c.assets) doc.assets = c.assets;
    Store.put('course/' + c.id, doc);
    drawPrev(); refresh();
  };
  drawPrev();
  $('#ce-pick', body).onclick = () => $('#ce-f', body).click();
  $('#ce-f', body).onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const blob = await shrinkImage(f, 960);
    const ref = await Files.put(blob, blob.type || 'image/jpeg');
    const key = 'cov' + Date.now().toString(36);
    c.assets = { ...(c.assets || {}), [key]: ref };
    doc.assets = c.assets;
    applyChange('asset:' + key);
    toast('封面已更新');
  };
  $('#ce-clr', body).addEventListener('click', () => { applyChange(''); toast('已恢复默认封面'); s.close(); });
  $('#ce-use', body).onclick = () => {
    const u = $('#ce-url', body).value.trim();
    if (!u) return toast('请输入图片链接');
    const safe = safeImgSrc(u);
    if (!safe || !/^https?:\/\//i.test(safe)) return toast('请输入有效的 http/https 图片链接');
    applyChange(safe);
    toast('封面已更新');
  };
  $$('[data-col]', body).forEach(b => b.onclick = () => {
    $$('[data-col]', body).forEach(x => x.classList.toggle('on', x === b));
    applyChange(undefined, b.dataset.col);
  });
}
function editOutlineSheet(c) {
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px"><p class="small" style="margin:0">同名的章节会保留已有内容和进度；新增的小节需要再生成内容。</p><div class="row" style="gap:12px"><div class="cov-mini" id="eo-cov">${coverHTML(c)}</div><div class="grow" style="display:flex;flex-direction:column;gap:8px"><button class="btn sm soft" id="eo-covbtn" style="align-self:flex-start">${ico('image')}更换封面</button><span class="small" style="margin:0">支持自定义封面图与主题色</span></div></div><label class="field"><span>课程名称</span><input class="inp" id="eo-t" value="${esc(c.title)}"></label><label class="field"><span>分类</span><input class="inp" id="eo-c" value="${esc(c.cat)}"></label><label class="field"><span>简介</span><input class="inp" id="eo-d" value="${esc(c.desc || '')}" placeholder="如：依据《xxx》整理"></label><textarea class="inp" id="eo-x" style="min-height:320px;font-family:var(--mono);font-size:13px">${esc(outlineToText({ chapters: c.chapters.map(ch => ({ title: ch.title, sections: ch.sections })) }))}</textarea><button class="btn pri block" id="eo-ok">保存</button></div>`);
  const s = sheet('编辑目录', body);
  hydrateCourseImgs($('#eo-cov', body), c.id);
  $('#eo-covbtn', body).onclick = () => { s.close(); courseCoverSheet(c); };
  $('#eo-ok', body).onclick = () => {
    const chs = parseOutline($('#eo-x', body).value), stamp = Date.now().toString(36);
    if (!chs.length) return toast('目录不能为空，至少保留一章');
    const usedCh = new Set(), usedSec = new Set(), allOldSecs = courseSecs(c);
    const doc = {
      id: c.id, title: $('#eo-t', body).value.trim() || c.title, cat: $('#eo-c', body).value.trim() || c.cat, desc: $('#eo-d', body).value.trim(), color: c.color,
      ...(c.cover ? { cover: c.cover } : {}), ...(c.icon ? { icon: c.icon } : {}), ...(c.author ? { author: c.author } : {}), ...(c.source ? { source: c.source } : {}),
      ...(c.assets ? { assets: c.assets } : {}), ...(c.remote ? { remote: c.remote } : {}),
      chapters: chs.map((ch, i) => {
        const old = c.chapters.find(x => x.title === ch.title && !usedCh.has(x.id));
        const cid = old?.id || `${c.id}c${stamp}${i}`;
        usedCh.add(cid);
        return { id: cid, title: ch.title, sections: ch.sections.map((x, j) => {
          const os = old?.sections.find(y => y.title === x.title && !usedSec.has(y.id)) || allOldSecs.find(y => y.title === x.title && !usedSec.has(y.id));
          const sid = os?.id || `${cid}s${stamp}${j}`;
          usedSec.add(sid);
          return { id: sid, title: x.title, points: x.points };
        }) };
      })
    };
    Store.put('course/' + c.id, doc);
    for (const ch of c.chapters) { CHAPS.delete(ch.id); for (const sec of ch.sections) { SECS.delete(sec.id); for (const it of sec.items) ITEMS.delete(it.id); } }
    COURSES.delete(c.id); addCourse(doc, false);
    for (const k of Store.keys('sec/')) { const sec = SECS.get(k.slice(4)); if (sec && sec.course === c.id) { for (const it of Store.get(k).items || []) addItem(it, sec, false); applySecOrder(sec); } }
    if (typeof resetFeedState === 'function') resetFeedState();
    s.close(); refresh(); toast('目录已更新');
  };
}
async function deleteCourse(c) {
  if (!await confirmBox('删除课程', `会删除「${c.title}」的全部内容、整理草稿和学习记录，不能撤销。`, '删除', true)) return;
  if (typeof Runner !== 'undefined' && Runner.job?.course === c.id) Runner.pause();
  for (const k of Store.keys('job/')) if (Store.get(k)?.course === c.id) Store.drop(k);
  for (const ref of Object.values(c.assets || {})) Files.del(ref);
  for (const sec of courseSecs(c)) {
    Store.drop('sec/' + sec.id);
    for (const it of sec.items) {
      if (it.img && typeof Files !== 'undefined') Files.del(it.img);
      ITEMS.delete(it.id);
      delete S().stars?.[it.id];
      delete S().notes?.[it.id];
      delete S().hidden?.[it.id];
    }
    SECS.delete(sec.id); delete S().sec?.[sec.id];
  }
  for (const pre of ['att/', 'ask/']) for (const k of Store.keys(pre)) { const d = Store.get(k), a = (d.a || []).filter(r => r.c !== c.id); if (a.length !== (d.a || []).length) { if (a.length) Store.put(k, { ...d, a }); else Store.drop(k); } }
  attReset(); Ask.list = null; Ask.ver++;
  if (typeof MATS !== 'undefined') for (const m of MATS.values()) if (m.course === c.id) { delete m.course; saveMat(m); }
  c.chapters.forEach(ch => CHAPS.delete(ch.id)); Store.drop('course/' + c.id); Store.drop('srs/' + c.id); Notes.of(c.id).forEach(n => Notes.del(n));
  delete homeCfg().range[c.id]; delete S().cur?.[c.id]; delete S().reports?.[c.id]; delete S().hiddenCourses?.[c.id];
  COURSES.delete(c.id); delete plan().courses[c.id];
  if (typeof resetFeedState === 'function') resetFeedState();
  saveState(); go('library', {}, { tab: true }); toast('已删除');
}
