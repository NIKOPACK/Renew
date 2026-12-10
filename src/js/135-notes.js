/* ============ 笔记阅读 ============ */
function viewNotes({ course, sec, tab }) {
  if (tab === 'mine') return viewMyNotes({ course, sec });
  const v = $('#view'), c = COURSES.get(course), s = sec && SECS.get(sec); if (!c) return back();
  const secHTML = x => { const kps = secKps(x), qs = secQs(x);
    return `<section class="doc-sec" id="n-${x.id}"><h2>${esc(x.title)}</h2>${!kps.length && !qs.length ? '<p class="small">这一节还没有内容。</p>' : ''}${kps.map(it => { const n = kpQuestions(it).all.length; return `<article class="doc-kp" id="a-${it.id}" data-it="${it.id}">${bmBtn(c, it)}<h3>${esc(it.title || '知识点')}${it.imp >= 2 ? ' <span class="pill bad" style="vertical-align:middle">高频</span>' : ''}</h3><div class="md">${md(it.q)}</div>${it.d ? `<div class="md doc-d">${md(it.d)}</div>` : ''}${n ? `<button class="btn soft sm doc-prac" data-kp-prac="${esc(it.id)}">${ico('play', '', 'fill')}关联练习 (${n})</button>` : ''}</article>`; }).join('')}
    ${qs.length ? `<h3 class="doc-qh">本节练习</h3>${qs.map((it, i) => `<article class="doc-q" id="a-${it.id}" data-it="${it.id}">${bmBtn(c, it)}<div class="ptype q">${i + 1}. ${TYPE_LABEL[it.t]}</div>${it.title && it.t === 'think' ? `<b>${esc(it.title)}</b>` : ''}<div class="md">${md(it.q, { cloze: true })}</div>${it.o ? `<div class="md">${it.o.map((o, k) => `<p>${String.fromCharCode(65 + k)}. ${md(o, { inline: true })}</p>`).join('')}</div>` : ''}<details><summary>答案与解答</summary><div class="md">${ansText(it) ? `<p><strong>答案：${ansText(it)}</strong></p>` : ''}${it.t === 'think' && it.st?.length ? `<ol>${it.st.map(t => `<li>${md(t, { inline: true })}</li>`).join('')}</ol>` : ''}${it.a && typeof it.a === 'string' ? md(it.a) : ''}${it.x ? md(it.x) : ''}</div></details></article>`).join('')}` : ''}</section>`; };
  const body = s ? secHTML(s) : c.chapters.map(ch => `<div class="doc-ch"><span class="eyebrow">${esc(ch.title)}</span></div>${ch.sections.map(secHTML).join('')}`).join('');
  v.innerHTML = appbar('', `<button class="ibtn" id="nt-bms" aria-label="收藏与阅读位置">${ico('star')}</button><button class="ibtn" id="nt-typo" aria-label="阅读排版">${ico('aa')}</button>`) + `<div class="wrap"><div class="stack" style="padding-top:6px">
  <header style="padding:4px 2px"><span class="eyebrow" style="color:${c.color}">${esc(c.title)}${s ? ' · ' + esc(CHAPS.get(s.chap).title) : ''}</span><h1 class="phead">${esc(s ? s.title : '课程讲义')}</h1></header>
  ${noteTabs(c, s, 'read')}
  ${!s ? `<div class="chips">${c.chapters.map((ch, i) => `<button class="chip" data-jump="${ch.sections[0]?.id}">${esc(chapShort(ch))}</button>`).join('')}</div>` : ''}
  <div class="card doc" data-cid="${esc(c.id)}">${body}</div>
  <button class="btn block" id="nt-exp">${ico('download')}导出为 Markdown</button></div></div>`;
  $('[data-back]', v).onclick = back; $('#nt-typo').onclick = typoSheet; bindNoteTabs(v);
  $('#nt-exp').onclick = () => Files.save((s ? s.title : c.title) + '.md', s ? sectionMD(s, '#') : courseMD(c), 'text/markdown');
  $('.doc', v)?.addEventListener('click', e => { const b = e.target.closest('[data-kp-prac]'); if (b && ITEMS.has(b.dataset.kpPrac)) practiceKp(ITEMS.get(b.dataset.kpPrac)); });
  $$('[data-jump]', v).forEach(b => b.onclick = () => { const t = $('#n-' + b.dataset.jump); if (t) scrollTo({ top: t.getBoundingClientRect().top + scrollY - 70, behavior: Motion.scroll() }); });
  v.insertAdjacentHTML('afterbegin', '<div class="readprog"><i id="nt-bar"></i></div>');
  $('#nt-bms').onclick = () => bookmarkSheet(c);
  const top = Nav.stack[Nav.stack.length - 1], pos = Reading.get(c.id), jump = top.params.jump;
  requestAnimationFrame(() => {
    if (jump) { Reading.scrollTo(jump); top.params = { ...top.params, jump: undefined }; }
    else if (!s && !top.y && pos?.it && $('#a-' + CSS.escape(pos.it))) { Reading.scrollTo(pos.it); toast('已回到上次读到的位置'); }
    Reading.track();
  });
}

