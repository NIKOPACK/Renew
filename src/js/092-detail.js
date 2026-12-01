/* ============ 详解页：从右侧滑入的独立页面，整屏宽度阅读 ============ */
/* 打开：点卡片上的「详解」，或在卡片上向左滑（页面跟手滑入）。
   关闭：向右滑（页面跟手滑出）、左上角返回、Esc、安卓返回键。 */
const Detail = {
  cur: null,
  html(p, k) {
    const it = p.it, sec = SECS.get(it.sec), c = COURSES.get(it.course);
    const spk = typeof Speech !== 'undefined' && Speech.ok ? `<button class="ibtn" data-d="speak" aria-label="朗读">${ico('speaker')}</button>` : '';
    return `<div class="dtl" role="dialog" aria-label="${k === 'd' ? '详解' : '详细解答'}">
      <div class="dtl-bar"><button class="fbtn" data-d="back" aria-label="返回">${ico('back')}</button><span class="grow"></span><div class="fpill">${spk}<button class="ibtn" data-d="ask" aria-label="问 AI">${ico('spark')}</button></div></div>
      <div class="dtl-sc" tabindex="-1"><div class="dtl-in">
        <div class="dtl-k"><i class="cdot" style="--c:${c.color}"></i><span>${esc(sec.title)}</span></div>
        <h2 class="pt">${esc(it.title || plain(it.q).slice(0, 40) || TYPE_LABEL[it.t])}</h2>
        <div class="md dtl-md">${md(it[k])}</div>
      </div></div>
    </div>`;
  },
  /* 先建好页面（放在屏幕右侧外），手势与点按共用。
     动效仿 iOS 的页面推入：详解页跟手滑入，下面的页面同步向左错开 28% 并稍微压暗；
     松手后用临界阻尼弹簧接着手指的速度滑到位（快甩更快到位，不回弹）。 */
  mount(p, k) {
    Detail.cur?.(true);
    const w = h(Detail.html(p, k)), sc = h('<div class="dtl-scrim" aria-hidden="true"></div>');
    document.body.append(sc, w); document.body.classList.add('dtl-on');
    // 下层：页面的每个直接子元素（悬浮按钮是 fixed，只能逐个移动，不能移动它们的容器）和标签栏
    const L = [...$('#view').children, $('.tabbar'), $('#jobpill')].filter(Boolean);
    L.forEach(e => e.style.willChange = 'transform');
    const c = { x: innerWidth, raf: 0, w };
    c.set = x => {
      c.x = x; const W = innerWidth, pr = Math.max(0, Math.min(1, 1 - x / W)), o = `translate3d(${(-W * .28 * pr).toFixed(1)}px,0,0)`;
      w.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`; sc.style.opacity = pr.toFixed(3); L.forEach(e => e.style.transform = o);
    };
    c.stop = () => cancelAnimationFrame(c.raf);
    c.to = (to, v0 = 0, done) => { c.stop(); if (!Motion.ok()) { c.set(to); return done?.(); } c.raf = Detail.spring(c.x, to, v0, c.set, done, id => c.raf = id); };
    c.set(innerWidth);
    let done = false;
    // 点按返回 / Esc 关闭时带一点初速度，起步就快、末尾缓停（手势关闭传入手指速度）
    // 从卡片打开的，点返回 / Esc / 安卓返回键时缩回那张卡片；手势关闭（传入速度）仍向右滑出
    const close = (instant, v0) => {
      if (done) return; done = true; Detail.cur = null; removeEventListener('keydown', key);
      if (typeof Speech !== 'undefined' && Speech.cur?.startsWith('detail:')) Speech.stop(true);
      const fin = () => { c.stop(); c.endMorph?.(); if (c.cd) Detail.cardReset(c); w.remove(); sc.remove(); L.forEach(e => { e.style.transform = ''; e.style.willChange = ''; }); if (!$('.dtl')) document.body.classList.remove('dtl-on'); };
      if (instant) return fin();
      if (c.endMorph) { c.endMorph(); c.set(0); } // 还在展开就要关：先落到打开状态再收回
      if (v0 === undefined && Detail.shrink(c, w, sc, L, fin)) return;
      c.to(innerWidth, v0 ?? innerWidth * .006, fin);
    };
    const key = e => { if (e.key === 'Escape' && !VizView.cur && !$('.sheet-wrap')) { e.preventDefault(); close(); } };
    addEventListener('keydown', key);
    $('.dtl-bar', w).onclick = e => { const d = e.target.closest('[data-d]')?.dataset.d; if (d === 'back') close(); else if (d === 'ask') askAI(p.it, p); else if (d === 'speak') Speech?.toggleDetail?.(p.it, k); };
    Detail.swipeBack(w, c, close);
    Detail.cur = close; Detail.el = w; Detail.c = c;
    return c;
  },
  /* 临界阻尼弹簧：x(t) = to + (A + B·t)·e^(−ωt)，带初速度，约 0.35 秒到位，不越过终点 */
  spring(from, to, v0, frame, done, setId) {
    const om = .024, A = from - to, B = v0 + om * A, t0 = performance.now();
    const step = now => {
      const t = now - t0, e = Math.exp(-om * t), x = (A + B * t) * e, v = (B - om * (A + B * t)) * e;
      if ((Math.abs(x) < 1 && Math.abs(v) < .05) || t > 1400) { frame(to); done?.(); return; }
      frame(to + x); setId(requestAnimationFrame(step));
    };
    return requestAnimationFrame(step);
  },
  /* 记录最近 100ms 的触点，估算松手时的速度（px/ms） */
  tracker() {
    const pts = [];
    return { add(x) { const t = performance.now(); pts.push([t, x]); while (pts.length > 2 && t - pts[0][0] > 100) pts.shift(); },
      // 手指停住超过 60ms 再松手，按静止处理（停住时不会再有 touchmove，旧速度不能算数）
      v() { const now = performance.now(); if (pts.length < 2 || now - pts[pts.length - 1][0] > 60) return 0; const [t1, x1] = pts[0], [t2, x2] = pts[pts.length - 1]; return t2 - t1 > 0 ? (x2 - x1) / (t2 - t1) : 0; } };
  },
  /* 松手后去哪：按「当前位置 + 速度 × 0.2 秒」的落点判断，过半就打开 */
  release(c, v, close) {
    const proj = c.x + v * 200;
    if (proj < innerWidth / 2) { Motion.haptic(); c.to(0, v); $('.dtl-sc', Detail.el)?.focus?.({ preventScroll: true }); }
    else close(false, v);
  },
  /* 点「详解」：从卡片展开成整页（卡片外框长成全屏、圆角变直角，卡片内容淡出、详解内容淡入）；卡片不在屏幕上时改为从右侧推入 */
  open(p, k, card) {
    const c = Detail.mount(p, k); Motion.haptic();
    c.card = card && card.isConnected ? card : null; c.pk = card?.dataset.pk;
    if (!Detail.grow(c)) c.to(0, -innerWidth * .006);
    $('.dtl-sc', Detail.el).focus?.({ preventScroll: true });
  },
  /* 卡片在屏幕上的可见部分（用于展开的起点和收回的终点） */
  cardBox(c) {
    let el = c.card?.isConnected ? c.card : c.pk ? $(`#feed [data-pk="${CSS.escape(c.pk)}"]`) : null; if (!el) return null;
    const r = el.getBoundingClientRect(), H = innerHeight; if (!r.width || r.bottom < 40 || r.top > H - 40) return null;
    c.card = el; return { el, r, top: Math.max(0, r.top), bot: Math.min(H, r.bottom), R: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20 };
  },
  /* 卡片外框 → 全屏的共享过渡；from=true 为展开，false 为收回 */
  morph(c, w, sc, b, open, done) {
    // 外框与位移用两头缓的曲线；透明度按时间线性交叉淡化，保证卡片内容和详解内容都看得见
    const W = innerWidth, H = innerHeight, E = 'cubic-bezier(.3,0,.15,1)', D = open ? 440 : 380;
    const box = `inset(${b.top}px ${W - b.r.right}px ${H - b.bot}px ${b.r.left}px round ${b.R}px)`, full = 'inset(0px 0px 0px 0px round 0px)';
    const cardBg = getComputedStyle(b.el).backgroundColor, pageBg = getComputedStyle(document.body).backgroundColor;
    // 卡片的快照放进详解页里，跟着外框一起长大并淡出（收回时反过来淡入）
    const g = b.el.cloneNode(true); g.removeAttribute('data-pk'); g.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
    g.className += ' dtl-ghost'; g.setAttribute('aria-hidden', 'true');
    g.style.cssText = `position:absolute;left:${b.r.left}px;top:${b.r.top}px;width:${b.r.width}px;height:${b.r.height}px;margin:0;transform-origin:0 0;pointer-events:none;box-shadow:none;border-radius:0`;
    w.append(g); b.el.style.visibility = 'hidden'; w.style.transform = 'none';
    // 快照以左上角为原点放大到全屏宽，卡片可见部分的顶边对齐屏幕顶边
    const s = W / b.r.width, gIn = 'none', gOut = `translate(${-b.r.left}px,${-b.r.top - (b.top - b.r.top) * s}px) scale(${s})`;
    const inner = [$('.dtl-sc', w), $('.dtl-bar', w)], dy = Math.min(80, Math.max(24, b.top * .25));
    const kf = (a, z) => open ? [a, z] : [z, a], o = { duration: D, easing: E, fill: 'both' }, lin = { duration: D, easing: 'linear', fill: 'both' };
    const anims = [
      w.animate(kf({ clipPath: box, backgroundColor: cardBg }, { clipPath: full, backgroundColor: pageBg }), o),
      g.animate(kf({ transform: gIn }, { transform: gOut }), o),
      // 交叉淡化只重叠一小段，避免两层文字叠在一起
      g.animate(open ? [{ opacity: 1 }, { opacity: 0, offset: .3 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 0, offset: .55 }, { opacity: 1, offset: .85 }, { opacity: 1 }], lin),
      sc.animate(kf({ opacity: 0 }, { opacity: 1 }), o),
      ...inner.flatMap(e => [
        e.animate(kf({ transform: `translateY(${dy}px)` }, { transform: 'none' }), o),
        e.animate(open ? [{ opacity: 0 }, { opacity: 0, offset: .26 }, { opacity: 1, offset: .75 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: .32 }, { opacity: 0 }], lin)
      ])
    ];
    // 结束（或中途被打断）时清理：去掉快照、恢复卡片、撤掉动画
    c.endMorph = () => { c.endMorph = null; g.remove(); b.el.style.visibility = ''; anims.forEach(a => a.cancel()); w.style.transform = ''; };
    anims[0].onfinish = () => { if (!c.endMorph) return; c.endMorph(); done?.(); };
    return true;
  },
  /* ---- 左滑卡片：拖动时详解以「卡片」的样子从右侧跟进，松手后再展开成整页 ---- */
  cardStart(c, b, post) {
    const w = c.w, bar = $('.dtl-bar', w), sc = $('.dtl-sc', w);
    c.stop(); c.card = post; c.pk = post.dataset.pk; c.cb = b;
    w.style.transform = 'none'; bar.style.opacity = '0';
    const bg = getComputedStyle(post).backgroundColor; w.style.backgroundColor = bg;
    // 详解正文顶部对齐到卡片顶部附近，看起来就是一张新卡片
    c.cd = { post, bar, sc, bg, gap: 14, dy: b.top - $('.dtl-in', w).getBoundingClientRect().top + 6, d: 0 };
    post.style.transition = 'none'; post.style.willChange = 'transform';
    Detail.cardAt(c, 0);
  },
  /* d：手指相对按下点的横向位移（≤0）。原卡片跟手向左，详解卡片紧随其后从右侧进入 */
  cardAt(c, d) {
    const { r, top, bot, R } = c.cb, cd = c.cd, W = innerWidth, H = innerHeight, span = r.width + cd.gap;
    if (d < -span) d = -span - (-span - d) * .18; // 拖过头有阻尼
    cd.d = d;
    const L = r.left + span + d, left = Math.max(0, L), right = Math.max(0, W - (L + r.width));
    c.w.style.clipPath = `inset(${top}px ${right}px ${H - bot}px ${left}px round ${R}px)`;
    cd.sc.style.transform = `translate3d(${(L - r.left).toFixed(1)}px,${cd.dy.toFixed(1)}px,0)`;
    cd.post.style.transform = `translate3d(${d.toFixed(1)}px,0,0)`;
    c.w.previousElementSibling.style.opacity = (Math.min(1, -d / span) * .55).toFixed(3);
  },
  /* 松手：按落点（位置 + 速度 × 0.2 秒）决定展开成整页，还是两张卡片弹回原位 */
  cardRelease(c, v) {
    const cd = c.cd, span = c.cb.r.width + cd.gap;
    if (cd.d + v * 200 < -span / 2) return Detail.cardOpen(c);
    c.raf = Detail.spring(cd.d, 0, v, x => Detail.cardAt(c, x), () => { Detail.cardReset(c); Detail.cur?.(true); }, id => c.raf = id);
  },
  cardReset(c) {
    const cd = c.cd; if (!cd) return; c.cd = null;
    Object.assign(cd.post.style, { transform: '', transition: '', willChange: '' });
    Object.assign(c.w.style, { clipPath: '', backgroundColor: '' }); cd.sc.style.transform = ''; cd.bar.style.opacity = '';
  },
  cardOpen(c) {
    const w = c.w, sc = w.previousElementSibling, cd = c.cd, D = 420, E = 'cubic-bezier(.3,0,.15,1)';
    const o = { duration: D, easing: E, fill: 'both' }, pageBg = getComputedStyle(document.body).backgroundColor;
    Motion.haptic();
    const anims = [
      w.animate([{ clipPath: w.style.clipPath, backgroundColor: cd.bg }, { clipPath: 'inset(0px 0px 0px 0px round 0px)', backgroundColor: pageBg }], o),
      cd.sc.animate([{ transform: cd.sc.style.transform }, { transform: 'none' }], o),
      cd.bar.animate([{ opacity: 0 }, { opacity: 0, offset: .35 }, { opacity: 1 }], { duration: D, easing: 'linear', fill: 'both' }),
      sc.animate([{ opacity: sc.style.opacity || 0 }, { opacity: 1 }], o),
      // 原卡片留在被拖到的位置淡出（展开后在整页下面归位），不和展开的外框抢视线
      cd.post.animate([{ opacity: 1 }, { opacity: 0, offset: .55 }, { opacity: 0 }], { duration: D, easing: 'linear', fill: 'both' })
    ];
    c.endMorph = () => { c.endMorph = null; anims.forEach(a => a.cancel()); Detail.cardReset(c); c.set(0); };
    anims[0].onfinish = () => { if (!c.endMorph) return; c.endMorph(); $('.dtl-sc', w).focus?.({ preventScroll: true }); };
  },
  grow(c) {
    if (!Motion.ok()) return false; const b = Detail.cardBox(c); if (!b) return false;
    const w = Detail.el, sc = w.previousElementSibling; c.stop();
    return Detail.morph(c, w, sc, b, true, () => { c.set(0); }); // 展开后进入与推入相同的「已打开」状态，右滑关闭照常跟手
  },
  shrink(c, w, sc, L, fin) {
    if (!Motion.ok() || !c.card || c.x > 1) return false;
    L.forEach(e => e.style.transform = ''); // 下层页面先复位，才能量到卡片的真实位置
    const b = Detail.cardBox(c); if (!b) { c.set(0); return false; }
    sc.style.opacity = ''; return Detail.morph(c, w, sc, b, false, fin);
  },
  /* 详解页内向右滑关闭：从任何位置起手都行，横向可滚动的表格、公式、代码除外；动画中途也能接住 */
  swipeBack(w, c, close) {
    let sx = 0, sy = 0, st = null, bx = 0, tr = null;
    w.addEventListener('touchstart', e => {
      st = null; if (e.touches.length !== 1 || hScrollable(e.target, w) || VizView.cur) return;
      const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = 'maybe';
    }, { passive: true });
    w.addEventListener('touchmove', e => {
      if (!st) return; const t = e.touches[0], ddx = t.clientX - sx, ddy = t.clientY - sy;
      if (st === 'maybe') { if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) { st = null; return; } if (ddx < 10 || Math.abs(ddx) < Math.abs(ddy) * 1.3) return; st = 'drag'; c.stop(); if (c.endMorph) { c.endMorph(); c.set(0); } bx = c.x; tr = Detail.tracker(); }
      const x = Math.max(0, bx + t.clientX - sx); c.set(x); tr.add(x); if (e.cancelable) e.preventDefault();
    }, { passive: false });
    const end = () => { if (st !== 'drag') { st = null; return; } st = null; Detail.release(c, tr.v(), close); };
    w.addEventListener('touchend', end); w.addEventListener('touchcancel', end);
  },
};
/* 起手点是否落在可横向滚动的元素里（表格、长公式、代码块），这些地方让给原生横向滚动 */
function hScrollable(t, stop) {
  for (let e = t; e && e !== stop && e !== document.body; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
}
/* 卡片上的详解入口：只在有内容时出现（知识点直接可看；题目在作答后才出现） */
function detailRow(p, k) {
  const v = p.it[k]; if (!v) return '';
  return `<button class="drow" data-act="detail" data-k="${k}">${ico('bulb', '', 'fill')}<span class="pl">${k === 'd' ? '详解' : '详细解答'}</span><span class="pv">${esc(plain(v).slice(0, 40))}</span>${ico('chev', 'chev')}</button>`;
}
/* 信息流里向左滑卡片 → 原卡片跟手左移、详解以卡片形态从右侧跟进，松手展开成整页（卡片不在屏幕上时整页推入） */
(() => {
  let sx = 0, sy = 0, st = null, p = null, k = null, c = null, tr = null, post = null;
  addEventListener('touchstart', e => {
    st = null; if (e.touches.length !== 1 || Detail.cur || VizView.cur || $('.sheet-wrap') || !Motion.ok()) return;
    post = e.target.closest?.('#feed [data-pk]'); if (!post || hScrollable(e.target, post)) return;
    const row = $('[data-act="detail"]', post); if (!row) return;
    p = Feed.posts.get(post.dataset.pk); k = row.dataset.k; if (!p) return;
    const t = e.touches[0]; if (t.clientX < 28) return; // 左边缘留给返回手势
    sx = t.clientX; sy = t.clientY; st = 'maybe';
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (!st) return; const t = e.touches[0], ddx = t.clientX - sx, ddy = t.clientY - sy;
    if (st === 'maybe') {
      if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) { st = null; return; }
      if (ddx > -10 || Math.abs(ddx) < Math.abs(ddy) * 1.3) return;
      st = 'drag'; c = Detail.mount(p, k); tr = Detail.tracker(); // 从手指按下的位置算起，始终贴着手指
      const b = Detail.cardBox({ card: post }); if (b) Detail.cardStart(c, b, post); // 卡片在屏幕上：卡片式跟进；否则整页推入
    }
    const d = Math.min(0, t.clientX - sx);
    if (c.cd) Detail.cardAt(c, d); else c.set(Math.max(0, innerWidth + d));
    tr.add(c.cd ? d : c.x);
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = () => { if (st !== 'drag') { st = null; return; } st = null; if (c.cd) Detail.cardRelease(c, tr.v()); else Detail.release(c, tr.v(), Detail.cur); c = null; };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
})();
