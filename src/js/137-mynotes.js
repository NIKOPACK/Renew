/* ============ 我的笔记：自己写的感悟与总结（AI 帮写、润色、扩写、提炼要点；插入本机图片）；编辑页见 138-note-editor.js ============ */
/* 每篇笔记一个文档 note/<id>：{ id, course, sec, title, body(Markdown), imgs: { key: 文件引用 }, created, updated }
   正文里用单独一行 ![说明](img:key) 引用配图；图片文件存在本机文件区。 */
const Notes = {
  /** @type {() => Note[]} */
  all: () => Store.keys('note/').map(k => Store.get(k)).filter(n => n && n.id),
  of: (cid, sid) => Notes.all().filter(n => n.course === cid && (!sid || n.sec === sid)).sort((a, b) => b.updated - a.updated),
  /** @type {(id: string) => Note | undefined} */
  get: id => Store.get('note/' + id),
  /** @param {{ course?: string | null, sec?: string | null, title?: string, body?: string }} [o] @returns {Note} */
  create({ course = null, sec = null, title = '', body = '' } = {}) {
    const cid = course || null;
    const t = Date.now(), n = { id: 'n' + t.toString(36) + Math.random().toString(36).slice(2, 5), course: cid, sec: cid && sec ? sec : null, title, body, imgs: {}, created: t, updated: t };
    Store.put('note/' + n.id, n); return n;
  },
  /** @param {Note} n */
  save(n) { n.updated = Date.now(); Store.put('note/' + n.id, n); },
  empty: n => !n.title.trim() && !n.body.trim() && !Object.keys(n.imgs || {}).length,
  del(n) { for (const r of Object.values(n.imgs || {})) Files.del(r); Store.drop('note/' + n.id); }
};
const cardNotes = (c, sec) => (sec ? [sec] : courseSecs(c)).flatMap(s => secItems(s)).filter(it => S().notes?.[it.id]);
const fmtWhen = t => { const d = new Date(t), now = new Date(); const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; return d.toDateString() === now.toDateString() ? '今天 ' + hm : d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}月${d.getDate()}日` : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; };
const IMG_MARK = /^!\[([^\]\n]*)\]\(img:([\w-]+)\)[ \t]*$/m;
const noteSnippet = n => plain(String(n.body || '').replace(new RegExp(IMG_MARK.source, 'gm'), '')).replace(/\s+/g, ' ').trim().slice(0, 90);
/* 列表里显示的文字行：去掉图片和代码块，每行转成纯文本 */
const noteLines = n => String(n.body || '').replace(/```[\s\S]*?```/g, '').replace(new RegExp(IMG_MARK.source, 'gm'), '').split('\n').map(l => plain(l)).filter(Boolean);
const noteFirstImg = n => { const m = String(n.body || '').match(IMG_MARK); return m && n.imgs?.[m[2]] ? m[2] : Object.keys(n.imgs || {})[0]; };
const IMG_URLS = new Map();
/** @param {FileRef | null | undefined} ref */
async function noteImgSrc(ref) {
  if (!ref) return ''; if (ref.u) return ref.u;
  const k = JSON.stringify(ref); if (IMG_URLS.has(k)) return IMG_URLS.get(k);
  const b = await Files.get(ref).catch(() => null), u = b ? URL.createObjectURL(b) : ''; if (u) IMG_URLS.set(k, u); return u;
}
async function hydrateImgs(root, n) { for (const img of $$('img[data-nimg]', root)) { const ref = (n.imgs || {})[img.dataset.nimg]; const src = await noteImgSrc(ref); if (src) img.src = src; else img.closest('.nfig,.nth')?.classList.add('miss'); } }
/* 图片压缩：长边不超过 max，转 JPEG，省空间 */
async function shrinkImage(blob, max = 1600) {
  try {
    const bmp = await createImageBitmap(blob), k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (k === 1 && blob.size < 700e3) return blob;
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
    return await new Promise(r => cv.toBlob(b => r(b || blob), 'image/jpeg', .86));
  } catch { return blob; }
}
/** @param {Note} n @param {{ blob?: Blob, url?: string }} res @returns {Promise<string>} 图片 key */
async function addNoteImage(n, res) {
  const key = 'i' + Date.now().toString(36);
  n.imgs ||= {}; n.imgs[key] = res.blob ? await Files.put(await shrinkImage(res.blob), 'image/jpeg') : { u: res.url };
  Notes.save(n); return key;
}

/* ---- 给 AI 的课程背景：小节知识点、错题、卡片笔记、学习记录 ---- */
function recentSecs(c, k = 3) {
  const out = [];
  for (let i = 0; i < 30 && out.length < k; i++) { const h = S().hist?.[addDays(dayKey(), -i)]; if (!h) continue; for (const sid of Object.keys(h)) { const s = SECS.get(sid); if (s && s.course === c.id && !out.includes(s)) out.push(s); } }
  if (!out.length) { const all = courseSecs(c), learned = all.filter(s => ['learning', 'done'].includes(secStatus(s))); out.push(...(learned.length ? learned.slice(-k) : all.slice(0, 1))); }
  return out.slice(0, k);
}
function noteCtx(n) {
  const c = n.course ? COURSES.get(n.course) : null; if (!c) return '';
  const secs = n.sec && SECS.has(n.sec) ? [SECS.get(n.sec)] : recentSecs(c), L = [`课程：${c.title}`];
  for (const sec of secs) {
    L.push(`\n## 小节：${sec.title}`);
    secKps(sec).slice(0, 12).forEach(it => L.push(`- 知识点「${plain(it.title || '')}」：${plain(it.q).slice(0, 150)}`));
    const wrong = secItems(sec).filter(it => { const s = getSt(it); return s && s.lapses && !s.cl; });
    if (wrong.length) { L.push('我做错过的题：'); wrong.slice(0, 6).forEach(it => { const lw = lastWrong(it.id), z = lw?.cause && CAUSE[lw.cause]; L.push(`- ${plain(it.title || it.q).slice(0, 90)}${z ? `（错因：${z.l}${lw.why ? '，' + lw.why : ''}）` : ''}`); }); }
    const cn = secItems(sec).filter(it => S().notes?.[it.id]);
    if (cn.length) { L.push('我写过的卡片笔记：'); cn.slice(0, 6).forEach(it => L.push(`- （${plain(it.title || it.q).slice(0, 30)}）${plain(S().notes[it.id]).slice(0, 160)}`)); }
    const days = []; for (let i = 0; i < 30; i++) { const k = addDays(dayKey(), -i), x = S().hist?.[k]?.[sec.id]; if (x) days.push(`${fmtDay(k)} 新学 ${x[0]}、复习 ${x[1]}${x[3] ? `、答错 ${x[3]}` : ''}`); }
    if (days.length) L.push('学习记录：' + days.slice(0, 5).join('；'));
  }
  return L.join('\n').slice(0, 7000);
}
const cleanAI = t => String(t || '').trim().replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/, '$1').trim();
const NOTE_RULES = '只输出笔记正文，不要开场白和结尾客套。使用 Markdown（可以用小标题、列表、**加粗**），公式用 $…$。原文中形如 ![说明](img:xxx) 的图片标记必须原样保留在合适位置；原文里的作图代码块也原样保留。能用图表达的（结构、流程、对比）用作图代码块画出来，少写描述性文字。\n' + VIZ_SPEC;

