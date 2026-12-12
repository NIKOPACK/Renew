/* ============ 图标动效：点按时的专属小动作 + 图标切换时旋转交替 ============ */
/* 每个图标有自己的小动作（齿轮转、星星旋、垃圾桶抖……）；按钮里的图标换成另一个时，旧图标转出、新图标弹入。
   全部走 Motion.anim，自动尊重系统「减弱动态效果」和设置里的「界面动效」开关。 */
const IconFx = (() => {
  const T = t => ({ transform: t });
  const tilt = (a, b = a * -.6) => [T('none'), T(`rotate(${a}deg)`), T(`rotate(${b}deg)`), T('none')];
  const nudge = (x, y = 0) => [T('none'), T(`translate(${x}px,${y}px)`), T(`translate(${-x * .3}px,${-y * .3}px)`), T('none')];
  const pop = (s = 1.18) => [T('scale(1)'), T(`scale(${s})`), T('scale(.96)'), T('scale(1)')];
  const SPRING = Motion.SPRING;
  // [关键帧, 时长, 选项]
  const SIG = {
    home: [[T('none'), T('translateY(-4px) scale(1.06)'), T('translateY(0) scale(1.04,.92)'), T('none')], 520],
    book: [tilt(-10), 520], bookopen: [tilt(-10), 520], bookbm: [tilt(-10), 520], notebook: [tilt(8), 480],
    doc: [tilt(-8), 460], file: [tilt(-8), 460],
    review: [[T('none'), T('rotate(-14deg) translateY(-2px)'), T('rotate(6deg)'), T('none')], 520],
    calendar: [[T('perspective(120px) rotateX(0)'), T('perspective(120px) rotateX(-180deg)'), T('perspective(120px) rotateX(-360deg)')], 560, { easing: Motion.E }],
    spark: [[T('scale(1) rotate(0)'), T('scale(.72) rotate(-35deg)'), T('scale(1.22) rotate(18deg)'), T('scale(1) rotate(0)')], 620],
    wand: [[T('none'), T('rotate(-22deg)'), T('rotate(14deg) scale(1.1)'), T('none')], 560],
    gear: [[T('rotate(0)'), T('rotate(120deg)')], 680, { easing: SPRING }],
    sync: [[T('rotate(0)'), T('rotate(360deg)')], 620, { easing: Motion.E }],
    star: [[T('scale(1) rotate(0)'), T('scale(.6) rotate(-72deg)'), T('scale(1.28) rotate(8deg)'), T('scale(1) rotate(0)')], 600],
    bookmark: [nudge(0, -6), 460], bookmarks: [nudge(0, -6), 460],
    flame: [[T('scale(1)'), T('scale(.94,1.18)'), T('scale(1.06,.92)'), T('scale(.98,1.06)'), T('scale(1)')], 620, { origin: '50% 90%' }],
    plus: [[T('rotate(0)'), T('rotate(90deg)')], 420, { easing: SPRING }],
    close: [[T('rotate(0)'), T('rotate(90deg)')], 380, { easing: SPRING }], x: [[T('rotate(0)'), T('rotate(90deg)')], 380, { easing: SPRING }],
    trash: [[T('none'), T('rotate(-12deg)'), T('rotate(10deg)'), T('rotate(-6deg)'), T('rotate(3deg)'), T('none')], 480, { origin: '50% 20%' }],
    send: [[{ transform: 'none', opacity: 1 }, { transform: 'translateY(-10px)', opacity: 0, offset: .4 }, { transform: 'translateY(10px)', opacity: 0, offset: .41 }, { transform: 'none', opacity: 1 }], 460],
    play: [nudge(4), 420], chev: [nudge(4), 360], back: [nudge(-4), 360], down: [nudge(0, 3), 360],
    speaker: [pop(1.22), 460], mic: [pop(1.22), 460], stop: [pop(.8), 320],
    bulb: [[{ transform: 'scale(1)', filter: 'none' }, { transform: 'scale(1.16)', filter: 'drop-shadow(0 0 6px currentColor)' }, { transform: 'scale(1)', filter: 'none' }], 620],
    check: [[T('scale(.4)'), T('scale(1.25)'), T('scale(1)')], 420, { easing: SPRING }],
    more: [[T('scaleX(1)'), T('scaleX(1.35)'), T('scaleX(.92)'), T('scaleX(1)')], 380],
    list: [nudge(-3), 360], listck: [nudge(-3), 360],
    target: [[T('scale(1) rotate(0)'), T('scale(.82) rotate(-20deg)'), T('scale(1.12) rotate(6deg)'), T('none')], 520],
    search: [tilt(-14), 480],
    pen: [tilt(-16), 460], edit: [tilt(-12), 460], nib: [tilt(-16), 460],
    download: [nudge(0, 4), 400], upload: [nudge(0, -4), 400],
    camera: [pop(1.15), 380], image: [pop(), 380], images: [pop(), 380], imgadd: [pop(), 380], folder: [pop(1.12), 380],
    aa: [pop(1.2), 360], chat: [[T('none'), T('translateY(-3px) rotate(-8deg)'), T('rotate(4deg)'), T('none')], 460],
    eye: [[T('scaleY(1)'), T('scaleY(.1)'), T('scaleY(1)')], 300], eyeoff: [[T('scaleY(1)'), T('scaleY(.1)'), T('scaleY(1)')], 300],
    clock: [tilt(-18), 520], link: [tilt(-20), 440], clip: [tilt(-20), 440], lock: [nudge(3), 320],
    layers: [nudge(0, -3), 380], flag: [[T('none'), T('skewY(-8deg)'), T('skewY(5deg)'), T('none')], 520, { origin: '20% 50%' }],
    alert: [[T('none'), T('rotate(-10deg)'), T('rotate(8deg)'), T('rotate(-4deg)'), T('none')], 420],
    brain: [[T('scale(1)'), T('scale(1.16) rotate(-4deg)'), T('scale(.96) rotate(3deg)'), T('scale(1)')], 520],
    repeat: [[T('rotate(0)'), T('rotate(360deg)')], 580, { easing: Motion.E }],
    aim: [[T('scale(1)'), T('scale(.82)'), T('scale(1.14)'), T('scale(1)')], 460, { easing: SPRING }],
    compass: [[T('rotate(0)'), T('rotate(-26deg) scale(1.08)'), T('rotate(14deg)'), T('rotate(-5deg)'), T('rotate(0)')], 560, { easing: SPRING }],
    insight: [[T('none'), T('translateY(-3px) scaleY(1.1)'), T('none')], 440, { origin: '50% 90%' }],
    todo: [pop(1.18), 400], kbd: [nudge(0, 4), 340],
    gauge: [tilt(18), 480], hourglass: [[T('rotate(0)'), T('rotate(180deg)')], 520, { easing: Motion.E }]
  };
  const busy = new WeakSet();
  // 启动早期设置还没载入，此时不做动效
  const ok = () => { try { return Motion.ok(); } catch { return false; } };
  // 播放某个图标的专属小动作
  function play(svg) {
    if (!svg || !svg.isConnected || busy.has(svg) || !ok()) return;
    const sig = SIG[svg.dataset.icon]; const [kf, d, o = {}] = sig || [pop(1.12), 340];
    if (o.origin) svg.style.transformOrigin = o.origin;
    const a = Motion.anim(svg, kf, { duration: d, easing: o.easing || 'cubic-bezier(.3,.7,.3,1)' }); if (!a) return;
    busy.add(svg); a.onfinish = a.oncancel = () => { busy.delete(svg); if (o.origin) svg.style.transformOrigin = ''; };
  }
  const sameIcon = (a, b) => a.dataset.icon === b.dataset.icon && (a.dataset.iw != null && b.dataset.iw != null ? a.dataset.iw === b.dataset.iw : a.innerHTML === b.innerHTML);
  // 旧图标转出、新图标弹入（旧图标已离开文档，用一张定在原位的快照来做退场）
  function morph(oldSvg, svg) {
    if (!svg.isConnected || busy.has(svg) || !ok()) return;
    const r = svg.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight) return;
    if (svg.closest('#view') && $('#view').classList.contains('nav-anim')) return;
    const fillSwap = oldSvg.dataset.icon === svg.dataset.icon; // 同一图标线框↔实心（如标签栏选中）
    const g = oldSvg.cloneNode(true); g.removeAttribute('class');
    g.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;color:${getComputedStyle(svg).color};pointer-events:none;z-index:90`;
    document.body.append(g);
    const out = fillSwap ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: 'none', filter: 'blur(0)' }, { opacity: 0, transform: 'scale(.35) rotate(80deg)', filter: 'blur(2px)' }];
    const ga = Motion.anim(g, out, { duration: fillSwap ? 200 : 260, easing: 'ease-in', fill: 'forwards' });
    if (ga) ga.onfinish = ga.oncancel = () => g.remove(); else g.remove();
    if (fillSwap) { if (!svg.closest('.tabbar') || svg.closest('[aria-current]')) play(svg); return; }
    const a = Motion.anim(svg, [{ opacity: 0, transform: 'scale(.35) rotate(-80deg)', filter: 'blur(2px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 440, easing: Motion.SPRING });
    if (a) { busy.add(svg); a.onfinish = a.oncancel = () => busy.delete(svg); }
  }
  const firstIcon = el => el?.nodeType === 1 ? (el.matches('svg.ic[data-icon]') ? el : el.querySelector(':scope > svg.ic[data-icon], :scope > .ib > svg.ic[data-icon], :scope > .pl > svg.ic[data-icon]')) : null;
  // 按钮原地换了图标（innerHTML / outerHTML 重写）
  if ('MutationObserver' in window) new MutationObserver(ms => {
    if (!ok()) return;
    for (const m of ms) {
      const rn = m.removedNodes, an = m.addedNodes;
      if (!rn.length || !an.length || rn.length > 6 || an.length > 8) continue;
      const t = /** @type {Element} */ (m.target);
      if (t.nodeType !== 1 || t.id === 'view' || t.classList?.contains('navghost')) continue;
      const isBtn = t.matches('button,.ibtn,.fbtn,.round,.cb,.send,.play,.bm');
      if (!isBtn && (rn.length > 4 || an.length > 4)) continue;
      const rem = [...rn].filter(n => n.nodeType === 1), add = [...an].filter(n => n.nodeType === 1);
      if (!rem.length || !add.length || rem.length > 4) continue;
      // 1) 按钮内部重写：目标本身是按钮
      if (isBtn) {
        const o = rem.find(n => n.matches('svg.ic[data-icon]')), n = add.find(n => n.matches('svg.ic[data-icon]'));
        if (o && n && !sameIcon(o, n)) morph(o, n);
        continue;
      }
      // 2) 整个按钮被替换：一换一，且是同一个按钮（同样的 id / data-*）
      if (rem.length === 1 && add.length === 1 && rem[0].tagName === 'BUTTON' && add[0].tagName === 'BUTTON' && key(rem[0]) === key(add[0])) {
        const o = firstIcon(rem[0]), n = firstIcon(add[0]);
        if (o && n && !sameIcon(o, n)) morph(o, n);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  // 用 id 或 data-* 找到重绘后的「同一个按钮」
  function key(b) { if (b.id) return '#' + b.id; const d = [...b.attributes].filter(a => a.name.startsWith('data-') && a.name !== 'data-tip'); return d.length ? d.map(a => `${a.name}=${a.value}`).join('|') : ''; }
  function find(k) {
    if (!k) return null; if (k[0] === '#') return document.getElementById(k.slice(1));
    const sel = 'button' + k.split('|').map(p => { const i = p.indexOf('='); return `[${p.slice(0, i)}="${CSS.escape(p.slice(i + 1))}"]`; }).join('');
    try { return document.querySelector(sel); } catch { return null; }
  }
  // 点按：图标还在就做专属小动作；按钮被整页重绘了，就在新按钮上做旋转交替
  document.addEventListener('click', e => {
    if (!ok()) return;
    const b = e.target.closest?.('button,[role="button"]'); if (!b || b.closest('.tabbar') || b.disabled) return;
    const svg = firstIcon(b); if (!svg) return;
    const k = key(b);
    if (!svg.isConnected) {
      if (!k) return;
      const nb = find(k), ns = firstIcon(nb);
      if (ns && !busy.has(ns) && !sameIcon(svg, ns)) morph(svg, ns);
      return;
    }
    play(svg);
    if (!k) return;
    const snap = svg.cloneNode(true);
    setTimeout(() => {
      if (svg.isConnected) return;
      const nb = find(k), ns = firstIcon(nb);
      if (ns && !busy.has(ns) && !sameIcon(snap, ns)) morph(snap, ns);
    }, 260);
  });
  return { play, morph };
})();
