/* ============ 动效与手势 ============ */
const Motion = {
  E: 'cubic-bezier(.32,.72,0,1)', OUT: 'cubic-bezier(.2,.8,.2,1)', SNAP: 'cubic-bezier(.22,1,.36,1)', SPRING: 'cubic-bezier(.34,1.38,.64,1)',
  ghost: null, seq: 0, dragX: 0,
  ok() { return P().motion !== false && !matchMedia('(prefers-reduced-motion: reduce)').matches; },
  /** 页面内滚动：关了动效就直接跳过去 @returns {ScrollBehavior} */
  scroll() { return this.ok() ? 'smooth' : 'auto'; },
  anim(el, kf, o = {}) { if (!el || !this.ok() || !el.animate) return null; try { return el.animate(kf, { duration: 260, easing: this.E, ...o }); } catch { return null; } },
  haptic(k) { if (P().haptic === false) return; try { Platform.haptic(k); } catch {} },
  pop(el, s = 1.05) { return this.anim(el, [{ transform: 'scale(1)' }, { transform: `scale(${s})`, offset: .38 }, { transform: 'scale(1)' }], { duration: 260, easing: this.SNAP }); },
  /* 数字翻牌微滚：数量变化时像翻牌表一样自下而上落位 */
  tick(el, dir = 1) { return this.anim(el, [{ opacity: .25, transform: `translateY(${dir * 7}px) scale(.94)` }, { opacity: 1, transform: 'none' }], { duration: 260, easing: this.SPRING }); },
  /* 记忆显影：从柔和失焦到清晰定格（主动回忆展开、填空揭晓） */
  clarify(els, o = {}) { [...els].filter(Boolean).forEach((el, i) => this.anim(el, [{ opacity: 0, filter: 'blur(3px)', transform: `translateY(${o.y ?? 4}px)` }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: o.d ?? 180, delay: (o.delay ?? 0) + Math.min(i * (o.step ?? 20), o.max ?? 180), easing: this.OUT, fill: 'backwards' })); },
  /* 印章微光：在按钮内部泛开一圈语义色柔和光晕（容器需 overflow:hidden） */
  seal(el) {
    if (!el || !this.ok() || !el.animate) return;
    const r = document.createElement('i'); r.className = 'seal-fx'; r.setAttribute('aria-hidden', 'true'); el.append(r);
    const a = this.anim(r, [{ transform: 'scale(.25)', opacity: .38 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: 420, easing: this.OUT, fill: 'forwards' });
    if (a) a.onfinish = a.oncancel = () => r.remove(); else r.remove();
  },
  shake(el) { return this.anim(el, [0, -6, 6, -4, 3, -1.5, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 320, easing: 'ease-out' }); },
  rise(els, o = {}) {
    const y = o.y ?? 6, sc = o.scale ?? 1, max = o.max ?? 180, step = o.step ?? 18;
    const from = sc !== 1 ? `translateY(${y}px) scale(${sc})` : `translateY(${y}px)`;
    [...els].filter(Boolean).forEach((el, i) => this.anim(el, [{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }], { duration: o.d ?? 190, delay: (o.delay ?? 0) + Math.min(i * step, max), easing: this.SNAP, fill: 'backwards' }));
  },
  swap(els, dir = 1) { const list = els && typeof els[Symbol.iterator] === 'function' ? [...els] : [els]; list.filter(Boolean).forEach(el => this.anim(el, [{ opacity: 0, transform: `translateX(${dir * 10}px)` }, { opacity: 1, transform: 'none' }], { duration: 170, easing: this.SNAP })); },
  /* 展开 / 收起 高度动画 */
  expand(el, d = 180) { if (!el || !this.ok()) return; const h = el.offsetHeight, ov = el.style.overflow; el.style.overflow = 'hidden'; const a = this.anim(el, [{ height: '0px', opacity: 0 }, { height: h + 'px', opacity: 1 }], { duration: d }); if (a) a.onfinish = a.oncancel = () => el.style.overflow = ov; else el.style.overflow = ov; },
  collapse(el, done, d = 160) {
    if (!el || !this.ok()) return done();
    const h = el.offsetHeight; el.style.overflow = 'hidden';
    let ran = false; const fin = () => { if (!ran) { ran = true; done(); } };
    const a = this.anim(el, [{ height: h + 'px', opacity: 1 }, { height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px', marginTop: '0px' }], { duration: d });
    if (a) a.onfinish = a.oncancel = fin; else fin();
  },
  /* 数字递增 */
  count(root) {
    if (!this.ok()) return;
    $$('[data-count]', root).forEach(el => {
      const tn = [...el.childNodes].find(n => n.nodeType === 3 && /\d/.test(n.nodeValue)); if (!tn) return;
      const to = parseInt(tn.nodeValue, 10); if (!(to >= 10)) return;
      const t0 = performance.now(), dur = Math.min(240, 140 + to), suf = tn.nodeValue.replace(/^\s*\d+/, '');
      const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); tn.nodeValue = Math.round(to * e) + suf; if (k < 1 && tn.isConnected) requestAnimationFrame(step); };
      tn.nodeValue = '0' + suf; requestAnimationFrame(step);
    });
  },
  /* 环形进度条顺滑扫入 */
  rings(root) {
    if (!root || !this.ok()) return;
    $$('svg.ring circle.rp', root).forEach((c, i) => {
      const v = parseFloat(c.dataset.v || '0'), C = parseFloat(c.dataset.c || '0');
      if (!(v > 0 && C > 0)) return;
      this.anim(c, [{ strokeDasharray: `0 ${C}` }, { strokeDasharray: `${v} ${C}` }], { duration: 480, delay: Math.min(i * 55, 165), easing: this.OUT, fill: 'backwards' });
    });
  },
  /* 达标火苗微粒绽放：仅用 transform + opacity，动画结束自动销毁节点 */
  burst(el, color = 'var(--warn)') {
    if (!el || !this.ok() || !document.createElement) return;
    const host = el;
    const ringEl = document.createElement('i');
    ringEl.className = 'fx-ring';
    ringEl.setAttribute('aria-hidden', 'true');
    ringEl.style.setProperty('--fxc', color);
    host.append(ringEl);
    const ra = this.anim(ringEl, [{ transform: 'translate(-50%,-50%) scale(.45)', opacity: .7 }, { transform: 'translate(-50%,-50%) scale(1.85)', opacity: 0 }], { duration: 520, easing: this.OUT, fill: 'forwards' });
    if (ra) ra.onfinish = ra.oncancel = () => ringEl.remove(); else ringEl.remove();
    for (let i = 0; i < 6; i++) {
      const d = document.createElement('i');
      d.className = 'fx-dot';
      d.setAttribute('aria-hidden', 'true');
      d.style.setProperty('--fxc', color);
      host.append(d);
      const ang = (i * 60 - 90) * Math.PI / 180, dist = 16 + (i % 2) * 5;
      const dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist;
      const da = this.anim(d, [
        { transform: 'translate(-50%,-50%) scale(.4)', opacity: .95 },
        { transform: `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px)) scale(1)`, opacity: .85, offset: .45 },
        { transform: `translate(calc(-50% + ${(dx * 1.25).toFixed(1)}px), calc(-50% + ${(dy * 1.25).toFixed(1)}px)) scale(.2)`, opacity: 0 }
      ], { duration: 540, easing: this.OUT, fill: 'forwards' });
      if (da) da.onfinish = da.oncancel = () => d.remove(); else d.remove();
    }
  },
  /* 卡片完成轻反馈：轻微回弹呼吸，无布局抖动 */
  cardPulse(el) {
    if (!el || !this.ok()) return null;
    return this.anim(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.012)', offset: .36 }, { transform: 'scale(1)' }], { duration: 240, easing: this.SNAP });
  },
  /* 记忆卡揭晓答案：双面同步透视 3D 翻面（正面 0°→-90° 与背面 +90°→0° 同时间轴无缝交接 + 光影过渡 + 自适应高度，兼容滚动抽屉与毛玻璃背景） */
  flipCard(el, frontPin, h0 = 0) {
    if (!el || !frontPin || !this.ok() || !el.animate) return false;
    el._flipCleanup?.();
    const backPin = [...(el.children || [])].find(c => c !== frontPin && c.classList?.contains('pin')) || $('.pin:not(.flip-front)', el);
    if (!backPin || !frontPin.animate || !backPin.animate) return false;
    const h1 = el.offsetHeight || 0;
    frontPin.classList.add('flip-front');
    frontPin.setAttribute('aria-hidden', 'true');
    frontPin.inert = true;
    $$('[id],[data-act],[data-kr],[tabindex]', frontPin).forEach(n => {
      n.removeAttribute('id'); n.removeAttribute('data-act'); n.removeAttribute('data-kr'); n.removeAttribute('tabindex');
    });
    if (h0 > 0) frontPin.style.minHeight = h0 + 'px';
    let shF = null, shB = null;
    if (typeof document !== 'undefined' && document.createElement) {
      shF = document.createElement('i'); shF.className = 'flip-shade front'; shF.setAttribute('aria-hidden', 'true'); frontPin.append(shF);
      shB = document.createElement('i'); shB.className = 'flip-shade back'; shB.setAttribute('aria-hidden', 'true'); backPin.append(shB);
    }
    el.classList.add('is-flipping');
    el.append(frontPin);
    const dur = 460, mid = .44, hasH = h0 > 0 && h1 > 0 && h0 !== h1;
    const fa = this.anim(frontPin, [
      { transform: 'perspective(1200px) rotateY(0deg) scale(1)', opacity: 1, easing: 'cubic-bezier(.38,.05,.84,.48)' },
      { transform: 'perspective(1200px) rotateY(-90deg) scale(.965)', opacity: 1, offset: mid, easing: 'steps(1,end)' },
      { transform: 'perspective(1200px) rotateY(-90deg) scale(.965)', opacity: 0, offset: mid + .001 },
      { transform: 'perspective(1200px) rotateY(-90deg) scale(.965)', opacity: 0 }
    ], { duration: dur, easing: 'linear' });
    const ba = this.anim(backPin, [
      { transform: 'perspective(1200px) rotateY(90deg) scale(.965)', opacity: 0, easing: 'steps(1,end)' },
      { transform: 'perspective(1200px) rotateY(90deg) scale(.965)', opacity: 1, offset: mid, easing: 'cubic-bezier(.22,1.06,.36,1)' },
      { transform: 'perspective(1200px) rotateY(0deg) scale(1)', opacity: 1 }
    ], { duration: dur, easing: 'linear' });
    if (!fa || !ba) {
      try { fa?.cancel(); ba?.cancel(); } catch {}
      frontPin.remove(); shF?.remove(); shB?.remove(); el.classList.remove('is-flipping');
      return false;
    }
    const ha = hasH ? this.anim(el, [
      { height: h0 + 'px', easing: 'cubic-bezier(.36,.06,.78,.44)' },
      { height: Math.round((h0 + h1) / 2) + 'px', offset: mid, easing: 'cubic-bezier(.22,1,.36,1)' },
      { height: h1 + 'px' }
    ], { duration: dur, easing: 'linear' }) : null;
    if (shF) this.anim(shF, [{ opacity: 0 }, { opacity: .92 }], { duration: Math.round(dur * mid), easing: 'ease-in', fill: 'forwards' });
    if (shB) this.anim(shB, [{ opacity: .88 }, { opacity: 0 }], { duration: Math.round(dur * (1 - mid)), delay: Math.round(dur * mid), easing: this.OUT, fill: 'both' });
    let done = false;
    const finish = cancelAll => {
      if (done) return;
      done = true;
      delete el._flipCleanup;
      if (cancelAll) { try { fa.cancel(); ba.cancel(); ha?.cancel(); } catch {} }
      frontPin.remove();
      shF?.remove();
      shB?.remove();
      el.classList.remove('is-flipping');
    };
    el._flipCleanup = () => finish(true);
    ba.onfinish = ba.oncancel = () => finish(false);
    return true;
  },
  /* 信息流卡片进入视口时浮现 */
  io: 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); Motion.io.unobserve(e.target); } }), { rootMargin: '0px 0px -4% 0px' }) : null,
  reveal(el) { if (!el || !this.io || !this.ok()) return el; el.classList.add('rv'); this.io.observe(el); return el; },
  /* 彩带 */
  confetti(n = 90) {
    if (!this.ok()) return;
    const cv = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    cv.className = 'confetti'; cv.width = W * dpr; cv.height = H * dpr; document.body.append(cv);
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const cs = getComputedStyle(document.documentElement), cols = ['--accent', '--good', '--warn', '--bad'].map(v => cs.getPropertyValue(v).trim() || '#3461f0').concat(['#a259ff', '#ffb800']);
    const ps = Array.from({ length: n }, (_, i) => { const L = i % 2 === 0, a = (L ? -60 : -120) * Math.PI / 180 + (Math.random() - .5) * .9, v = 9 + Math.random() * 8; return { x: L ? -10 : W + 10, y: H * .72, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * 6, w: 5 + Math.random() * 5, h: 8 + Math.random() * 6, c: cols[i % cols.length], s: (Math.random() - .5) * .35 }; });
    const t0 = performance.now();
    const fr = t => {
      const k = (t - t0) / 1800; ctx.clearRect(0, 0, W, H);
      for (const p of ps) { p.vy += .32; p.vx *= .985; p.vy *= .985; p.x += p.vx; p.y += p.vy; p.r += p.s; ctx.save(); ctx.globalAlpha = Math.max(0, 1 - Math.max(0, k - .6) / .4); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2))); ctx.restore(); }
      if (k < 1) requestAnimationFrame(fr); else cv.remove();
    };
    requestAnimationFrame(fr); this.haptic('ok');
  }
};