/* ---- 通用 AI 写作弹层：生成（流式显示）→ 替换 / 插入 ---- */
function aiWriteSheet({ title, form = '', auto = !form, prompt, actions }) {
  const body = h(`<div class="aiw">${form}<div class="aout md" hidden></div><div class="small aimsg"></div><div class="acts aiacts"></div></div>`);
  const s = sheet(title, body), out = $('.aout', body), acts = $('.aiacts', body), msg = $('.aimsg', body);
  let ctl = null, text = '';
  const idle = () => { acts.innerHTML = text ? `<button class="btn" data-a="again">${ico('sync')}重新生成</button>${actions.map((a, i) => `<button class="btn ${a.pri ? 'pri' : ''}" data-a="${i}">${esc(a.label)}</button>`).join('')}` : `<button class="btn pri" data-a="go">${ico('spark')}生成</button>`; };
  const run = async () => {
    if (!AI.require()) return;
    ctl = new AbortController(); text = ''; out.hidden = false; out.innerHTML = '<p class="small"><span class="spin"></span> AI 正在写…</p>'; msg.textContent = '';
    acts.innerHTML = `<button class="btn" data-a="stop">${ico('stop')}停止</button>`;
    let last = 0;
    try {
      const r = await AI.fn(prompt(body), { signal: ctl.signal, cache: false, onText: ({ text: t }) => { text = t; const now = Date.now(); if (now - last > 150) { last = now; out.innerHTML = md(cleanAI(t)); } } });
      text = cleanAI(r?.text || text); out.innerHTML = md(text);
    } catch (e) {
      text = cleanAI(text);
      if (ctl?.signal.aborted || e?.code === 'cancelled') { if (!text) out.hidden = true; }
      else { msg.innerHTML = `<span style="color:var(--bad)">${esc(AI.err(e))}</span>`; if (!text) out.hidden = true; }
    }
    ctl = null; idle();
  };
  acts.onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a; if (a === 'go' || a === 'again') run(); else if (a === 'stop') ctl?.abort(); else { s.close(); actions[+a].run(text); } };
  s.onclose = () => ctl?.abort();
  idle(); if (auto) run();
  return s;
}

