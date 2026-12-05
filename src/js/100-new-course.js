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
/* 新建课程只有两条路：让 AI 带着建（跳到 AI 对话、开头已经填好，AI 问清楚后规划目录并建好课程），或导入现成的内容
   （课程包 .json、课程文本 .txt/.md、表格，或教材 PDF / Word / 照片——教材会存成资料，之后可以交给 AI 整理） */
function newCourseSheet() {
  const body = h(`<div><div class="ncs">
    <button class="ncs-o pri" id="nc-ai">${tileIco('spark')}<b>AI 创建</b></button>
    <button class="ncs-o" id="nc-imp">${tileIco('upload')}<b>导入</b></button>
    <input type="file" hidden multiple id="nc-f" accept=".json,application/json,.txt,text/plain,.md,.markdown,.csv,.tsv,.pdf,.docx,image/*"></div>
    <div class="group icons" style="margin-top:12px"><button class="rowi" id="nc-url"><span class="tico" style="--c:var(--accent)">${tileIco('web')}</span><span class="grow"><div class="t">从网络导入</div><div class="m">输入 GitHub 仓库或课程链接获取并导入</div></span>${ico('chev', 'chev')}</button></div></div>`);
  const s = sheet('新建课程', body);
  $('#nc-ai', body).onclick = () => { s.close(); aiCreateCourse(); };
  $('#nc-imp', body).onclick = () => $('#nc-f', body).click();
  $('#nc-url', body).onclick = () => { s.close(); remoteImportSheet(); };
  $('#nc-f', body).onchange = e => { const fs = [...e.target.files]; if (!fs.length) return; s.close(); importFiles(fs); };
}
/* 打开一个新的 AI 对话，输入框里填好开头，光标放在末尾：用户接着说想学什么（也可以附上教材照片或文件） */
let AIDraft = null;
function aiCreateCourse() {
  if (!AI.require()) return;
  Chat.ctl?.abort(); Chat.cur = null; AIDraft = '我想新建一门课程：';
  go('ai', {}, { tab: true });
}
/* 按目录建课程（AI 助手的 create_course 和测试共用）；目录可以先为空，之后再编辑 */
function createCourse(o) {
  const id = 'u' + Date.now().toString(36);
  const course = { id, title: String(o.title || '').trim() || '新课程', cat: String(o.cat || '').trim() || '我的课程', desc: String(o.desc || '').trim(), color: PALETTE[COURSES.size % PALETTE.length],
    chapters: (o.chapters || []).map((ch, i) => ({ id: `${id}c${i + 1}`, title: ch.title, sections: (ch.sections || []).map((x, j) => ({ id: `${id}c${i + 1}s${j + 1}`, title: x.title, points: x.points || [] })) })) };
  Store.put('course/' + id, course); addCourse(course, false); coursePlan(id); saveState(); logEvent('新建课程 ' + course.title);
  return COURSES.get(id);
}
function editOutlineSheet(c) {
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px"><p class="small" style="margin:0">同名的章节会保留已有内容和进度；新增的小节需要再生成内容。</p><label class="field"><span>课程名称</span><input class="inp" id="eo-t" value="${esc(c.title)}"></label><label class="field"><span>分类</span><input class="inp" id="eo-c" value="${esc(c.cat)}"></label><label class="field"><span>简介</span><input class="inp" id="eo-d" value="${esc(c.desc || '')}" placeholder="如：依据《xxx》整理"></label><textarea class="inp" id="eo-x" style="min-height:320px;font-family:var(--mono);font-size:13px">${esc(outlineToText({ chapters: c.chapters.map(ch => ({ title: ch.title, sections: ch.sections })) }))}</textarea><button class="btn pri block" id="eo-ok">保存</button></div>`);
  const s = sheet('编辑目录', body);
  $('#eo-ok', body).onclick = () => {
    const chs = parseOutline($('#eo-x', body).value), stamp = Date.now().toString(36);
    const doc = { id: c.id, title: $('#eo-t', body).value.trim() || c.title, cat: $('#eo-c', body).value.trim() || c.cat, desc: $('#eo-d', body).value.trim(), color: c.color, ...(c.remote ? { remote: c.remote } : {}),
      chapters: chs.map((ch, i) => { const old = c.chapters.find(x => x.title === ch.title); const cid = old?.id || `${c.id}c${stamp}${i}`;
        return { id: cid, title: ch.title, sections: ch.sections.map((x, j) => { const os = old?.sections.find(y => y.title === x.title) || courseSecs(c).find(y => y.title === x.title); return { id: os?.id || `${cid}s${stamp}${j}`, title: x.title, points: x.points }; }) }; }) };
    Store.put('course/' + c.id, doc);
    for (const ch of c.chapters) { CHAPS.delete(ch.id); for (const sec of ch.sections) { SECS.delete(sec.id); for (const it of sec.items) ITEMS.delete(it.id); } }
    COURSES.delete(c.id); addCourse(doc, false);
    for (const k of Store.keys('sec/')) { const sec = SECS.get(k.slice(4)); if (sec && sec.course === c.id) { for (const it of Store.get(k).items || []) addItem(it, sec, false); applySecOrder(sec); } }
    s.close(); refresh(); toast('目录已更新');
  };
}
async function deleteCourse(c) {
  if (!await confirmBox('删除课程', `会删除「${c.title}」的全部内容和学习记录，不能撤销。`, '删除', true)) return;
  for (const sec of courseSecs(c)) { Store.drop('sec/' + sec.id); for (const it of sec.items) ITEMS.delete(it.id); SECS.delete(sec.id); delete S().sec[sec.id]; }
  for (const pre of ['att/', 'ask/']) for (const k of Store.keys(pre)) { const d = Store.get(k), a = (d.a || []).filter(r => r.c !== c.id); if (a.length !== (d.a || []).length) { if (a.length) Store.put(k, { ...d, a }); else Store.drop(k); } }
  attReset(); Ask.list = null; Ask.ver++;
  c.chapters.forEach(ch => CHAPS.delete(ch.id)); Store.drop('course/' + c.id); Store.drop('srs/' + c.id); Notes.of(c.id).forEach(n => Notes.del(n)); delete homeCfg().range[c.id]; COURSES.delete(c.id); delete plan().courses[c.id];
  saveState(); go('library', {}, { tab: true }); toast('已删除');
}