/* ---- 页面切换：旧页面放进快照层，新旧页面一起做动画 ---- */
function navCapture(type) {
  const v = $('#view');
  if (Motion.ghost) { Motion.ghost.remove(); Motion.ghost = null; }
  if (!type || !Motion.ok() || !v.firstChild || ['next', 'prev'].includes(type)) return null;
  const sy = scrollY, g = document.createElement('div'), inner = document.createElement('div');
  g.className = 'navghost'; g.setAttribute('aria-hidden', 'true'); inner.className = 'navghost-in';
  while (v.firstChild) inner.append(v.firstChild);
  inner.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
  /* 快照层只做动画：旧页面的节点仍带着事件处理，必须让它失去焦点且不可交互，否则键盘输入会落到已离开的页面上 */
  if (inner.contains(document.activeElement)) document.activeElement.blur();
  g.inert = true;
  g.append(inner); document.body.append(g); g.scrollTop = sy;
  Motion.ghost = g; return g;
}
function navPlay(type, g) {
  const v = $('#view'), seq = ++Motion.seq, E = Motion.E;
  if (['next', 'prev'].includes(type)) {
    const s = type === 'next' ? 1 : -1;
    Motion.anim($('#feed'), [{ transform: `translateX(${18 * s}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: Motion.OUT });
    return;
  }
  if (!g) return;
  // 先集中读取布局信息，再集中写入样式与 DOM，避免读写交替引起反复重排
  const rv = $$('.rv:not(.in)', v).filter(e => e.getBoundingClientRect().top < innerHeight);
  const fixed = [...v.children].filter(e => getComputedStyle(e).position === 'fixed');
  if (rv.length) {
    rv.forEach(e => { Motion.io?.unobserve(e); e.style.transition = 'none'; e.classList.add('in'); });
    requestAnimationFrame(() => rv.forEach(e => { e.style.transition = ''; }));
  }
  fixed.forEach(e => { e.dataset.navfix = 1; document.body.append(e); });
  const dx = Motion.dragX; Motion.dragX = 0;
  const fromX = dx ? `translateX(${dx}px)` : 'translateX(0)';
  let gk, vk, dur = 200, gTop = false, ease = E;
  switch (type) {
    case 'push': gk = [{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(-26%)', opacity: .7 }]; vk = [{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }]; break;
    case 'pop': gTop = true; gk = [{ transform: fromX }, { transform: 'translateX(100%)' }]; vk = [{ transform: 'translateX(-26%)', opacity: .7 }, { transform: 'translateX(0)', opacity: 1 }]; dur = dx ? 160 : 180; break;
    case 'up': gk = [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.97)', opacity: .88 }]; vk = [{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }]; dur = 200; break;
    case 'down': gTop = true; gk = [{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }]; vk = [{ transform: 'scale(.97)', opacity: .88 }, { transform: 'scale(1)', opacity: 1 }]; dur = 180; break;
    /* 切标签：旧页留在下面、保持不透明，只往一侧微移；新页盖在上面滑入并快速变实，减少等待感 */
    case 'tab': { const d = Nav.dir || 1; gk = [{ transform: 'translateX(0)' }, { transform: `translateX(${-12 * d}px)` }]; vk = [{ opacity: 0, transform: `translateX(${18 * d}px)` }, { opacity: 1, offset: .5 }, { opacity: 1, transform: 'translateX(0)' }]; dur = 170; ease = Motion.OUT; break; }
    /* 原地替换：旧页不动，新页在上面淡入（同样不会露出空底色） */
    default: gk = [{ opacity: 1 }, { opacity: 1 }]; vk = [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }]; dur = 150; ease = Motion.OUT;
  }
  g.style.zIndex = gTop ? 6 : 4; v.classList.add('nav-anim'); v.style.zIndex = 5;
  if (type !== 'tab' && type !== 'fade') g.classList.add('shadow');
  g.animate(gk, { duration: dur, easing: ease, fill: 'forwards' });
  const va = v.animate(vk, { duration: dur, easing: ease });
  // 新页面的悬浮按钮（fixed，不在 #view 的动画里）跟页面同一条轨迹一起进场；百分比换成像素，因为它们自身不一定是整屏宽高
  const px = k => k.map(f => ({ ...f, transform: f.transform?.replace(/translate([XY])\((-?[\d.]+)%\)/g, (_, a, n) => `translate${a}(${(n / 100 * (a === 'X' ? innerWidth : innerHeight)).toFixed(1)}px)`) }));
  const fk = type === 'fade' || type === 'tab' ? [{ opacity: 0 }, { opacity: 1 }] : px(vk);
  fixed.forEach(e => Motion.anim(e, fk, { duration: dur, easing: ease, fill: 'backwards' }));
  const done = () => {
    if (Motion.ghost === g) { g.remove(); Motion.ghost = null; } else g.remove();
    if (seq !== Motion.seq) { fixed.forEach(e => e.remove()); return; }
    v.classList.remove('nav-anim'); v.style.zIndex = '';
    fixed.forEach(e => { delete e.dataset.navfix; if (!e.isConnected) return; const same = e.id ? $('#view #' + CSS.escape(e.id)) : [...v.children].find(x => x.className === e.className); if (!same) { e.classList.add('nav-settled'); v.append(e); } else e.remove(); });
  };
  va.onfinish = va.oncancel = done;
}
function navType(fx, prevImm, newImm) {
  if (Motion.dragX) return 'pop';
  if (newImm && !prevImm && fx !== 'next' && fx !== 'prev') return 'up';
  if (prevImm && !newImm) return 'down';
  return fx || 'tab';
}

/* ---- 左边缘右滑返回 ---- */
(() => {
  let sx = 0, sy = 0, dx = 0, st = null, t0 = 0;
  const backBtn = () => $('#view [data-back]') || $('#view [data-close-s]') || $('#ch-back') || $('body > [data-navfix] [data-back], body > [data-navfix] [data-close-s]');
  addEventListener('touchstart', e => {
    st = null; if (e.touches.length !== 1 || !Motion.ok() || $('.sheet-wrap') || Detail.cur) return;
    const t = e.touches[0]; if (t.clientX > 28 || !backBtn()) return;
    sx = t.clientX; sy = t.clientY; dx = 0; st = 'maybe'; t0 = Date.now(); addEventListener('touchmove', move, { passive: false });
  }, { passive: true });
  const move = e => {
    if (!st) return; const t = e.touches[0], ddx = t.clientX - sx, ddy = t.clientY - sy;
    if (st === 'maybe') { if (Math.abs(ddy) > 10 && Math.abs(ddy) > ddx) { st = null; return; } if (ddx < 12) return; st = 'drag'; $('#view').classList.add('swiping'); }
    dx = Math.max(0, ddx); $('#view').style.transform = `translateX(${dx}px)`;
    if (e.cancelable) e.preventDefault();
  };
  const end = () => {
    removeEventListener('touchmove', move);
    if (st !== 'drag') { st = null; return; } st = null;
    const v = $('#view'), vel = dx / Math.max(1, Date.now() - t0);
    if (dx > innerWidth * .32 || (vel > .45 && dx > 40)) { v.style.transform = ''; v.classList.remove('swiping'); Motion.dragX = dx; Motion.haptic(); backBtn()?.click(); Motion.dragX = 0; }
    else { const a = v.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], { duration: 260, easing: Motion.E }); v.style.transform = ''; a.onfinish = a.oncancel = () => v.classList.remove('swiping'); }
  };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
})();

/* ---- 弹层：下拉关闭 ---- */
function sheetDrag(api) {
  const w = api.el, sh = $('.sheet', w), bg = $('.sheet-bg', w), body = $('.sheet-b', w);
  let y0 = 0, dy = 0, st = null, t0 = 0;
  sh.addEventListener('touchstart', e => {
    st = null; if (e.touches.length !== 1 || api.closing) return;
    const head = e.target.closest('.grab,.sheet-h'); if (!head && (body.scrollTop > 0 || e.target.closest('input,textarea,select,.tbl,pre,.thumbs,.vz-3d,.vz-ctl,.fd'))) return;
    y0 = e.touches[0].clientY; dy = 0; st = 'maybe'; t0 = Date.now();
  }, { passive: true });
  sh.addEventListener('touchmove', e => {
    if (!st) return; const d = e.touches[0].clientY - y0;
    if (st === 'maybe') { if (d < -4) { st = null; return; } if (d < 8) return; st = 'drag'; }
    dy = Math.max(0, d); sh.style.transform = `translateY(${dy}px)`; bg.style.opacity = Math.max(.2, 1 - dy / (sh.offsetHeight || 600));
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (st !== 'drag') { st = null; return; } st = null;
    const vel = dy / Math.max(1, Date.now() - t0);
    if (dy > Math.min(160, sh.offsetHeight * .3) || (vel > .5 && dy > 30)) { api._dragged = true; Motion.haptic(); api.close(); }
    else {
      Motion.anim(sh, [{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: 240, easing: Motion.SNAP });
      const ba = Motion.anim(bg, [{ opacity: bg.style.opacity || 1 }, { opacity: 1 }], { duration: 240 });
      sh.style.transform = '';
      if (ba) ba.onfinish = ba.oncancel = () => { if (!api.closing) bg.style.opacity = ''; }; else bg.style.opacity = '';
    }
  };
  sh.addEventListener('touchend', end); sh.addEventListener('touchcancel', end);
}

/* ---- 分段控件与会话步骤胶囊：选中块平滑滑动 ---- */
document.addEventListener('click', e => {
  const b = e.target.closest('.seg button, .ssteps button'); if (!b || !Motion.ok() || (e.isTrusted && Date.now() - Motion.segDragAt < 400)) return;
  const seg = b.parentElement, cls = seg.classList.contains('ssteps') ? '.ssteps' : '.seg', btns = [...seg.querySelectorAll(':scope > button')], from = btns.findIndex(x => x.getAttribute('aria-pressed') === 'true');
  if (from < 0 || btns[from] === b) return;
  const r0 = seg.getBoundingClientRect(), fr = Motion.segFrom || btns[from].getBoundingClientRect(), n = btns.length; Motion.segFrom = null;
  requestAnimationFrame(() => {
    const s2 = seg.isConnected ? seg : $$(cls).find(x => { const r = x.getBoundingClientRect(); return x.querySelectorAll(':scope > button').length === n && Math.abs(r.left - r0.left) < 4 && Math.abs(r.width - r0.width) < 4; });
    if (!s2) return; const nb = [...s2.querySelectorAll(':scope > button')].find(x => x.getAttribute('aria-pressed') === 'true'); if (!nb) return;
    const sr = s2.getBoundingClientRect(), nr = nb.getBoundingClientRect(); if (Math.abs(nr.left - (fr.left - r0.left + sr.left)) < 1) return;
    $$(':scope > .segthumb', s2).forEach(x => x.remove());
    const th = document.createElement('i'); th.className = 'segthumb';
    th.style.cssText = `left:${nr.left - sr.left}px;top:${nr.top - sr.top}px;width:${nr.width}px;height:${nr.height}px`;
    s2.append(th); nb.classList.add('sliding');
    const a = th.animate([{ transform: `translateX(${fr.left - r0.left - (nr.left - sr.left)}px)`, width: fr.width + 'px' }, { transform: 'translateX(0)', width: nr.width + 'px' }], { duration: 240, easing: Motion.E });
    a.onfinish = a.oncancel = () => { th.remove(); nb.classList.remove('sliding'); };
  });
}, true);

/* ---- 分段控件：按住左右拖动选择（选中块跟手，松手选中手指下的那一项）---- */
(() => {
  let st = null; Motion.segDragAt = 0;
  const under = (btns, x) => btns.reduce((best, b) => { const r = b.getBoundingClientRect(), d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0; return d < best.d ? { b, d } : best; }, { b: null, d: 1e9 }).b;
  document.addEventListener('pointerdown', e => {
    const b = e.target.closest('.seg button'); if (!b || e.button > 0) return;
    const seg = b.parentElement, btns = [...seg.querySelectorAll(':scope > button')], cur = btns.find(x => x.getAttribute('aria-pressed') === 'true');
    if (!cur || btns.length < 2) return;
    st = { seg, btns, cur, x0: e.clientX, y0: e.clientY, drag: false, hot: cur, th: null, id: e.pointerId };
  }, true);
  document.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.x0, dy = e.clientY - st.y0;
    if (!st.drag) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) { if (Math.abs(dy) > 10) st = null; return; }
      st.drag = true; st.seg.classList.add('dragging');
      const sr = st.seg.getBoundingClientRect(), cr = st.cur.getBoundingClientRect();
      st.sr = sr; st.w = cr.width; st.th = document.createElement('i'); st.th.className = 'segthumb';
      st.th.style.cssText = `left:0;top:${cr.top - sr.top}px;width:${cr.width}px;height:${cr.height}px;transform:translateX(${cr.left - sr.left}px)`;
      st.seg.append(st.th); st.cur.classList.add('sliding');
      try { st.seg.setPointerCapture?.(e.pointerId); } catch {}
    }
    const pad = 3, x = Math.max(pad, Math.min(st.sr.width - st.w - pad, e.clientX - st.sr.left - st.w / 2));
    st.th.style.transform = `translateX(${x}px)`;
    const hot = under(st.btns, e.clientX);
    if (hot && hot !== st.hot) { st.hot.classList.remove('hot'); hot.classList.add('hot'); st.hot = hot; Motion.haptic(); }
  }, true);
  const end = e => {
    if (!st || e.pointerId !== st.id) return; const s = st; st = null;
    if (!s.drag) return;
    Motion.segDragAt = Date.now();
    s.seg.classList.remove('dragging'); s.hot.classList.remove('hot');
    const tr = s.th.getBoundingClientRect();
    if (e.type === 'pointerup' && s.hot !== s.cur) {
      s.th.remove(); s.cur.classList.remove('sliding');
      Motion.segFrom = tr; s.hot.click();
    } else {
      const cr = s.cur.getBoundingClientRect(), a = s.th.animate([{ transform: s.th.style.transform }, { transform: `translateX(${cr.left - s.sr.left}px)` }], { duration: 260, easing: Motion.E, fill: 'forwards' });
      a.onfinish = a.oncancel = () => { s.th.remove(); s.cur.classList.remove('sliding'); };
    }
  };
  document.addEventListener('pointerup', end, true); document.addEventListener('pointercancel', end, true);
  // 拖动结束后浏览器补发的那次点击不再生效（已经按松手位置选过了）
  document.addEventListener('click', e => { if (e.isTrusted && Date.now() - Motion.segDragAt < 400 && e.target.closest('.seg')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
})();

/* ---- 开关：重绘后补上滑动 ---- */
function toggleSel(t) {
  if (t.id) return '#' + CSS.escape(t.id);
  for (const a of ['data-on', 'data-hk', 'data-hon', 'data-hcon']) {
    const v = t.getAttribute(a);
    if (v != null) return `.toggle[${a}="${CSS.escape(v)}"]`;
  }
  return '';
}
document.addEventListener('click', e => {
  const t = e.target.closest('.toggle'); if (!t || !Motion.ok()) return;
  const sel = toggleSel(t); if (!sel) return;
  const was = t.getAttribute('aria-checked') === 'true', scope = t.closest('.sheet-wrap') ? '.sheet-wrap ' : t.closest('#view') ? '#view ' : '';
  requestAnimationFrame(() => {
    const n = $(scope + sel) || $(sel); if (!n) return; const on = n.getAttribute('aria-checked') === 'true'; if (on === was) return;
    const bg0 = getComputedStyle(n).backgroundColor;
    try { n.animate([{ transform: `translateX(${was ? 20 : 0}px)` }, { transform: `translateX(${on ? 20 : 0}px)` }], { duration: 340, easing: Motion.SPRING, pseudoElement: '::after' }); } catch {}
    if (n !== t) { try { n.animate([{ backgroundColor: on ? getComputedStyle(document.documentElement).getPropertyValue('--fill') : getComputedStyle(document.documentElement).getPropertyValue('--good') }, { backgroundColor: bg0 }], { duration: 240 }); } catch {} }
    Motion.haptic();
  });
}, true);

/* ---- 折叠块（AI 工具记录、讲义解答、录题解答）---- */
document.addEventListener('click', e => {
  const sm = e.target.closest('details.tg > summary, .doc details > summary, .cap-x > summary'); if (!sm || !Motion.ok()) return;
  const d = sm.parentElement, body = $('.tgl, .md', d); if (!body) return; e.preventDefault();
  if (d.open) Motion.collapse(body, () => { d.open = false; body.style.overflow = ''; }, 160);
  else { d.open = true; Motion.expand(body, 180); }
});