/* ---- 课程「笔记」页的「我的笔记」分页 ---- */
const noteTabs = (c, s, cur) => { const n = Notes.of(c.id, s?.id).length + cardNotes(c, s).length;
  return `<div class="seg ntab"><button data-ntab="read" aria-pressed="${cur === 'read'}">讲义</button><button data-ntab="mine" aria-pressed="${cur === 'mine'}">我的笔记${n ? ` <span class="n">${n}</span>` : ''}</button></div>`; };
function bindNoteTabs(v) { $$('[data-ntab]', v).forEach(b => b.onclick = () => { const top = Nav.stack[Nav.stack.length - 1], cur = top.params.tab || 'read'; if (cur === b.dataset.ntab) return; const dir = b.dataset.ntab === 'mine' ? 1 : -1; top.params = { ...top.params, tab: b.dataset.ntab, jump: undefined }; top.y = 0; render(false); const tb = $('.ntab'); if (tb) { const els = []; for (let n = tb.nextElementSibling; n; n = n.nextElementSibling) els.push(n); Motion.swap(els, dir); } }); }
/* 没写标题时第一行当标题，摘要从第二行开始，不重复显示同一句话（同备忘录） */
function noteCard(n, showCourse) {
  const sec = n.sec && SECS.get(n.sec), k = noteFirstImg(n), c = showCourse && n.course && COURSES.get(n.course), L = noteLines(n), tt = n.title.trim();
  const title = tt || L[0]?.slice(0, 40) || '无标题笔记', sn = (tt ? L : L.slice(1)).join(' ').slice(0, 90);
  return `<button class="ncard" data-note="${n.id}"><span class="grow"><b>${esc(title)}</b>${sn ? `<p>${esc(sn)}</p>` : ''}<span class="m">${c ? esc(c.title) + ' · ' : ''}${sec ? esc(sec.title) + ' · ' : ''}${fmtWhen(n.updated)}</span></span>${k ? `<span class="nth"><img data-nimg="${esc(k)}" alt=""></span>` : ''}</button>`;
}
function emptyNotebook() {
  return `<div class="empty notebook-empty">
    <svg viewBox="0 0 120 94" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
      <path d="M29 20 84 13 89 80 29 85Z" fill="var(--surface-2)"/>
      <g transform="rotate(6 55 50)">
        <path d="M22 15Q22 11 26 11H78V71L69 81H26Q22 81 22 77Z" fill="var(--surface)"/>
        <path d="M78 71H69V81M30 12V80"/>
        <path d="M39 30H64M39 39H66M39 48H54" opacity=".55"/>
      </g>
      <path d="M62 57 93 10Q94 8 97 10L101 13Q103 14 102 16L71 63 60 69Z" fill="var(--surface)"/>
      <path d="M63 57 71 63 98 22 89 16Z" fill="var(--accent-soft)"/>
      <path d="M66.5 60 93.5 19M61 64 64 67 60 69Z"/>
    </svg>
    <b>还没有笔记</b>
  </div>`;
}
function viewMyNotes({ course, sec }) {
  const v = $('#view'), c = COURSES.get(course), s = sec && SECS.get(sec); if (!c) return back();
  Notes.all().filter(x => Notes.empty(x) && Date.now() - x.created > 3000).forEach(x => Notes.del(x)); // 清理新建后没写内容的笔记
  const list = Notes.of(c.id, s?.id), cards = cardNotes(c, s);
  v.innerHTML = appbar('', `<button class="ibtn" id="mn-more" aria-label="更多">${ico('more')}</button>`) + `<div class="wrap"><div class="stack" style="padding-top:6px">
  <header style="padding:4px 2px"><span class="eyebrow" style="color:${c.color}">${esc(c.title)}${s ? ' · ' + esc(CHAPS.get(s.chap).title) : ''}</span><h1 class="phead">${esc(s ? s.title : '课程笔记')}</h1></header>
  ${noteTabs(c, s, 'mine')}
  <div class="mn-cta"><button class="btn soft" id="mn-new">${ico('edit')}写笔记</button><button class="btn" id="mn-ai">${ico('spark')}AI 帮我写</button></div>
  ${list.length ? `<div class="nlist">${list.map(noteCard).join('')}</div>` : cards.length ? '' : emptyNotebook()}
  ${cards.length ? `<div class="gh"><b>卡片笔记</b><span>${cards.length}</span></div><div class="group">${cards.map(it => `<button class="rowi" data-cnote="${it.id}"><span class="grow"><div class="t">${esc(plain(it.title || it.q).slice(0, 40))}</div><div class="m">${esc(plain(S().notes[it.id]).slice(0, 60))}</div></span>${ico('chev', 'chev')}</button>`).join('')}</div>` : ''}
  </div></div>`;
  $('[data-back]', v).onclick = back; bindNoteTabs(v);
  $('#mn-new').onclick = () => newNote({ course: c.id, sec: s?.id });
  $('#mn-ai').onclick = () => newNote({ course: c.id, sec: s?.id, ai: true });
  $$('[data-note]', v).forEach(b => b.onclick = () => go('note', { id: b.dataset.note }));
  $$('[data-cnote]', v).forEach(b => b.onclick = () => { const x = noteSheet(ITEMS.get(b.dataset.cnote)); if (x) x.onclose = () => setTimeout(refresh, 300); });
  $('#mn-more').onclick = () => menuSheet('我的笔记', [
    { icon: 'download', label: '导出全部笔记', run: () => Files.save(`${s ? s.title : c.title}-我的笔记.md`, myNotesMD(c, s), 'text/markdown') }
  ]);
  hydrateImgs(v, { imgs: Object.assign({}, ...list.map(n => n.imgs || {})) });
}
const noteMD = n => { const sec = n.sec && SECS.get(n.sec); return `## ${n.title.trim() || '无标题笔记'}\n\n> ${sec ? sec.title + ' · ' : ''}${fmtWhen(n.updated)}\n\n${String(n.body || '').replace(new RegExp(IMG_MARK.source, 'gm'), (_, a) => `[图片${a && a !== '配图' ? '：' + a : ''}]`).trim()}\n`; };
function myNotesMD(c, s) {
  const cards = cardNotes(c, s);
  return `# ${s ? s.title : c.title} · 我的笔记\n\n${Notes.of(c.id, s?.id).map(noteMD).join('\n')}${cards.length ? `\n## 卡片笔记\n\n${cards.map(it => `### ${plain(it.title || it.q).slice(0, 40)}\n\n${S().notes[it.id]}\n`).join('\n')}` : ''}`;
}
/** @param {{ course?: string | null, sec?: string | null, ai?: boolean }} [o] */
function newNote({ course = null, sec = null, ai = false } = {}) {
  const n = Notes.create({ course: course || null, sec: course ? (sec || null) : null });
  go('note', { id: n.id, fresh: 1, ai: ai ? 1 : 0 });
}