/* ---- 阅读进度与书签（存在学习数据 app/state 中，随备份一起保存） ---- */
const Reading = {
  get: cid => S().reading?.[cid] || null,
  scrollTo(id, smooth) { const el = $('#a-' + CSS.escape(id)); if (el) scrollTo({ top: el.getBoundingClientRect().top + scrollY - 76, behavior: smooth ? 'smooth' : 'auto' }); },
  timer: 0, raf: 0,
  schedule() {
    if (this.raf || Nav.stack[Nav.stack.length - 1]?.view !== 'notes') return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.track(); });
  },
  track() {
    const top = Nav.stack[Nav.stack.length - 1]; if (top?.view !== 'notes') return;
    const h = document.documentElement.scrollHeight - innerHeight, y = ($('.fbar')?.offsetHeight || 50) + 24;
    let cur = null;
    for (const a of document.querySelectorAll('#view article[data-it]')) { if (a.getBoundingClientRect().bottom > y) { cur = a; break; } }
    const bar = $('#nt-bar');
    if (bar) bar.style.width = (h > 0 ? Math.min(100, scrollY / h * 100) : 100) + '%';
    if (!cur) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const it = ITEMS.get(cur.dataset.it); if (!it || Nav.stack[Nav.stack.length - 1]?.view !== 'notes') return;
      (S().reading ||= {})[top.params.course] = { it: it.id, sec: it.sec, at: Date.now() }; saveState();
    }, 800);
  }
};
addEventListener('scroll', () => Reading.schedule(), { passive: true });
document.addEventListener('click', e => { const b = e.target.closest('#view [data-bm]'), top = Nav.stack[Nav.stack.length - 1]; if (b && top?.view === 'notes') toggleBookmark(COURSES.get(top.params.course), b.dataset.bm); });
/* 讲义里的星标就是收藏（原来的「书签」与收藏是同一件事，已合并）：收藏的卡片也会出现在复习页的「收藏」里 */
const courseStars = c => courseSecs(c).flatMap(s => secItems(s)).filter(it => S().stars[it.id]); // 按讲义顺序
const bmBtn = (c, it) => { const on = !!S().stars[it.id]; return `<button class="bm ${on ? 'on' : ''}" data-bm="${it.id}" aria-label="${on ? '取消收藏' : '收藏'}" aria-pressed="${on}">${ico('star', '', on ? 'fill' : '')}</button>`; };
function toggleBookmark(c, id) {
  const on = !!S().stars[id], it = ITEMS.get(id);
  if (on) delete S().stars[id]; else S().stars[id] = 1;
  saveState(); Motion.haptic();
  const btn = $(`[data-bm="${CSS.escape(id)}"]`);
  if (btn) { btn.outerHTML = bmBtn(c, it || { id }); Motion.pop($(`[data-bm="${CSS.escape(id)}"]`), 1.25); }
  toast(on ? '已取消收藏' : '已收藏');
}
function bookmarkSheet(c) {
  const list = courseStars(c);
  const pos = Reading.get(c.id), posIt = pos && ITEMS.get(pos.it);
  const row = (id, last) => { const it = ITEMS.get(id), sec = SECS.get(it.sec); return `<button data-go-it="${it.id}">${ico(last ? 'flag' : 'star', '', last ? '' : 'fill')}<span class="grow">${last ? '上次读到：' : ''}${esc(plain(it.title || it.q).slice(0, 40))}<small>${esc(sec?.title || '')}</small></span>${last ? '' : `<span class="ibtn" data-del-bm="${it.id}" role="button" aria-label="取消收藏" style="color:var(--ink-3)">${ico('trash')}</span>`}</button>`; };
  const s = sheet('收藏', `${posIt ? `<div class="menu">${row(posIt.id, true)}</div>` : ''}${list.length ? `<div class="menu">${list.map(it => row(it.id)).join('')}</div>` : `<div class="empty">${tileIco('star')}<b>还没有收藏</b><span>点知识点右上角的星标收藏</span></div>`}`);
  $$('[data-del-bm]', s.body).forEach(x => x.onclick = e => { e.stopPropagation(); toggleBookmark(c, x.dataset.delBm); s.close(); bookmarkSheet(c); });
  $$('[data-go-it]', s.body).forEach(x => x.onclick = () => {
    s.close(); const id = x.dataset.goIt, top = Nav.stack[Nav.stack.length - 1];
    if (top.view === 'notes' && !top.params.sec && $('#a-' + CSS.escape(id))) Reading.scrollTo(id, true);
    else go('notes', { course: c.id, jump: id });
  });
}

