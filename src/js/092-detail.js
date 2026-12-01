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
    const c = { x: innerWidth, raf: 0 };
    c.set = x => {
      c.x = x; const W = innerWidth, pr = Math.max(0, Math.min(1, 1 - x / W)), o = `translate3d(${(-W * .28 * pr).toFixed(1)}px,0,0)`;
      w.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`; sc.style.opacity = pr.toFixed(3); L.forEach(e => e.style.transform = o);
    };
    c.stop = () => cancelAnimationFrame(c.raf);
    c.to = (to, v0 = 0, done) => { c.stop(); if (!Motion.ok()) { c.set(to); return done?.(); } c.raf = Detail.spring(c.x, to, v0, c.set, done, id => c.raf = id); };
    c.set(innerWidth);
    let done = false;
    // 点按返回 / Esc 关闭时带一点初速度，起步就快、末尾缓停（手势关闭传入手指速度）
    const close = (instant, v0 = innerWidth * .006) => {
      if (done) return; done = true; Detail.cur = null; removeEventListener('keydown', key);
      if (typeof Speech !== 'undefined' && Speech.cur?.startsWith('detail:')) Speech.stop(true);
      const fin = () => { c.stop(); w.remove(); sc.remove(); L.forEach(e => { e.style.transform = ''; e.style.willChange = ''; }); if (!$('.dtl')) document.body.classList.remove('dtl-on'); };
      if (instant) return fin();
      c.to(innerWidth, v0, fin);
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
  open(p, k) { const c = Detail.mount(p, k); Motion.haptic(); c.to(0, -innerWidth * .006); $('.dtl-sc', Detail.el).focus?.({ preventScroll: true }); },
  /* 详解页内向右滑关闭：从任何位置起手都行，横向可滚动的表格、公式、代码除外；动画中途也能接住 */
  swipeBack(w, c, close) {
    let sx = 0, sy = 0, st = null, bx = 0, tr = null;
    w.addEventListener('touchstart', e => {
      st = null; if (e.touches.length !== 1 || hScrollable(e.target, w) || VizView.cur) return;
      const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = 'maybe';
    }, { passive: true });
    w.addEventListener('touchmove', e => {
      if (!st) return; const t = e.touches[0], ddx = t.clientX - sx, ddy = t.clientY - sy;
      if (st === 'maybe') { if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) { st = null; return; } if (ddx < 10 || Math.abs(ddx) < Math.abs(ddy) * 1.3) return; st = 'drag'; c.stop(); bx = c.x; tr = Detail.tracker(); }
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
/* 信息流里向左滑卡片 → 详解页跟手从右侧滑入，下面的页面一起错开 */
(() => {
  let sx = 0, sy = 0, st = null, p = null, k = null, c = null, tr = null;
  addEventListener('touchstart', e => {
    st = null; if (e.touches.length !== 1 || Detail.cur || VizView.cur || $('.sheet-wrap') || !Motion.ok()) return;
    const post = e.target.closest?.('#feed [data-pk]'); if (!post || hScrollable(e.target, post)) return;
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
      st = 'drag'; c = Detail.mount(p, k); tr = Detail.tracker(); // 从手指按下的位置算起，页面始终贴着手指
    }
    const x = Math.max(0, innerWidth + t.clientX - sx); c.set(x); tr.add(x);
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = () => { if (st !== 'drag') { st = null; return; } st = null; Detail.release(c, tr.v(), Detail.cur); c = null; };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
})();
