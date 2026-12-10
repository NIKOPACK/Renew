/* ============ 详细学习与详细解答页：从右侧滑入的独立页面，整屏宽度阅读 ============ */
/* 打开：点卡片上的「详细学习 / 详细解答」，或在卡片上向左滑（页面跟手滑入）。
   关闭：向右滑（页面跟手滑出）、左上角返回、Esc、安卓返回键。 */
function kpStudyMeta(src) {
  const raw = String(src || '');
  const tags = [];
  if (/```(?:plot|graph|tree|cells|seq)\b/i.test(raw)) tags.push('互动图示');
  if (/!\[[^\]]*\]\(/i.test(raw)) tags.push('配图');
  if (/\[!analogy\]/i.test(raw)) tags.push('类比');
  if (/\[!example\]/i.test(raw)) tags.push('例题');
  if (/\[!warn\]/i.test(raw)) tags.push('易错');
  if (/\[!why\]/i.test(raw)) tags.push('原理');
  if (/\[!exam\]/i.test(raw)) tags.push('考法');
  if (/\[!tip\]/i.test(raw)) tags.push('口诀');
  const n = plain(raw).length;
  const readTime = n >= 200 ? `约 ${Math.max(1, Math.round(n / 320))} 分钟` : `${Math.max(1, n)} 字`;
  const preview = plain(raw).slice(0, 48);
  const previewHtml = previewHTML(raw, 48);
  return { tags: tags.slice(0, 3), readTime, preview, previewHtml };
}
const Detail = {
  cur: null,
  /* 正文（含公式和作图）渲染较慢：按原文缓存，卡片滑到屏幕中间时趁空闲提前渲染，左滑起手时就不会卡一下 */
  mdc: new Map(),
  md(src) {
    const m = Detail.mdc; let v = m.get(src);
    if (v === undefined) { v = md(src); if (window.katex || !src.includes('$')) { m.set(src, v); if (m.size > 40) m.delete(m.keys().next().value); } }
    return v;
  },
  warm(post) {
    const row = $('[data-act="detail"]', post), p = row && Feed.posts.get(post.dataset.pk), src = p?.it[row.dataset.k];
    if (!src || Detail.mdc.has(src)) return;
    (window.requestIdleCallback || (f => setTimeout(f, 200)))(() => Detail.md(src), { timeout: 1500 });
  },
  html(p, k) {
    const it = p.it, sec = SECS.get(it.sec), c = COURSES.get(it.course), isStudy = k === 'd';
    const kpRes = isStudy && it.t === 'kp' ? kpQuestions(it) : null;
    const kpQs = kpRes ? orderPracticeQs(kpRes.all) : [];
    const secQsFallback = isStudy && it.t === 'kp' && !kpQs.length ? orderPracticeQs(secQs(sec)) : [];
    const freshN = kpQs.filter(q => !getSt(q)).length;
    const pracList = kpQs.length ? kpQs : secQsFallback;
    const pqRow = q => {
      const s = getSt(q);
      const stCls = !s ? '' : s.lr === 1 ? 'n' : 'y';
      return `<button class="dtl-pq" data-d="prac-one" data-qid="${esc(q.id)}"><span class="dotst ${stCls}"></span><span class="dtl-pqt">${esc(TYPE_LABEL[q.t])}</span><span class="dtl-pqq">${previewHTML(q.title || q.q, 38)}</span>${ico('chev', 'chev')}</button>`;
    };
    const pracLabel = kpQs.length
      ? `${freshN ? `<span class="num">${freshN}</span> 题未练 · ` : '已全练 · '}共 <span class="num">${kpQs.length}</span> 题`
      : secQsFallback.length ? `本节习题 · <span class="num">${secQsFallback.length}</span> 题` : '暂无题目';
    const pracBlock = isStudy && it.t === 'kp' ? `<div class="dtl-prac">
      <div class="dtl-prach"><span class="dtl-pract">${ico('pen')}课后练</span><span class="dtl-pracs">${pracLabel}</span></div>
      ${pracList.length ? `<div class="dtl-pqs">${pracList.slice(0, 4).map(pqRow).join('')}${pracList.length > 4 ? `<div class="dtl-pq-more">还有 ${pracList.length - 4} 道题，点下方按钮连续练</div>` : ''}</div>` : `<div class="small" style="margin:0 0 8px">这个知识点还没有课后练习，可立即出一组题巩固。</div>`}
      ${kpQs.length ? `<button class="btn pri block dtl-cta" data-d="kp-prac">${ico('play', '', 'fill')}开始课后练（<span class="num">${kpQs.length}</span> 题）</button>`
        : secQsFallback.length ? `<div class="acts" style="margin-top:8px"><button class="btn pri" data-d="sec-prac">${ico('play', '', 'fill')}练本节习题 (${secQsFallback.length})</button>${AI.ok ? `<button class="btn soft" data-d="kp-genq">${ico('wand')}AI 出课后练</button>` : ''}<button class="btn soft" data-d="kp-newq">${ico('plus')}手动出题</button></div>`
        : `<div class="acts" style="margin-top:6px">${AI.ok ? `<button class="btn pri" data-d="kp-genq">${ico('wand')}AI 出课后练</button>` : ''}<button class="btn soft" data-d="kp-newq">${ico('plus')}手动出题</button></div>`}
    </div>` : '';
    const meta = isStudy ? kpStudyMeta(it[k]) : null;
    const mastery = isStudy && it.t === 'kp' ? kpMastery(it) : null;
    const spk = typeof Speech !== 'undefined' && Speech.ok ? `<button class="ibtn" data-d="speak" aria-label="朗读">${ico('speaker')}</button>` : '';
    const noteBtn = isStudy ? `<button class="ibtn" data-d="note" aria-label="笔记">${ico('edit')}</button>` : '';
    return `<div class="dtl" data-cid="${esc(it.course)}" role="dialog" aria-modal="true" aria-label="${isStudy ? '详细学习' : '详细解答'}">
      <div class="dtl-bar"><button class="fbtn" data-d="back" aria-label="返回">${ico('back')}</button><span class="grow"></span><div class="fpill">${spk}${noteBtn}<button class="ibtn" data-d="ask" aria-label="问 AI">${ico('spark')}</button></div></div>
      <div class="dtl-sc" tabindex="-1"><div class="dtl-in">
        <div class="dtl-k"><i class="cdot" style="--c:${c.color}"></i><span>${esc(sec.title)}</span>${isStudy ? '<span class="dtl-badge">详细学习</span>' : ''}${mastery && mastery.st !== 'none' ? mTag(mastery.st) : ''}</div>
        <h2 class="pt">${esc(it.title || plain(it.q).slice(0, 40) || TYPE_LABEL[it.t])}</h2>
        ${isStudy && meta ? `<div class="dtl-meta"><span class="kps-tag">${ico('clock')}${esc(meta.readTime)}</span>${meta.tags.map(t => `<span class="kps-tag">${esc(t)}</span>`).join('')}</div>` : ''}
        ${isStudy && it.q ? `<div class="dtl-kpq"><div class="dtl-kpqh">${ico('check')}核心要点</div><div class="md">${md(it.q)}</div></div>` : ''}
        <div class="md dtl-md">${Detail.md(it[k])}</div>
        ${isStudy ? `<div class="dtl-foot">
          ${p.pk && p.g == null ? `<div class="dtl-rate"><button class="btn soft" data-d="rate" data-g="1">${ico('clock')}还没懂 · 重学</button><button class="btn pri" data-d="rate" data-g="3">${ico('check')}学懂了</button></div>` : ''}
          ${pracBlock}
          <div class="dtl-tools"><button class="btn soft sm" data-d="note">${ico('edit')}${S().notes?.[it.id] ? '编辑笔记' : '记笔记'}</button><button class="btn soft sm" data-d="ask">${ico('spark')}向 AI 追问</button></div>
        </div>` : ''}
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
    // 下层只在真正开始移动时才提升成合成层（卡片式跟手时下层不动，省掉起手那一帧的分层开销）
    const L = [...$('#view').children, $('.tabbar'), $('#jobpill')].filter(Boolean);
    const c = { x: innerWidth, raf: 0, w, sc, lt: false };
    c.set = x => {
      c.x = x; const W = innerWidth, pr = Math.max(0, Math.min(1, 1 - x / W)), o = `translate3d(${(-W * .28 * pr).toFixed(1)}px,0,0)`;
      w.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`; sc.style.opacity = pr.toFixed(3);
      if (pr > 0 || c.lt) { if (!c.lt) { c.lt = true; L.forEach(e => e.style.willChange = 'transform'); } L.forEach(e => e.style.transform = o); }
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
    $('.dtl-bar', w).onclick = e => { const d = e.target.closest('[data-d]')?.dataset.d; if (d === 'back') close(); else if (d === 'ask') askAI(p.it, p.pk ? p : null); else if (d === 'note') noteSheet(p.it, p.pk ? p : null); else if (d === 'speak') Speech?.toggleDetail?.(p.it, k); };
    $('.dtl-sc', w).onclick = e => {
      const btn = e.target.closest('[data-d]'); if (!btn) return;
      const d = btn.dataset.d;
      if (d === 'kp-prac') { close(true); practiceKp(p.it); }
      else if (d === 'prac-one') { const qid = btn.dataset.qid; if (qid && ITEMS.has(qid)) { close(true); go('session', { kind: 'items', ids: [qid], lab: '课后练：' + (p.it.title || '知识点') }); } }
      else if (d === 'sec-prac') { const ids = orderPracticeQs(secQs(SECS.get(p.it.sec))).map(q => q.id); if (ids.length) { close(true); go('session', { kind: 'items', ids, lab: '课后练：' + (SECS.get(p.it.sec)?.title || '本节') }); } }
      else if (d === 'kp-genq') { close(true); genSheet({ sid: p.it.sec, kpN: 0, qN: 3, focus: `围绕知识点「${p.it.title || plain(p.it.q).slice(0, 20)}」出课后练题目，每道题用 @kp ${p.it.title || ''} 标注关联` }); }
      else if (d === 'kp-newq') { close(true); itemEditSheet({ sid: p.it.sec, type: 'choice', kpId: p.it.id }); }
      else if (d === 'note') noteSheet(p.it, p.pk ? p : null);
      else if (d === 'ask') askAI(p.it, p.pk ? p : null);
      else if (d === 'rate' && p.pk && p.g == null) {
        const g = +btn.dataset.g;
        rate(p, g, false);
        $$('.dtl-rate button', w).forEach(b => { b.disabled = true; b.classList.toggle('on', b === btn); });
        const pr = $('.dtl-prac', w); if (pr && typeof Motion !== 'undefined') Motion.pop?.(pr, 1.02);
        toast(g === 1 ? '已安排近期重学，也可以做几道课后练' : '已记录掌握情况，可以开始课后练');
      }
    };
    Detail.swipeBack(w, c, close);
    hydrateCourseImgs(w, p.it.course);
    Detail.cur = close; Detail.el = w; Detail.c = c;
    return c;
  },
  /* 临界阻尼弹簧：x(t) = to + (A + B·t)·e^(−ωt)，带初速度，约 0.35 秒到位，不越过终点。
     eps 是「到位」的精度：位移以像素计时用 1；进度（0→1）要用 0.002 左右，否则第一帧就会被当成已到位，直接跳到终点 */
  spring(from, to, v0, frame, done, setId, eps = 1) {
    const om = .024, A = from - to, B = v0 + om * A, t0 = performance.now();
    const step = now => {
      const t = now - t0, e = Math.exp(-om * t), x = (A + B * t) * e, v = (B - om * (A + B * t)) * e;
      if ((Math.abs(x) < eps && Math.abs(v) < eps * .05) || t > 1400) { frame(to); done?.(); return; }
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
  /* 卡片在屏幕上的可见部分（用于展开的起点和收回的终点）。
     只取悬浮按钮以下、底部标签栏以上的那一段：过渡开始和结束的一瞬间，详解卡片不会突然盖住按钮和标签栏 */
  cardBox(c) {
    let el = c.card?.isConnected ? c.card : c.pk ? $(`#feed [data-pk="${CSS.escape(c.pk)}"]`) : null; if (!el) return null;
    const r = el.getBoundingClientRect(), [lo, hi] = Detail.band(), top = Math.max(lo, r.top), bot = Math.min(hi, r.bottom);
    if (!r.width || bot - top < 80) return null;
    c.card = el; return { el, r, top, bot, R: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20 };
  },
  band() {
    const H = innerHeight; let lo = 0, hi = H;
    const fb = $('#view .fbar .wrap'); if (fb) { const r = fb.getBoundingClientRect(); if (r.height && r.bottom < H / 3) lo = r.bottom + 6; }
    const tb = $('.tabbar'); if (tb && !document.body.classList.contains('immersive')) { const r = tb.getBoundingClientRect(); if (r.top > H / 2) hi = r.top; }
    return [lo, hi];
  },
  /* 卡片外框 → 全屏的共享过渡；from=true 为展开，false 为收回 */
  morph(c, w, sc, b, open, done) {
    // 外框与位移用快而稳的缓动；过渡中锁住详解页点击防误触，交叉淡化保证内容不闪空
    const W = innerWidth, H = innerHeight, E = 'cubic-bezier(.2,.8,.2,1)', D = open ? 190 : 170;
    const box = `inset(${b.top}px ${W - b.r.right}px ${H - b.bot}px ${b.r.left}px round ${b.R}px)`, full = 'inset(0px 0px 0px 0px round 0px)';
    const cardBg = getComputedStyle(b.el).backgroundColor, pageBg = getComputedStyle(document.body).backgroundColor;
    // 卡片的快照放进详解页里，跟着外框一起长大并淡出（收回时反过来淡入）
    const g = b.el.cloneNode(true); g.removeAttribute('data-pk'); g.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
    g.className += ' dtl-ghost'; g.setAttribute('aria-hidden', 'true');
    g.style.cssText = `position:absolute;left:${b.r.left}px;top:${b.r.top}px;width:${b.r.width}px;height:${b.r.height}px;margin:0;transform-origin:0 0;pointer-events:none;box-shadow:none;border-radius:0`;
    w.classList.add('morphing'); w.append(g); b.el.style.visibility = 'hidden'; w.style.transform = 'none';
    // 快照以左上角为原点放大到全屏宽，卡片可见部分的顶边对齐屏幕顶边
    const s = W / b.r.width, gIn = 'none', gOut = `translate(${-b.r.left}px,${-b.r.top - (b.top - b.r.top) * s}px) scale(${s})`;
    const inner = [$('.dtl-sc', w), $('.dtl-bar', w)], dy = Math.min(18, Math.max(6, b.top * .08));
    const kf = (a, z) => open ? [a, z] : [z, a], o = { duration: D, easing: E, fill: 'both' }, lin = { duration: D, easing: 'linear', fill: 'both' };
    const anims = [
      w.animate(kf({ clipPath: box, backgroundColor: cardBg }, { clipPath: full, backgroundColor: pageBg }), o),
      g.animate(kf({ transform: gIn }, { transform: gOut }), o),
      // 交叉淡化：两层的淡入淡出互相重叠，任何时刻都不出现空白卡片
      g.animate(open ? [{ opacity: 1 }, { opacity: 0, offset: .55 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1, offset: .55 }, { opacity: 1 }], lin),
      sc.animate(kf({ opacity: 0 }, { opacity: 1 }), o),
      ...inner.flatMap(e => [
        e.animate(kf({ transform: `translateY(${dy}px)` }, { transform: 'none' }), o),
        e.animate(open ? [{ opacity: 0 }, { opacity: 0, offset: .15 }, { opacity: 1, offset: .7 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: .75 }, { opacity: 0 }], lin)
      ])
    ];
    // 结束（或中途被打断）时清理：去掉快照、恢复卡片、撤掉动画
    c.endMorph = () => { c.endMorph = null; w.classList.remove('morphing'); g.remove(); b.el.style.visibility = ''; anims.forEach(a => a.cancel()); w.style.transform = ''; };
    anims[0].onfinish = () => { if (!c.endMorph) return; c.endMorph(); done?.(); };
    return true;
  },
  /* ---- 左滑卡片：两张卡片像翻页一样并排跟手（同一高度、同一圆角，严格对齐）；松手过半时详解卡片用弹簧展开成整页 ----
     拖动中每一帧只改 transform 和透明度（都在合成层完成，不重排不重绘）：
     详解页的裁切框、缩放和阴影外框在起手时一次算好，之后只整体平移；原卡片本身跟手平移，被压暗层盖住，像退到后面。
     拖动时详解卡片和压暗层放在悬浮按钮、底部标签栏下面，和原卡片处在同一层次，不会盖住它们。 */
  cardStart(c, b, post) {
    const w = c.w, sc = c.sc, bar = $('.dtl-bar', w), body = $('.dtl-sc', w), W = innerWidth, H = innerHeight, { r, top, bot, R } = b;
    c.stop(); c.card = post; c.pk = post.dataset.pk; c.cb = b;
    const cs = getComputedStyle(post), bg = cs.backgroundColor, pageBg = getComputedStyle(document.body).backgroundColor;
    // 详解内容按卡片宽度等比缩小；标题行对齐原卡片的标题行（卡片上半截滚出屏幕时，对齐可见部分的顶边）
    const s = r.width / W, k0 = $('.dtl-k', w).getBoundingClientRect().top, hd = $('.ph', post) || post;
    const ty = Math.max(r.top, top) + hd.getBoundingClientRect().top - r.top - s * k0, span = r.width + 16;
    Object.assign(w.style, { zIndex: 29, backgroundColor: bg, clipPath: `inset(${top}px ${W - r.right}px ${H - bot}px ${r.left}px round ${R}px)` });
    Object.assign(body.style, { transformOrigin: '0 0', transform: `translate(${r.left}px,${ty}px) scale(${s})` });
    bar.style.opacity = '0'; sc.style.zIndex = 28;
    const fr = h('<div class="dtl-frame" aria-hidden="true"></div>');
    fr.style.cssText = `z-index:29;left:${r.left}px;top:${top}px;width:${r.width}px;height:${bot - top}px;border-radius:${R}px;box-shadow:${cs.boxShadow}`;
    w.before(fr);
    Object.assign(post.style, { transition: 'none', willChange: 'transform' });
    c.cd = { post, fr, bar, body, bg, pageBg, span, s, ty, d: 0 };
    Detail.cardAt(c, 0);
  },
  /* d：手指相对按下点的横向位移（≤0），拖过整张卡片后有阻尼 */
  cardAt(c, d) {
    const cd = c.cd, span = cd.span; if (d < -span) d = -span - (-span - d) * .18;
    cd.d = d; const x = `translate3d(${(span + d).toFixed(1)}px,0,0)`;
    c.w.style.transform = x; cd.fr.style.transform = x;
    cd.post.style.transform = `translate3d(${d.toFixed(1)}px,0,0)`;
    c.sc.style.opacity = (.75 * Math.min(1, -d / span)).toFixed(3);
  },
  /* 松手：按落点（位置 + 速度 × 0.2 秒）决定展开成整页，还是两张卡片弹回原位；都用弹簧接着手指速度 */
  cardRelease(c, v) {
    const cd = c.cd;
    if (cd.d + v * 200 < -cd.span / 2) return Detail.cardOpen(c, v);
    c.raf = Detail.spring(cd.d, 0, v, x => Detail.cardAt(c, x), () => { Detail.cardReset(c); Detail.cur?.(true); }, id => c.raf = id);
  },
  /* 松手后分两步：① 详解卡片接着手指的速度平移到原卡片的位置（原卡片同步移出）；② 在原位从卡片长成整页
     （裁切框长成全屏、内容从卡片比例放大到原尺寸、底色从卡片色过渡到页面色）。两步都用弹簧，第一步快到位时直接接上第二步，中间不停顿 */
  cardOpen(c, v = 0) {
    const cd = c.cd; Motion.haptic();
    c.endMorph = () => { c.endMorph = null; c.stop(); Detail.cardReset(c); c.set(0); };
    // 最后几像素不等它慢慢停稳：留在当前位置直接开始长大，剩下的平移并进长大的过程里（不会有一帧突然吸附）
    let lx = cd.d;
    c.raf = Detail.spring(cd.d, -cd.span, Math.min(0, v), x => { if (x !== -cd.span) lx = x; Detail.cardAt(c, lx); }, () => Detail.cardGrow(c), id => c.raf = id, 6);
  },
  cardGrow(c) {
    const cd = c.cd; if (!cd || !c.endMorph) return;
    const W = innerWidth, H = innerHeight, { r, top, bot, R } = c.cb, x0 = cd.span + cd.d, d0 = cd.d, sc0 = +c.sc.style.opacity || 0;
    c.w.style.zIndex = ''; c.sc.style.zIndex = ''; cd.fr.style.zIndex = '';
    const paint = q => {
      const k = 1 - q, f = n => (n * k).toFixed(1), x = `translate3d(${f(x0)}px,0,0)`;
      c.w.style.transform = x; cd.fr.style.transform = x; cd.fr.style.opacity = Math.max(0, 1 - q * 4).toFixed(3);
      cd.post.style.transform = `translate3d(${(d0 - x0 * q).toFixed(1)}px,0,0)`;
      c.w.style.clipPath = `inset(${f(top)}px ${f(W - r.right)}px ${f(H - bot)}px ${f(r.left)}px round ${f(R)}px)`;
      cd.body.style.transform = `translate(${f(r.left)}px,${f(cd.ty)}px) scale(${(cd.s + (1 - cd.s) * q).toFixed(4)})`;
      c.w.style.backgroundColor = `color-mix(in srgb, ${cd.bg} ${(k * 100).toFixed(1)}%, ${cd.pageBg})`;
      c.sc.style.opacity = (sc0 + (1 - sc0) * q).toFixed(3); cd.bar.style.opacity = Math.max(0, (q - .4) / .6).toFixed(3);
    };
    c.raf = Detail.spring(0, 1, 0, q => paint(Math.min(1, q)), () => { c.endMorph?.(); $('.dtl-sc', c.w).focus?.({ preventScroll: true }); }, id => c.raf = id, .002);
  },
  cardReset(c) {
    const cd = c.cd; if (!cd) return; c.cd = null;
    cd.fr.remove(); Object.assign(cd.post.style, { transform: '', transition: '', willChange: '' });
    Object.assign(c.w.style, { clipPath: '', backgroundColor: '', zIndex: '' }); Object.assign(cd.body.style, { transform: '', transformOrigin: '' }); cd.bar.style.opacity = '';
    Object.assign(c.sc.style, { opacity: '', zIndex: '' });
  },
  grow(c) {
    if (!Motion.ok()) return false; const b = Detail.cardBox(c); if (!b) return false;
    const w = Detail.el, sc = c.sc; c.stop();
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
/* 起手点是否落在可横向滚动或需要横向拖动的元素里（表格、长公式、代码块、图里的滑块和 3D 视图），这些地方不触发左右滑手势 */
function hScrollable(t, stop) {
  if (t.closest?.('.vz-ctl,.vz-3d,.vz-mode')) return true;
  for (let e = t; e && e !== stop && e !== document.body; e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
}
/* 卡片上的详细学习 / 详细解答入口：只在有内容时出现（知识点直接可学；题目在作答后才出现） */
function detailRow(p, k) {
  const v = p.it[k]; if (!v) return '';
  if (k !== 'd') {
    return `<button class="drow" data-act="detail" data-k="${k}">${ico('bulb', '', 'fill')}<span class="pl">详细解答</span><span class="pv">${previewHTML(v, 44)}</span>${ico('chev', 'chev')}</button>`;
  }
  const meta = kpStudyMeta(v);
  const metaHtml = [meta.readTime, ...meta.tags.slice(0, 2)].map(t => `<span class="kps-tag">${esc(t)}</span>`).join('');
  return `<button class="drow kp-study" data-act="detail" data-k="d">
    <span class="kps-ico">${ico('bookopen', '', 'fill')}</span>
    <span class="kps-main">
      <span class="kps-top"><span class="pl">详细学习</span>${metaHtml}<span class="kps-go">开始${ico('chev', 'chev')}</span></span>
      ${meta.previewHtml ? `<span class="kps-pv">${meta.previewHtml}</span>` : ''}
    </span>
  </button>`;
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
