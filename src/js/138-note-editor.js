/* ============ 笔记编辑页：所见即所得的块编辑（参考 Notion：页面即画布，点哪里编辑哪里，不分阅读 / 编辑模式） ============
   正文仍以 Markdown 存在 n.body（导出、AI、备份都不变），打开时切成块：
   段落 p、标题 h1~h3、列表 ul、编号 ol、待办 todo、引用 quote、图片 img，
   以及原样保留的代码 / 作图 / 公式 / 表格 / 提示框（raw，点开后编辑源码）。
   不在编辑的块显示排版后的样子；正在编辑的那一块是文本框，只有它显示 **加粗**、$公式$ 这类行内标记。
   块的字段：{ t 类型, s 文字, on 待办已完成, ind 列表缩进, k/alt 图片, soft 与上一块之间只隔一个换行 } */
const NB_LIST = new Set(['ul', 'ol', 'todo']);
const NB_TEXT = new Set(['p', 'h1', 'h2', 'h3', 'ul', 'ol', 'todo', 'quote']);
const NB_TYPES = [['p', '正文', 'textx'], ['h1', '大标题', 'aa'], ['h2', '中标题', 'aa'], ['h3', '小标题', 'aa'], ['ul', '列表', 'list'], ['ol', '编号列表', 'list'], ['todo', '待办', 'todo'], ['quote', '引用', 'quote']];
const NB_PH = { p: '输入文字；开头输入 # - [] > 可换格式', h1: '大标题', h2: '中标题', h3: '小标题', ul: '列表', ol: '列表', todo: '待办事项', quote: '引用' };
const NB_EMPTY = '点这里开始写，或者用下面的 AI 帮你写';
const NB_IMG = /^!\[([^\]\n]*)\]\(img:([\w-]+)\)[ \t]*$/;
/* 段落开头的 Markdown 快捷输入 → 块类型 */
const NB_SHORT = /^(#{1,3}|[-*+]|\d+[.)]|\[ ?\]|[-*+] \[ ?\]|>) /;
const nbShort = m => { const k = m[1]; return /^#/.test(k) ? { t: 'h' + k.length } : /\[/.test(k) ? { t: 'todo', on: false } : /^\d/.test(k) ? { t: 'ol' } : k === '>' ? { t: 'quote' } : { t: 'ul' }; };

function nbParse(body) {
  const L = String(body || '').replace(/\r/g, '').split('\n'), out = [];
  let gap = true, m;
  const add = b => { b.soft = !gap && out.length > 0; out.push(b); gap = false; };
  const ind = s => Math.min(3, Math.floor(s.replace(/\t/g, '  ').length / 2));
  const upto = (i, re) => { while (i + 1 < L.length && re.test(L[i + 1])) i++; return i; };
  for (let i = 0; i < L.length; i++) {
    const l = L[i], st = i;
    if (!l.trim()) { gap = true; continue; }
    if (/^\s*```/.test(l)) { i++; while (i < L.length && !/^\s*```\s*$/.test(L[i])) i++; add({ t: 'raw', s: L.slice(st, i + 1).join('\n') }); continue; }
    if (/^\s*\$\$/.test(l)) { const t = l.trim(); if (t === '$$' || t.length < 5 || !t.endsWith('$$')) { i++; while (i < L.length && !L[i].includes('$$')) i++; } add({ t: 'raw', s: L.slice(st, i + 1).join('\n') }); continue; }
    if (/^\s*\|/.test(l)) { i = upto(i, /^\s*\|/); add({ t: 'raw', s: L.slice(st, i + 1).join('\n') }); continue; }
    if (/^>\s*\[!\w+\]/.test(l)) { i = upto(i, /^>/); add({ t: 'raw', s: L.slice(st, i + 1).join('\n') }); continue; }
    if ((m = l.match(NB_IMG))) add({ t: 'img', alt: m[1], k: m[2] });
    else if ((m = l.match(/^(#{1,6})\s+(.*)$/))) add({ t: 'h' + Math.min(3, m[1].length), s: m[2].trim() });
    else if ((m = l.match(/^(\s*)[-*+]\s+\[([ xX])\]\s?(.*)$/))) add({ t: 'todo', s: m[3], on: m[2] !== ' ', ind: ind(m[1]) });
    else if ((m = l.match(/^(\s*)[-*+]\s+(.*)$/))) add({ t: 'ul', s: m[2], ind: ind(m[1]) });
    else if ((m = l.match(/^(\s*)\d+[.)]\s+(.*)$/))) add({ t: 'ol', s: m[2], ind: ind(m[1]) });
    else if ((m = l.match(/^>\s?(.*)$/))) add({ t: 'quote', s: m[1] });
    else if (!gap && /^\s{2,}\S/.test(l) && NB_LIST.has(out[out.length - 1]?.t)) out[out.length - 1].s += ' ' + l.trim(); // 列表项的续行
    else add({ t: 'p', s: l.trim() });
  }
  return out;
}
function nbNum(B, i) {
  let k = 1; const d = B[i].ind || 0;
  for (let j = i - 1; j >= 0; j--) { const b = B[j]; if (NB_LIST.has(b.t) && (b.ind || 0) > d) continue; if (b.t === 'ol' && (b.ind || 0) === d) k++; else break; }
  return k;
}
function nbSer(B) {
  const out = [];
  B.forEach((b, i) => {
    const p = B[i - 1];
    if (i) out.push((NB_LIST.has(b.t) && NB_LIST.has(p.t)) || (b.soft && b.t === p.t && (b.t === 'p' || b.t === 'quote')) ? '\n' : '\n\n');
    const pad = '  '.repeat(b.ind || 0);
    out.push(b.t === 'p' || b.t === 'raw' ? b.s : b.t[0] === 'h' ? '#'.repeat(+b.t[1]) + ' ' + b.s : b.t === 'ul' ? pad + '- ' + b.s : b.t === 'ol' ? pad + nbNum(B, i) + '. ' + b.s
      : b.t === 'todo' ? pad + `- [${b.on ? 'x' : ' '}] ` + b.s : b.t === 'quote' ? '> ' + b.s : `![${b.alt || '配图'}](img:${b.k})`);
  });
  return out.join('');
}
/* 没出现在正文里的图片（比如被 AI 改写时丢了标记）补到末尾，不让图片“消失” */
function nbKeepImgs(B, n) {
  const lost = Object.keys(n.imgs || {}).filter(k => !B.some(b => b.t === 'img' && b.k === k));
  B.push(...lost.map(k => ({ t: 'img', k, alt: '配图' }))); return lost.length;
}
const nbMark = (b, i, B) => b.t === 'ul' ? '<span class="nbm">•</span>' : b.t === 'ol' ? `<span class="nbm">${nbNum(B, i)}.</span>`
  : b.t === 'todo' ? `<button class="nbm nbx" data-x role="checkbox" aria-checked="${!!b.on}" aria-label="完成">${ico('check')}</button>` : '';
function nbHTML(b, i, B, { ph = '', edit = false } = {}) {
  let c;
  if (edit) c = `<textarea class="nbta${b.t === 'raw' ? ' mono' : ''}" rows="1" placeholder="${esc(NB_PH[b.t] || '')}"></textarea>`;
  else if (b.t === 'img') c = `<figure class="nfig"><img data-nimg="${esc(b.k)}" alt="${esc(b.alt || '配图')}">${b.alt && b.alt !== '配图' ? `<figcaption>${esc(b.alt)}</figcaption>` : ''}</figure>`;
  else if (b.t === 'raw') c = md(b.s);
  else c = b.s.trim() ? md(b.s, { inline: true }) : ph ? `<span class="nbph">${esc(ph)}</span>` : '';
  return `<div class="nbk t-${b.t}${b.on ? ' on' : ''}${edit ? ' act' : ''}" style="--ind:${b.ind || 0}">${nbMark(b, i, B)}<div class="nbc">${c}</div></div>`;
}
/* 键盘弹出时，工具栏贴在键盘上方 */
if (window.visualViewport) {
  let lastKb = -1;
  const kb = () => {
    const k = Math.max(0, Math.round(innerHeight - visualViewport.height - visualViewport.offsetTop));
    if (k === lastKb) return;
    lastKb = k;
    const r = document.documentElement.style; r.setProperty('--kb', k + 'px'); r.setProperty('--nokb', k > 40 ? '0' : '1');
  };
  visualViewport.addEventListener('resize', kb); visualViewport.addEventListener('scroll', kb);
}

let noteSaveTimer = 0, notePendingSave = null;
function flushNoteEditor() {
  if (!notePendingSave) return;
  const fn = notePendingSave; notePendingSave = null;
  clearTimeout(noteSaveTimer); noteSaveTimer = 0;
  fn();
}
function viewNote({ id }) {
  const n = Notes.get(id), v = $('#view'); if (!n) return back();
  n.imgs ||= {}; const c = n.course ? COURSES.get(n.course) : null, top = Nav.stack[Nav.stack.length - 1], sec = c && n.sec && SECS.get(n.sec);
  let B = nbParse(n.body);
  if (nbKeepImgs(B, n)) { n.body = nbSer(B); Store.put('note/' + n.id, n); }
  const linkLabel = c ? `${esc(c.title)}${sec ? ' / ' + esc(sec.title) : ' / 关联小节'}` : '关联课程';
  v.innerHTML = appbar('', `<button class="ibtn" id="ne-more" aria-label="更多">${ico('more')}</button>`) + `<div class="wrap"><div class="ned">
  <button class="nlink${c ? '' : ' unlinked'}" id="ne-sec">${c ? courseMark(c) : ico('link', 'nlink-i')}<span>${linkLabel}</span>${ico('down')}</button>
  <textarea class="ntitle" id="ne-title" rows="1" placeholder="无标题" maxlength="80"></textarea>
  <div class="small nmeta" id="ne-saved">${fmtWhen(n.updated)}</div>
  <div class="nbe md" id="ne-body"></div>
  <div class="nbtail" id="ne-tail"></div>
  </div></div>
  <div class="nbar" role="toolbar" aria-label="笔记工具">
    <button data-nb="ai" aria-label="AI 帮写">${ico('spark')}<span>AI</span></button>
    <button data-nb="type" aria-label="转换为">${ico('aa')}</button>
    <button data-nb="todo" aria-label="待办">${ico('todo')}</button>
    <button data-nb="pic" aria-label="插入图片">${ico('imgadd')}</button>
    <span class="grow"></span>
    <button data-nb="kbd" aria-label="收起键盘">${ico('kbd')}</button>
  </div>`;
  const box = $('#ne-body', v), ti = $('#ne-title', v), bar = $('.nbar', v);
  let cur = null; // 正在编辑的块
  const nodes = () => [...box.children], ix = el => nodes().indexOf(el);
  const save = () => { clearTimeout(noteSaveTimer); noteSaveTimer = 0; notePendingSave = null; Notes.save(n); const sv = $('#ne-saved'); if (sv) { sv.classList.remove('saving'); sv.textContent = '已保存 · ' + fmtWhen(n.updated); } };
  const later = () => { const sv = $('#ne-saved'); if (sv && !sv.classList.contains('saving')) { sv.classList.add('saving'); sv.textContent = '保存中…'; } clearTimeout(noteSaveTimer); notePendingSave = save; noteSaveTimer = setTimeout(save, 600); };
  const sync = () => { n.body = nbSer(B); later(); };
  const fit = ta => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
  const disp = i => { const el = h(nbHTML(B[i], i, B, { ph: B.length === 1 ? NB_EMPTY : '' })); if (B[i].t === 'img') hydrateImgs(el, n); return el; };
  const draw = () => { if (!B.length) B.push({ t: 'p', s: '' }); cur = null; box.replaceChildren(...B.map((_, i) => disp(i))); };
  const renum = () => nodes().forEach((el, i) => { const m = B[i]?.t === 'ol' && $('.nbm', el); if (m) m.textContent = nbNum(B, i) + '.'; });
  /* 换块类型时不替换正在输入的文本框（不打断输入法，键盘也不会收起） */
  const restyle = (el, b) => {
    el.className = `nbk t-${b.t}${b.on ? ' on' : ''}${el === cur ? ' act' : ''}`; el.style.setProperty('--ind', b.ind || 0);
    $('.nbm', el)?.remove(); const mk = nbMark(b, ix(el), B); if (mk) el.prepend(h(mk));
    const ta = $('textarea', el); if (ta) ta.placeholder = NB_PH[b.t] || '';
    renum();
  };
  const deactivate = () => { const el = cur; cur = null; if (el?.isConnected) el.replaceWith(disp(ix(el))); };
  /** @param {number} i @param {number | 'end' | 'start'} [at] 光标位置 */
  const activate = (i, at = 'end') => {
    const b = B[i]; if (!b || b.t === 'img') return null;
    const old = cur; let el = nodes()[i];
    if (el !== cur) { const act = h(nbHTML(b, i, B, { edit: true })); el.replaceWith(act); el = cur = act; const t = $('textarea', act); t.value = b.s; bindTa(t, act); }
    const ta = $('textarea', el); ta.focus({ preventScroll: true }); fit(ta);
    const p = at === 'end' ? ta.value.length : at === 'start' ? 0 : Math.max(0, Math.min(at, ta.value.length)); ta.setSelectionRange(p, p);
    ta.scrollIntoView({ block: 'nearest' });
    if (old && old !== el && old.isConnected) old.replaceWith(disp(ix(old)));
    return ta;
  };
  /* 回车（或粘贴多行）：拆成多个块；空的列表项、标题、引用里回车变回正文 */
  const splitLines = (el, val, caret) => {
    const i = ix(el), b = B[i], after = val.slice(caret), L = val.split('\n'), ta = $('textarea', el);
    if (L.length === 2 && !L[0] && !L[1] && b.t !== 'p') { Object.assign(b, { t: 'p', s: '', ind: 0 }); delete b.on; ta.value = ''; restyle(el, b); sync(); return; }
    b.s = L[0]; ta.value = b.s; fit(ta);
    const cont = NB_LIST.has(b.t) ? { t: b.t, ind: b.ind || 0, ...(b.t === 'todo' ? { on: false } : {}) } : { t: 'p' };
    const add = L.slice(1).map(l => { const q = nbParse(l)[0]; return q && q.t !== 'p' ? { ...q, soft: false } : { ...cont, s: l }; });
    B.splice(i + 1, 0, ...add);
    let ref = el; add.forEach((_, k) => { const d = disp(i + 1 + k); ref.after(d); ref = d; });
    renum(); sync();
    const last = i + add.length; activate(last, Math.max(0, (B[last].s || '').length - after.length));
  };
  const bindTa = (ta, el) => {
    ta.addEventListener('input', e => {
      const i = ix(el), b = B[i]; if (i < 0) return;
      if (b.t !== 'raw' && ta.value.includes('\n')) return splitLines(el, ta.value, ta.selectionStart);
      if (!e.isComposing && b.t === 'p') { const m = ta.value.match(NB_SHORT); if (m) { const p = Math.max(0, ta.selectionStart - m[0].length); Object.assign(b, nbShort(m)); ta.value = ta.value.slice(m[0].length); ta.setSelectionRange(p, p); restyle(el, b); Motion.anim(el, [{ transform: 'translateX(-5px)', opacity: .78 }, { transform: 'none', opacity: 1 }], { duration: 200, easing: Motion.OUT }); } }
      b.s = ta.value; fit(ta); sync();
    });
    ta.addEventListener('keydown', e => {
      if (e.isComposing || e.keyCode === 229) return;
      const i = ix(el), b = B[i], a = ta.selectionStart, z = ta.selectionEnd;
      if (e.key === 'Backspace' && a === 0 && z === 0 && b.t !== 'raw') {
        if (b.t !== 'p') { e.preventDefault(); Object.assign(b, { t: 'p', ind: 0 }); delete b.on; restyle(el, b); sync(); return; } // 先变回正文（同 Notion）
        const p = B[i - 1]; if (!p) return;
        e.preventDefault();
        if (NB_TEXT.has(p.t)) { const at = p.s.length; p.s += b.s; B.splice(i, 1); cur = null; activate(i - 1, at); el.remove(); renum(); sync(); return; }
        if (!b.s) { B.splice(i, 1); cur = null; el.remove(); renum(); sync(); if (p.t === 'raw') activate(i - 1, 'end'); }
        return;
      }
      if (e.key === 'ArrowUp' && a === 0 && z === 0 && i > 0 && B[i - 1].t !== 'img') { e.preventDefault(); activate(i - 1, 'end'); }
      else if (e.key === 'ArrowDown' && a === ta.value.length && i < B.length - 1 && B[i + 1].t !== 'img') { e.preventDefault(); activate(i + 1, 'start'); }
    });
    ta.addEventListener('blur', () => setTimeout(() => { if (cur === el && document.activeElement !== ta) deactivate(); }, 60));
  };
  /* 点在哪个字上，光标就放在哪里（含行内标记的块放到末尾） */
  const caretFrom = (e, el, b) => {
    if (/[*=`$\\]/.test(b.s)) return 'end';
    const cbox = $('.nbc', el), r = document.caretRangeFromPoint?.(e.clientX, e.clientY), q = !r && document.caretPositionFromPoint?.(e.clientX, e.clientY);
    const node = r ? r.startContainer : q?.offsetNode, off = r ? r.startOffset : q?.offset;
    if (!node || !cbox.contains(node)) return 'end';
    const rg = document.createRange(); rg.setStart(cbox, 0); rg.setEnd(node, off); return rg.toString().length;
  };
  const toggleTodo = el => {
    const b = B[ix(el)]; b.on = !b.on; el.classList.toggle('on', b.on);
    const ck = $('[data-x]', el); ck?.setAttribute('aria-checked', b.on);
    if (b.on && ck && Motion.ok()) { Motion.anim(ck, [{ transform: 'scale(.76)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: 360, easing: Motion.SPRING }); ck.classList.remove('tdpop'); void ck.offsetWidth; ck.classList.add('tdpop'); IconFx.play($('.ic', ck)); }
    sync(); Motion.haptic('ok');
  };
  box.addEventListener('pointerdown', e => { if (e.target.closest('[data-x]')) e.preventDefault(); }); // 勾选待办不打断正在输入的块
  box.addEventListener('click', e => {
    const el = e.target.closest('.nbk'); if (!el) return;
    if (e.target.closest('[data-x]')) return toggleTodo(el);
    if (el === cur) return;
    const i = ix(el), b = B[i];
    if (b.t === 'img') return imgMenu(b);
    if (e.target.closest('a,button,input,summary,.vz-ctl')) return; // 图里的按钮（放大、播放等）
    activate(i, b.t === 'raw' ? 'end' : caretFrom(e, el, b));
  });
  $('#ne-tail', v).onclick = () => { const l = B[B.length - 1]; if (l?.t === 'p' && !l.s) return activate(B.length - 1); B.push({ t: 'p', s: '' }); box.append(disp(B.length - 1)); sync(); activate(B.length - 1); };
  /* 标题：回车跳到正文第一块 */
  const fitT = () => fit(ti);
  ti.value = n.title; requestAnimationFrame(fitT);
  ti.oninput = () => {
    const enter = ti.value.includes('\n'); if (enter) ti.value = ti.value.replace(/\n/g, '');
    n.title = ti.value; fitT(); later();
    if (enter) { if (!NB_TEXT.has(B[0]?.t)) { B.unshift({ t: 'p', s: '' }); box.prepend(disp(0)); renum(); } activate(0, 'start'); }
  };
  [ti, box].forEach(x => { x.addEventListener('focusin', () => bar.classList.add('kb')); x.addEventListener('focusout', () => setTimeout(() => bar.classList.toggle('kb', !!document.activeElement?.closest?.('#ne-body, #ne-title')), 80)); });

  /* ---- 整篇替换 / 插入（AI 结果） ---- */
  const setBody = t => { B = nbParse(t); nbKeepImgs(B, n); n.body = nbSer(B); draw(); save(); Motion.haptic('ok'); };
  const insertAfter = (i, t) => { B.splice(i + 1, 0, ...nbParse(t)); setBody(nbSer(B)); };
  const replaceSel = (p, t) => { const b = B[p.i]; b.s = b.s.slice(0, p.a) + t + b.s.slice(p.b); setBody(nbSer(B)); };
  const pickImage = i => {
    const inp = h('<input type="file" accept="image/*" hidden>'); document.body.append(inp);
    inp.onchange = async () => { const f = inp.files[0]; inp.remove(); if (!f) return; const k = await addNoteImage(n, { blob: f }); B.splice((i >= 0 ? i : B.length - 1) + 1, 0, { t: 'img', k, alt: '配图' }); setBody(nbSer(B)); toast('已插入图片'); };
    inp.click();
  };
  const imgMenu = b => menuSheet('图片', [{ icon: 'trash', label: '删除图片', cls: 'danger', run: async () => {
    if (!await confirmBox('删除图片', '图片会从这篇笔记中删除。', '删除', true)) return;
    Files.del(n.imgs[b.k]); delete n.imgs[b.k]; const j = B.indexOf(b); if (j >= 0) { B.splice(j, 1); nodes()[j]?.remove(); renum(); } if (!B.length) draw(); n.body = nbSer(B); save();
  } }]);
  const setType = (i, t) => {
    const b = B[i], el = nodes()[i]; b.t = t; if (!NB_LIST.has(t)) b.ind = 0; if (t === 'todo') b.on = !!b.on; else delete b.on;
    if (el === cur) restyle(el, b); else { el.replaceWith(disp(i)); renum(); } sync();
  };
  const T = {
    draft: () => noteDraftSheet(n, async (t, imgs) => { for (const b of imgs) { const k = await addNoteImage(n, { blob: b }); t += `\n\n![配图](img:${k})`; } ti.value = n.title; fitT(); setBody((n.body.trim() ? n.body.trimEnd() + '\n\n' : '') + t.trim()); }),
    polish: ({ sel: p }) => { const src = p ? p.text : n.body; if (!src.trim()) return toast('先写点内容再润色');
      aiWriteSheet({ title: p ? '润色选中内容' : '润色', prompt: () => `你在帮一位学生润色自己写的学习笔记${c ? `（课程「${c.title}」）` : ''}。修正错别字和不通顺的句子，让表达更清楚、有条理；保持第一人称、原有观点和语气，不要增加新观点，不要删掉内容。${NOTE_RULES}\n\n笔记原文：\n${src}`,
        actions: [{ label: '替换原文', pri: true, run: t => p ? replaceSel(p, t) : setBody(t) }] }); },
    expand: ({ sel: p }) => { const src = p ? p.text : n.body; if (!src.trim()) return toast('先写几句想法，AI 再帮你扩写');
      const ctxText = noteCtx(n);
      aiWriteSheet({ title: p ? '扩写选中内容' : '扩写', prompt: () => `你在帮一位学生扩写自己的学习笔记。保持原意、第一人称和原有结构，补充解释、具体例子${ctxText ? '以及与课程知识点的联系（参考下面的课程资料，不要编造学生没提过的个人经历）' : '（不要编造学生没提过的个人经历）'}，篇幅约为原来的 1.5~2 倍。${NOTE_RULES}${ctxText ? `\n\n课程资料：\n${ctxText}` : ''}\n\n要扩写的内容：\n${src}`,
        actions: [{ label: '插入到后面', run: t => insertAfter(p ? p.i : B.length - 1, t) }, { label: '替换原文', pri: true, run: t => p ? replaceSel(p, t) : setBody(t) }] }); },
    points: () => { if (!n.body.trim()) return toast('笔记还是空的');
      aiWriteSheet({ title: '提炼要点', prompt: () => `把下面这篇学习笔记提炼成 3~6 条要点，每条一句话，用 Markdown 列表输出，第一行写「**要点**」。只输出这些内容。\n\n${n.body.replace(new RegExp(IMG_MARK.source, 'gm'), '')}`,
        actions: [{ label: '放到末尾', run: t => insertAfter(B.length - 1, t) }, { label: '放到开头', pri: true, run: t => insertAfter(-1, t) }] }); }
  };

  /* ---- 键盘上方的工具栏（同 Notion）：按下时先记住正在编辑的块和选中的文字，再打开弹层 ---- */
  const snap = () => {
    const i = cur ? ix(cur) : -1, ta = cur && $('textarea', cur), a = ta?.selectionStart ?? 0, z = ta?.selectionEnd ?? 0, t = ta ? ta.value.slice(a, z) : '';
    return { i, sel: z > a && t.trim() ? { i, a, b: z, text: t } : null };
  };
  let ctx = null;
  bar.addEventListener('pointerdown', e => { if (e.target.closest('[data-nb]')) { e.preventDefault(); ctx = snap(); } });
  bar.addEventListener('mousedown', e => e.preventDefault());
  const TB = {
    ai: x => menuSheet('AI', [
      { icon: 'spark', label: '帮我写', sub: '结合学习记录写，可以加图片、文件、链接', run: () => T.draft() },
      { icon: 'wand', label: '润色', sub: x.sel ? '只润色选中的文字' : '润色全文；选中一段文字时只润色那一段', run: () => T.polish(x) },
      { icon: 'grow', label: '扩写', sub: x.sel ? '只扩写选中的文字' : '扩写全文；选中一段文字时只扩写那一段', run: () => T.expand(x) },
      { icon: 'listck', label: '提炼要点', run: () => T.points() }]),
    type: x => { const b = B[x.i]; if (!b || !NB_TEXT.has(b.t)) return toast('先点一下要转换的那一段');
      menuSheet('转换为', NB_TYPES.map(([t, l, i]) => ({ icon: t === b.t ? 'check' : i, label: l, run: () => setType(x.i, t) }))); },
    todo: x => { if (B[x.i] && NB_TEXT.has(B[x.i].t)) return setType(x.i, B[x.i].t === 'todo' ? 'p' : 'todo');
      const l = B[B.length - 1]; if (l?.t === 'p' && !l.s) setType(B.length - 1, 'todo'); else { B.push({ t: 'todo', s: '', on: false }); box.append(disp(B.length - 1)); sync(); } activate(B.length - 1); },
    pic: x => pickImage(x.i),
    kbd: () => { document.activeElement?.blur?.(); deactivate(); bar.classList.remove('kb'); }
  };
  bar.addEventListener('click', e => { const b = e.target.closest('[data-nb]'); if (!b) return; const x = ctx || snap(); ctx = null; TB[b.dataset.nb](x); });

  /* ---- 页面其它操作 ---- */
  const leave = () => { clearTimeout(noteSaveTimer); noteSaveTimer = 0; notePendingSave = null; if (Notes.empty(n)) Notes.del(n); else save(); back(); };
  $('[data-back]', v).onclick = leave;
  const pickLinkCourse = () => {
    const cs = shownCourses(); if (!cs.length) return toast('还没有可关联的课程');
    const items = [
      ...(c ? [{ icon: 'x', label: '不关联（独立笔记）', sub: '取消与课程的关联', run: () => { n.course = null; n.sec = null; save(); refresh(); } }] : []),
      ...cs.map(x => ({ icon: x.id === n.course ? 'check' : 'book', label: x.title, sub: x.cat, run: () => { if (n.course !== x.id) { n.course = x.id; n.sec = null; save(); refresh(); } } }))
    ];
    menuSheet('关联课程', items);
  };
  $('#ne-sec').onclick = () => {
    if (!c) return pickLinkCourse();
    const cs = shownCourses();
    menuSheet('关联课程与小节', [
      { icon: 'x', label: '不关联（独立笔记）', sub: '取消与课程的关联', run: () => { n.course = null; n.sec = null; save(); refresh(); } },
      ...(cs.length > 1 ? [{ icon: 'book', label: '更换关联课程', sub: `当前：${c.title}`, run: pickLinkCourse }] : []),
      ...(n.sec ? [{ icon: 'x', label: '不关联小节', sub: `仅关联「${c.title}」`, run: () => { n.sec = null; save(); refresh(); } }] : []),
      ...courseSecs(c).map(x => ({ icon: x.id === n.sec ? 'check' : 'doc', label: x.title, sub: CHAPS.get(x.chap)?.title, run: () => { n.sec = x.id; save(); refresh(); } }))
    ]);
  };
  $('#ne-more').onclick = () => menuSheet('笔记', [
    { icon: 'download', label: '导出为 Markdown', run: () => Files.save((n.title.trim() || '笔记') + '.md', noteMD(n), 'text/markdown') },
    { icon: 'list', label: '复制全文', run: () => copyText(noteMD(n)) },
    { icon: 'trash', label: '删除笔记', cls: 'danger', run: async () => { if (!await confirmBox('删除笔记', '删除后不能恢复。', '删除', true)) return; clearTimeout(noteSaveTimer); noteSaveTimer = 0; notePendingSave = null; Notes.del(n); back(); toast('已删除'); } }
  ]);
  draw();
  if (top.params.fresh && !top.params.ai) setTimeout(() => n.title ? activate(0) : ti.focus(), 350);
  if (top.params.fresh) top.params = { ...top.params, fresh: 0 }; // 改关联小节等原地重绘时不再自动聚焦
  if (top.params.ai) { top.params = { ...top.params, ai: 0 }; setTimeout(() => T.draft(), 380); }
}
