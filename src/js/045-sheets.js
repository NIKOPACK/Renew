/* ============ 弹层 ============ */
let sheetSeq = 0;
/* 弹层是模态的：打开时焦点移到标题，背后的页面和下层弹层设为 inert（读屏、Tab 都进不去），关闭时撤掉。
   正在输入（输入框、可编辑区域里有焦点）时不动焦点也不设 inert，免得收起键盘、丢掉光标位置 */
const openSheets = [];
/** @type {Set<HTMLElement>} */
const inertEls = new Set();
/* 是不是鼠标用户：鼠标按下后算，按 Tab 后不算（触屏、读屏也不算）。关弹层、返回上一页时把焦点放回原处，以及聚焦的按钮自己接管回车和空格，
   都只对非鼠标用户做：鼠标点过的按钮在 Chromium 里也会拿到焦点，焦点放回去后再按空格会重新点开它，和以前的快捷键冲突 */
const InputMode = { mouse: false };
addEventListener('pointerdown', e => { InputMode.mouse = e.pointerType === 'mouse'; }, true);
addEventListener('keydown', e => { if (e.key === 'Tab') InputMode.mouse = false; }, true);
const typingIn = a => !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
function syncInert() {
  const top = openSheets.at(-1) || (typeof Detail !== 'undefined' && Detail.el?.isConnected ? Detail.el : null);
  const a = document.activeElement, keep = typingIn(a) && !top?.contains(a);
  /** @type {Set<HTMLElement>} */
  const want = new Set(top && !keep ? /** @type {HTMLElement[]} */ ([...document.body.children]).filter(el => el !== top && !el.matches('.toast, script')) : []); // 提示条要照常播报
  // 用集合追踪已标 inert 的元素（即便转场把悬浮栏从 body 挪回 #view 也能准确撤销，免全树 querySelectorAll）
  for (const el of [...inertEls]) if (!want.has(el)) { el.inert = false; delete el.dataset.sheetInert; inertEls.delete(el); }
  for (const el of want) { if (!el.inert) { el.inert = true; el.dataset.sheetInert = '1'; } inertEls.add(el); }
}
function sheet(title, body) {
  const tid = 'sh-t-' + (++sheetSeq), prevFocus = document.activeElement;
  const w = h(`<div class="sheet-wrap"><div class="sheet-bg"></div><section class="sheet" role="dialog" aria-modal="true" aria-labelledby="${tid}"><div class="grab"></div><header class="sheet-h"><h2 id="${tid}"></h2><button class="ibtn" data-close aria-label="关闭">${ico('close')}</button></header><div class="sheet-b"></div></section></div>`);
  $('h2', w).textContent = title;
  const b = $('.sheet-b', w); if (typeof body === 'string') b.innerHTML = body; else if (body) b.append(body);
  const api = { el: w, body: b, onclose: null, closing: false, close() {
    if (api.closing) return; api.closing = true;
    const sh = $('.sheet', w), bg = $('.sheet-bg', w), from = sh.style.transform || 'translateY(0)', bgOp = bg ? getComputedStyle(bg).opacity : '1';
    w.style.pointerEvents = 'none';
    const i = openSheets.indexOf(w); if (i >= 0) openSheets.splice(i, 1); syncInert();
    let ended = false;
    const finish = () => {
      if (ended) return; ended = true;
      w.remove();
      if (InputMode.mouse || (document.activeElement && document.activeElement !== document.body)) return;
      const top = openSheets.at(-1), ok = prevFocus?.isConnected && !prevFocus.matches?.(':disabled') && (top ? top.contains(prevFocus) : !prevFocus.closest?.('.sheet-wrap'));
      if (ok) prevFocus.focus?.({ preventScroll: true });
      if (top && (!document.activeElement || document.activeElement === document.body)) $('h2', top)?.focus({ preventScroll: true });
    };
    const isModal = typeof innerWidth !== 'undefined' && innerWidth >= 720 && !api._dragged;
    const a = isModal
      ? Motion.anim(sh, [{ transform: from === 'translateY(0)' ? 'none' : from, opacity: 1 }, { transform: 'scale(.955) translateY(8px)', opacity: 0 }], { duration: 155, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' })
      : Motion.anim(sh, [{ transform: from }, { transform: 'translateY(100%)' }], { duration: 185, easing: Motion.E, fill: 'forwards' });
    Motion.anim(bg, [{ opacity: bgOp }, { opacity: 0 }], { duration: isModal ? 160 : 185, easing: Motion.OUT, fill: 'forwards' });
    if (a) a.onfinish = a.oncancel = finish; else finish();
    api.onclose?.();
  } };
  const openedAt = performance.now();
  $('.sheet-bg', w).onclick = () => { if (performance.now() - openedAt >= 180) api.close(); };
  $('[data-close]', w).onclick = () => api.close();
  document.body.append(w); sheetDrag(api); Motion.rings?.(b);
  const t = $('h2', w); t.tabIndex = -1; if (!typingIn(document.activeElement)) t.focus({ preventScroll: true });
  openSheets.push(w); syncInert();
  return api;
}
function confirmBox(title, msg, ok = '确定', danger = false) {
  return new Promise(res => {
    const s = sheet(title, `<p style="margin:0;color:var(--ink-2);line-height:1.65">${esc(msg)}</p><div class="acts"><button class="btn" data-v="0">取消</button><button class="btn ${danger ? 'danger' : 'pri'}" data-v="1">${esc(ok)}</button></div>`);
    let done = false; s.onclose = () => { if (!done) res(false); };
    $$('[data-v]', s.body).forEach(b => b.onclick = () => { done = true; s.close(); res(b.dataset.v === '1'); });
  });
}
function menuSheet(title, items) {
  const s = sheet(title, `<div class="menu">${items.filter(Boolean).map((m, i) => `<button data-i="${i}" class="${m.cls || ''}">${m.icon ? ico(m.icon) : ''}<span class="grow">${esc(m.label)}${m.sub ? `<small>${esc(m.sub)}</small>` : ''}</span></button>`).join('')}</div>`);
  const list = items.filter(Boolean);
  $$('[data-i]', s.body).forEach(b => b.onclick = () => { s.close(); list[+b.dataset.i].run(); });
  return s;
}
function copyText(text, msg) {
  const fallback = () => { const s = sheet('复制下面的内容', `<textarea class="inp" style="min-height:260px" readonly></textarea><p class="small" style="margin:0">长按全选后复制。</p>`); const ta = $('textarea', s.body); ta.value = text; ta.focus(); ta.select(); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => toast(msg || '已复制'), fallback); else fallback();
}
