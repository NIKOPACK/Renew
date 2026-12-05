/* ============ 搜索 ============ */
/* 一起搜：卡片（知识点、题目、解答，以及卡片上写的笔记）和我的笔记 */
let searchQ = '';
function viewSearch() {
  const v = $('#view');
  v.innerHTML = appbar('搜索') + `<div class="wrap"><div class="stack" style="padding-top:6px"><div class="searchbox">${ico('search')}<input id="sq" class="grow" placeholder="搜索知识点、题目、笔记" value="${esc(searchQ)}" autocomplete="off"></div><div id="sr"></div></div></div>`;
  $('[data-back]', v).onclick = back;
  const inp = $('#sq'), run = () => {
    const box = $('#sr'); if (!box || !inp.isConnected) return;
    searchQ = inp.value.trim(); if (!searchQ) { box.innerHTML = '<p class="small" style="text-align:center;margin-top:30px">输入关键词，在所有课程和笔记中查找</p>'; return; }
    const q = searchQ.toLowerCase(), re = new RegExp(searchQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const snip = text => { const k = text.toLowerCase().indexOf(q); return k > 30 ? '…' + text.slice(k - 20, k + 70) : text.slice(0, 90); };
    const hl = text => esc(text).replace(re, m => `<mark>${m}</mark>`);
    const notes = [];
    for (const n of Notes.all()) {
      if (S().hiddenCourses[n.course] || !COURSES.has(n.course)) continue;
      const title = n.title || '', body = noteSnippetFull(n);
      if ((title + ' ' + body).toLowerCase().includes(q)) notes.push([title.toLowerCase().includes(q) ? 0 : 1, n, title, body]);
    }
    notes.sort((a, b) => a[0] - b[0] || b[1].updated - a[1].updated);
    const res = [];
    for (const it of ITEMS.values()) {
      if (!visible(it) || S().hiddenCourses[it.course]) continue;
      const cn = S().notes?.[it.id] || '', t = ((it.title || '') + ' ' + it.q + ' ' + (it.d || '') + ' ' + (it.x || '') + ' ' + (it.o || []).join(' ')).toLowerCase(), inCard = t.includes(q), inNote = !inCard && cn.toLowerCase().includes(q);
      if (inCard || inNote) res.push([(it.title || '').toLowerCase().includes(q) ? 0 : inNote ? 2 : 1, it, inNote]);
      if (res.length > 300) break;
    }
    res.sort((a, b) => a[0] - b[0]);
    const total = notes.length + res.length;
    if (!total) { box.innerHTML = '<div class="empty">' + tileIco('search') + '<span>没有找到相关内容</span></div>'; return; }
    const noteRows = notes.slice(0, 30).map(([, n, title, body]) => { const c = COURSES.get(n.course), s = n.sec && SECS.get(n.sec);
      return `<button class="li" data-note="${n.id}"><span class="grow"><div class="m" style="margin:0 0 3px;color:${c.color};font-weight:700">${esc(c.title)}${s ? ' · ' + esc(s.title) : ''} · 我的笔记</div><div class="t" style="font-weight:600;font-size:14px">${hl(title ? title + (body ? ' · ' + snip(body) : '') : snip(body))}</div></span>${ico('chev', 'chev')}</button>`; }).join('');
    const cardRows = res.slice(0, 80).map(([, it, inNote]) => { const c = COURSES.get(it.course), s = SECS.get(it.sec), text = inNote ? plain(S().notes[it.id]) : plain((it.title ? it.title + ' ' : '') + it.q);
      return `<button class="li" data-it="${it.id}"><span class="grow"><div class="m" style="margin:0 0 3px;color:${c.color};font-weight:700">${esc(c.title)} · ${esc(s.title)} · ${TYPE_LABEL[it.t]}${inNote ? ' · 卡片笔记' : ''}</div><div class="t" style="font-weight:600;font-size:14px">${hl(snip(text))}</div></span>${ico('chev', 'chev')}</button>`; }).join('');
    box.innerHTML = `<div class="small" style="margin:0 2px 8px">找到 ${total} 个</div>`
      + (notes.length ? `<div class="gh" style="margin-top:0"><b>我的笔记</b><span>${notes.length}</span></div><section class="card list" style="margin-bottom:14px">${noteRows}</section>` : '')
      + (res.length ? `${notes.length ? `<div class="gh"><b>卡片</b><span>${res.length}</span></div>` : ''}<section class="card list">${cardRows}</section>` : '');
    $$('[data-it]', box).forEach(b => b.onclick = () => go('session', { kind: 'items', ids: [b.dataset.it] }));
    $$('[data-note]', box).forEach(b => b.onclick = () => go('note', { id: b.dataset.note }));
  };
  let timer = 0;
  inp.oninput = () => { clearTimeout(timer); if (!inp.value.trim()) run(); else timer = setTimeout(run, 80); };
  run(); setTimeout(() => inp.focus(), 50);
}
/* 笔记正文的纯文字（去掉图片标记），用于搜索 */
const noteSnippetFull = n => plain(String(n.body || '').replace(new RegExp(IMG_MARK.source, 'gm'), '')).replace(/\s+/g, ' ').trim();