/* 帮我写：像普通对话一样说要求、加图片 / 视频 / 文件 / 链接，AI 结合学习记录写笔记，可以接着让它改 */
function noteDraftSheet(n, done) {
  const c = n.course ? COURSES.get(n.course) : null, secs = n.sec && SECS.has(n.sec) ? [SECS.get(n.sec)] : c ? recentSecs(c) : [];
  const ctxText = noteCtx(n);
  const sys = () => `你在帮一位学生写自己的学习笔记${c ? `（课程「${c.title}」）` : ''}。按学生在对话里的要求来写或修改；没有具体要求时，以学生本人的口吻（第一人称，真诚、朴素，像写给自己看的）写一篇 300~600 字的学习笔记：最有收获的地方、想通的点、和已有知识的联系、还没弄懂的地方。
只根据下面的${ctxText ? '课程内容、学习记录和' : ''}学生给的附件（图片、视频画面、文件、网页）来写，不要编造学生没提到的个人经历或感受；需要学生补充的地方用【……】留空。用到附件时，把其中和学习相关的要点整理进笔记；用到网页时在末尾列出来源链接。学生要求修改时，输出修改后的完整笔记。${NOTE_RULES}
${n.body.trim() ? `\n笔记里已经写了（接着写，不要重复）：\n${n.body.slice(-1500)}\n` : ''}${ctxText ? '\n' + ctxText : ''}`;
  return aiChatSheet({ title: 'AI 帮我写', ids: ['nd-t', 'nd-go'], placeholder: '想写什么？可以加图片、视频、文件或链接', sys, chipsOnce: true,
    chips: [['直接帮我写', ctxText ? '根据我的学习记录，挑最值得记的点帮我写一篇学习笔记。' : '帮我起草一篇清晰简洁的学习笔记。']],
    actions: [{ icon: 'notebook', label: n.body.trim() ? '接在笔记后面' : '放进笔记', close: true, run: (t, x) => {
      if (!n.title.trim()) { const m = t.match(/^#{1,3}\s+(.+)$/m); const fallback = secs[0]?.title || c?.title; n.title = m ? m[1].trim().slice(0, 40) : (fallback ? `${fallback} 笔记` : '学习笔记'); t = m && t.indexOf(m[0]) < 4 ? t.replace(m[0], '').trim() : t; }
      done(t, x.turns.flatMap(u => u.blobs || []));
    } }] });
}

/* ============ 「笔记」标签页：所有独立笔记与课程笔记 ============ */
let nbCourse = '';
function reflectToday() {
  newNote();
}
function viewNotebook() {
  const v = $('#view');
  Notes.all().filter(x => Notes.empty(x) && Date.now() - x.created > 3000).forEach(x => Notes.del(x));
  const all = Notes.all().filter(n => !n.course || COURSES.has(n.course)).sort((a, b) => b.updated - a.updated), cs = shownCourses();
  const freeN = all.filter(n => !n.course);
  const withN = cs.filter(c => all.some(n => n.course === c.id) || cardNotes(c).length);
  if (nbCourse === '__free__' ? !freeN.length : (nbCourse && !withN.some(c => c.id === nbCourse))) nbCourse = '';
  const list = all.filter(n => !nbCourse ? true : nbCourse === '__free__' ? !n.course : n.course === nbCourse);
  const cards = nbCourse === '__free__' ? [] : (nbCourse ? [COURSES.get(nbCourse)] : withN).flatMap(c => cardNotes(c));
  const tabs = [['', '全部'], ...(freeN.length ? [['__free__', '独立笔记']] : []), ...withN.map(c => [c.id, c.title])];
  v.innerHTML = `<div class="wrap"><header class="lt"><div class="t"><h1>笔记</h1></div><button class="ibtn page-action" id="nb-new">${ico('edit')}写笔记</button></header>
  <div class="stack">
  ${tabs.length > 2 ? `<div class="chips">${tabs.map(([id, l]) => `<button class="chip" data-nbc="${id}" aria-pressed="${nbCourse === id}">${esc(l)}</button>`).join('')}</div>` : ''}
  ${list.length ? `<div class="nlist">${list.map(n => noteCard(n, !nbCourse)).join('')}</div>` : ''}
  ${cards.length ? `<div class="gh"><b>卡片笔记</b><span>${cards.length}</span></div><div class="group">${cards.map(it => `<button class="rowi" data-cnote="${it.id}"><span class="grow"><div class="t">${esc(plain(it.title || it.q).slice(0, 40))}</div><div class="m">${esc(COURSES.get(it.course).title)} · ${esc(plain(S().notes[it.id]).slice(0, 50))}</div></span>${ico('chev', 'chev')}</button>`).join('')}</div>` : ''}
  ${!list.length && !cards.length ? emptyNotebook() : ''}
  </div></div>`;
  $('#nb-new').onclick = () => newNote();
  $$('[data-nbc]', v).forEach(b => b.onclick = () => { nbCourse = b.dataset.nbc; refresh(); Motion.rise($$('#view .nlist .ncard, #view .empty').slice(0, 12), { y: 8, d: 260, step: 24 }); });
  $$('[data-note]', v).forEach(b => b.onclick = () => go('note', { id: b.dataset.note }));
  $$('[data-cnote]', v).forEach(b => b.onclick = () => { const x = noteSheet(ITEMS.get(b.dataset.cnote)); if (x) x.onclose = () => setTimeout(refresh, 300); });
  hydrateImgs(v, { imgs: Object.assign({}, ...list.map(n => n.imgs || {})) });
}
