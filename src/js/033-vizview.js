/* ============ 图示查看器：点开任意一张图，全屏自由缩放、拖动 ============ */
/* 缩放时直接改 SVG 的显示尺寸（而不是把位图放大），任何倍数下都清晰。
   手势：双指缩放、单指拖动、双击放大/还原；电脑上按住 Ctrl 滚轮或触控板捏合缩放，滚轮拖动。 */
const VizView = {
  open(fig) {
    const src = $('.vz-fr:not([hidden]) svg', fig) || $('.vz-stage > svg', fig) || $('svg', fig); if (!src || src.closest('button')) return;
    const vb = src.viewBox.baseVal, bw = vb.width || src.getBBox().width, bh = vb.height || src.getBBox().height;
    const svg = src.cloneNode(true); svg.removeAttribute('style');
    VizView._mount({
      label: '查看图示', cls: 'viz', bw, bh, node: svg,
      resize(w, h) { svg.setAttribute('width', w); svg.setAttribute('height', h); }
    });
  },
  openImg(imgEl) {
    const url = imgEl?.currentSrc || imgEl?.src; if (!url) return;
    const bw = imgEl.naturalWidth || imgEl.clientWidth || 800, bh = imgEl.naturalHeight || imgEl.clientHeight || 600;
    const pic = document.createElement('img'); pic.src = url; pic.alt = imgEl.alt || '插图'; pic.draggable = false;
    const cap = imgEl.closest('.cfig')?.querySelector('figcaption')?.textContent || (imgEl.alt && !/^(?:插图|配图|image|img)$/i.test(imgEl.alt) ? imgEl.alt : '');
    VizView._mount({
      label: '查看图片', cls: 'vzv-img', bw, bh, node: pic, cap,
      resize(w, h) { pic.style.width = w + 'px'; pic.style.height = h + 'px'; }
    });
  },
  _mount({ label, cls, bw, bh, node, cap = '', resize }) {
    const w = h(`<div class="vzv" role="dialog" aria-label="${esc(label)}">
      <div class="vzv-sc"><div class="vzv-in ${cls}"></div></div>
      ${cap ? `<div class="vzv-cap">${esc(cap)}</div>` : ''}
      <div class="vzv-bar"><button class="ibtn" data-z="close" aria-label="关闭">${ico('close')}</button><span class="grow"></span>
        <button class="ibtn" data-z="out" aria-label="缩小">${ico('minus')}</button><button class="vzv-pct" data-z="fit" aria-label="适合屏幕">100%</button><button class="ibtn" data-z="in" aria-label="放大">${ico('plus')}</button></div>
    </div>`);
    const sc = $('.vzv-sc', w), inner = $('.vzv-in', w), pct = $('.vzv-pct', w);
    inner.append(node); document.body.append(w); document.body.classList.add('vzv-on');
    const fit = () => Math.max(.1, Math.min((sc.clientWidth - 32) / bw, (sc.clientHeight - 32) / bh, 4));
    let s = 0;
    const r = n => Math.round(n * 10) / 10;
    const set = (ns, fx = sc.clientWidth / 2, fy = sc.clientHeight / 2) => {
      if (!w.isConnected) return;
      ns = Math.max(fit() * .5, Math.min(ns, 12));
      const ox = sc.scrollLeft + fx - inner.offsetLeft, oy = sc.scrollTop + fy - inner.offsetTop, k = s ? ns / s : 1;
      s = ns; const cw = r(bw * s), ch = r(bh * s);
      resize(cw, ch);
      inner.style.width = cw + 'px'; inner.style.height = ch + 'px';
      sc.scrollLeft = inner.offsetLeft + ox * k - fx; sc.scrollTop = inner.offsetTop + oy * k - fy;
      pct.textContent = Math.round(s / fit() * 100) + '%';
    };
    const raf = requestAnimationFrame(() => set(fit()));
    let closing = false;
    const onResize = () => { if (!closing && w.isConnected) set(s); };
    const close = () => {
      if (closing) return; closing = true;
      cancelAnimationFrame(raf); document.body.classList.remove('vzv-on'); removeEventListener('keydown', key); removeEventListener('resize', onResize); VizView.cur = null;
      w.style.pointerEvents = 'none';
      const a = Motion.anim(w, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }], { duration: 110, easing: 'ease-in', fill: 'forwards' });
      if (a) a.onfinish = a.oncancel = () => w.remove(); else w.remove();
    };
    const key = e => { if (e.key === 'Escape') close(); else if (e.key === '+' || e.key === '=') set(s * 1.25); else if (e.key === '-') set(s / 1.25); };
    addEventListener('keydown', key); addEventListener('resize', onResize); VizView.cur = close;
    $('.vzv-bar', w).onclick = e => { const z = e.target.closest('[data-z]')?.dataset.z; if (z === 'close') close(); else if (z === 'in') set(s * 1.4); else if (z === 'out') set(s / 1.4); else if (z === 'fit') set(fit()); };
    // 触摸与鼠标：单指拖动，双指缩放（以两指中点为中心），双击切换
    const pts = new Map(); let pinch = null, drag = null, lastTap = 0;
    sc.addEventListener('pointerdown', e => {
      try { sc.setPointerCapture(e.pointerId); } catch {} pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s }; drag = null; }
      else if (pts.size === 1) {
        drag = { x: e.clientX, y: e.clientY, sl: sc.scrollLeft, st: sc.scrollTop, moved: false };
        const now = Date.now(); if (now - lastTap < 300) { const rc = sc.getBoundingClientRect(); set(s > fit() * 1.5 ? fit() : s * 2.5, e.clientX - rc.left, e.clientY - rc.top); lastTap = 0; } else lastTap = now;
      }
    });
    sc.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], rc = sc.getBoundingClientRect(); set(pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, (a[0] + b[0]) / 2 - rc.left, (a[1] + b[1]) / 2 - rc.top); }
      else if (drag) { sc.scrollLeft = drag.sl - (e.clientX - drag.x); sc.scrollTop = drag.st - (e.clientY - drag.y); }
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drag = null; else if (pts.size === 1) { const [p] = pts.values(); drag = { x: p[0], y: p[1], sl: sc.scrollLeft, st: sc.scrollTop }; } };
    sc.addEventListener('pointerup', up); sc.addEventListener('pointercancel', up);
    sc.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const rc = sc.getBoundingClientRect(); set(s * Math.exp(-e.deltaY / 200), e.clientX - rc.left, e.clientY - rc.top); }, { passive: false });
  },
  cur: null
};
/* 图示交互：图内挖空（点击翻开）、分步演示（上/下一步）、点开放大查看 */
function setVizStep(fig, idx) {
  const frs = $$('.vz-fr', fig), n = frs.length; if (!n) return;
  const prevIdx = +(fig.dataset.vsi || 0), i = Math.max(0, Math.min(n - 1, idx));
  fig.dataset.vsi = String(i);
  frs.forEach((f, k) => f.hidden = k !== i);
  if (i !== prevIdx) Motion.swap(frs[i], Math.sign(i - prevIdx) || 1);
  $$('.vz-dot', fig).forEach((d, k) => d.classList.toggle('on', k === i));
  const sn = $('.vz-sn', fig), st = $('.vz-st', fig), t = frs[i].dataset.ft || '';
  if (sn) sn.textContent = `${i + 1}/${n}`;
  if (st) { st.textContent = t; st.hidden = !t; }
  const prev = $('[data-vs="-1"]', fig), next = $('[data-vs="1"]', fig);
  if (prev) prev.disabled = i <= 0;
  if (next) next.disabled = i >= n - 1;
}
document.addEventListener('click', e => {
  const cz = e.target.closest('.vz-cz');
  if (cz) {
    if (cz.dataset.czCard) {
      const post = cz.closest('[data-pk]'), p = post && Feed.posts.get(post.dataset.pk);
      if (p) { p.rev.add(+cz.dataset.vcz); Motion.haptic(); rerender(p); return; }
    }
    cz.classList.toggle('on'); Motion.haptic(); return;
  }
  const all = e.target.closest('[data-vcz-all]');
  if (all) {
    const fig = all.closest('figure.viz'), list = $$('.vz-cz', fig);
    const show = list.some(x => !x.classList.contains('on'));
    list.forEach(x => x.classList.toggle('on', show));
    all.classList.toggle('on', show); Motion.haptic(); return;
  }
  const sb = e.target.closest('[data-vs],[data-vdot]');
  if (sb) {
    const fig = sb.closest('figure.viz');
    const cur = +(fig?.dataset.vsi || 0);
    const to = sb.dataset.vdot != null ? +sb.dataset.vdot : cur + (+sb.dataset.vs);
    setVizStep(fig, to); Motion.haptic(); return;
  }
  const f = e.target.closest('figure.viz');
  if (f && !e.target.closest('a,button,input,output,canvas,.vzv,.vz-cz,.vz-bar,.vz-ctl,.vz-mode,.vz-vals') && !f.classList.contains('is3d')) VizView.open(f);
  const cimg = e.target.closest('.cfig img, .cimg-inl');
  if (cimg && !e.target.closest('.vzv,button,a') && (cimg.currentSrc || cimg.src)) VizView.openImg(cimg);
});

/* ============ 可交互的函数图像：拖滑块实时重画、读数和提示跟着变；旋转体 3D 可以拖动旋转 ============ */
/* 图的 HTML 只带源码（data-ip），状态在第一次操作时才建立，所以缓存的 HTML、聊天记录里的图都能直接用 */
const VizIP = {
  st: new WeakMap(),
  get(fig) {
    let o = VizIP.st.get(fig);
    if (!o) {
      const P = Viz.parsePlot(fig.dataset.ip), s = Viz.plotVals(P);
      $$('[data-vsl]', fig).forEach(r => { const sl = P.sliders[+r.dataset.vsl]; if (sl) s[sl.name] = +r.value; });
      o = { P, s, mode: '2d', view: { yaw: -.62, pitch: .36 }, raf: 0, play: null }; VizIP.st.set(fig, o);
    }
    return o;
  },
  /* 合并到下一帧再画，拖得再快每帧也只画一次 */
  draw(fig) { const o = VizIP.get(fig); if (!o.raf) o.raf = requestAnimationFrame(() => { o.raf = 0; VizIP.paint(fig, o); }); },
  paint(fig, o) {
    if (!fig.isConnected) return;
    const stage = $('.vz-stage', fig);
    if (o.mode === '3d') { let cv = $('canvas', stage); if (!cv) { stage.innerHTML = '<canvas class="vz-3d" aria-label="旋转体，左右拖动可以旋转"></canvas>'; cv = $('canvas', stage); VizIP.bind3D(fig, cv); } Viz.draw3D(cv, o.P, o.s, o.view); }
    else stage.innerHTML = Viz.drawPlot(o.P, o.s);
    Viz.plotReadouts(o.P, o.s).forEach((v, i) => { const b = $(`[data-vv="${i}"]`, fig); if (b) b.textContent = v; });
    o.P.sliders.forEach((sl, i) => { const out = $(`[data-vo="${i}"]`, fig); if (out) out.textContent = Viz.fmtV(o.s[sl.name]); });
    const h = $('[data-vh]', fig); if (h) h.textContent = Viz.plotHint(o.P, o.s);
  },
  /* 3D：手指放在图上时由图接管（页面不滚动）。单指任意方向拖动旋转（左右转动、上下俯仰），双指捏合缩放；电脑上鼠标拖动、滚轮缩放 */
  bind3D(fig, cv) {
    const pts = new Map(); let pinch = null;
    const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    cv.addEventListener('pointerdown', e => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { cv.setPointerCapture(e.pointerId); } catch {}
      if (pts.size === 2) pinch = { d: dist(), z: VizIP.get(fig).view.zoom || 1 };
    });
    cv.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return; const o = VizIP.get(fig), dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (pinch && pts.size >= 2) o.view.zoom = Math.max(.6, Math.min(2.6, pinch.z * dist() / pinch.d));
      else if (pts.size === 1) { o.view.yaw += dx * .011; o.view.pitch = Math.max(-1.3, Math.min(1.3, o.view.pitch + dy * .011)); }
      else return;
      VizIP.draw(fig);
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { e.preventDefault(); const o = VizIP.get(fig); o.view.zoom = Math.max(.6, Math.min(2.6, (o.view.zoom || 1) * Math.exp(-e.deltaY / 400))); VizIP.draw(fig); }, { passive: false });
  },
  stopPlay(o, fig) {
    if (!o.play) return;
    const { raf, idx } = o.play;
    cancelAnimationFrame(raf); o.play = null;
    const b = fig && ($(`[data-vplay="${idx}"]`, fig) || $('[data-vplay]', fig));
    if (b) b.innerHTML = ico('play', '', 'fill');
  },
  /* 自动演示：滑块从当前位置匀速扫到最右（已在最右时从最左开始），整程约 4 秒 */
  togglePlay(fig, i) {
    const o = VizIP.get(fig), sl = o.P.sliders[i], btn = $(`[data-vplay="${i}"]`, fig), r = $(`[data-vsl="${i}"]`, fig); if (!sl || !r) return;
    if (o.play) {
      const same = o.play.idx === i;
      VizIP.stopPlay(o, fig);
      if (same) return;
    }
    let v0 = o.s[sl.name]; if (v0 >= sl.b - (sl.b - sl.a) * .01) v0 = sl.a;
    const t0 = performance.now(), dur = 4000 * (sl.b - v0) / (sl.b - sl.a);
    btn.innerHTML = ico('stop', '', 'fill');
    const step = t => {
      if (!fig.isConnected) return VizIP.stopPlay(o);
      const k = Motion.ok() ? Math.min(1, (t - t0) / Math.max(1, dur)) : 1, v = v0 + (sl.b - v0) * k;
      o.s[sl.name] = v; r.value = v; VizIP.paint(fig, o);
      if (k < 1) o.play.raf = requestAnimationFrame(step); else VizIP.stopPlay(o, fig);
    };
    o.play = { idx: i, raf: requestAnimationFrame(step) };
  },
};
document.addEventListener('input', e => {
  const r = e.target.closest?.('[data-vsl]'), fig = r?.closest('figure.vz-ip'); if (!fig) return;
  const o = VizIP.get(fig), sl = o.P.sliders[+r.dataset.vsl]; if (!sl) return;
  VizIP.stopPlay(o, fig); o.s[sl.name] = +r.value; VizIP.draw(fig);
});
document.addEventListener('click', e => {
  const fig = e.target.closest?.('figure.vz-ip'); if (!fig) return;
  const m = e.target.closest('[data-vm]'), pl = e.target.closest('[data-vplay]');
  if (m) { const o = VizIP.get(fig); if (o.mode === m.dataset.vm) return; o.mode = m.dataset.vm; $$('[data-vm]', fig).forEach(b => b.setAttribute('aria-pressed', b === m)); fig.classList.toggle('is3d', o.mode === '3d'); VizIP.paint(fig, o); Motion.anim($('.vz-stage', fig), [{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: Motion.OUT }); Motion.haptic(); }
  else if (pl) { VizIP.togglePlay(fig, +pl.dataset.vplay); Motion.haptic(); }
});
addEventListener('resize', () => $$('figure.vz-ip.is3d').forEach(f => VizIP.draw(f)));
