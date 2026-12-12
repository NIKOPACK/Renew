/* ============ 底部惯性下拉加载引擎（橡皮筋阻尼 + 弹簧回弹 + 滚轮/触控惯性） ============ */
const PULL_CFG = {
  maxStretch: 124,      // 橡皮筋最大拉伸渐近线（px）
  resistance: 0.56,     // 初始阻尼系数
  threshold: 52,        // 触发加载的视觉拉伸阈值（px）
  holdStretch: 42,      // 加载中悬停拉伸高度（px）
  springK: 260,         // 回弹弹簧刚度
  springDamp: 28,       // 回弹阻尼（柔和磁吸落位）
  wheelFriction: 0.86,  // 滚轮/触控板惯性每 16.7ms 衰减率
  wheelGain: 5.2,       // 单次 wheel deltaY 注入的初速度（px/s）
  wheelMaxStep: 140,    // 单次 wheel deltaY 限幅
  wheelIdleMs: 130,     // 滚轮停顿多久后进入回弹/判定
  flickVelMin: 0.45,    // 触控快速上滑触发惯性滑行的最小速度（px/ms）
  flickGain: 1000,      // 触控 px/ms → px/s
};

/** iOS 风格橡皮筋阻尼曲线：原始位移 x >= 0 → 视觉拉伸位移 [0, maxStretch) */
function pullRubberBand(x, maxStretch = PULL_CFG.maxStretch, resistance = PULL_CFG.resistance) {
  if (!(x > 0)) return 0;
  const cx = x * resistance;
  return (cx * maxStretch) / (maxStretch + cx);
}

/** 橡皮筋反函数：视觉拉伸位移 y → 等效原始位移 x */
function pullInverseBand(y, maxStretch = PULL_CFG.maxStretch, resistance = PULL_CFG.resistance) {
  if (!(y > 0)) return 0;
  const clamped = Math.min(y, maxStretch - 0.5);
  return (clamped * maxStretch) / (resistance * (maxStretch - clamped));
}

/** 弹簧步进（纯函数）：输入状态 { y, v }、目标 target、步长 dt(秒) */
function pullSpringStep(state, target, dt, k = PULL_CFG.springK, d = PULL_CFG.springDamp) {
  const step = Math.min(Math.max(dt, 0.001), 0.032);
  const f = -k * (state.y - target) - d * state.v;
  const v = state.v + f * step;
  const y = state.y + v * step;
  const settled = Math.abs(y - target) < 0.25 && Math.abs(v) < 2.5;
  return settled ? { y: target, v: 0, settled: true } : { y: Math.max(0, y), v, settled: false };
}

/** 惯性滑行步进（纯函数）：携带初速度 v(px/s) 沿阻尼衰减推进原始位移 raw */
function pullInertiaStep(state, dt, friction = PULL_CFG.wheelFriction) {
  const step = Math.min(Math.max(dt, 0.001), 0.032);
  const decay = Math.pow(friction, step / (1 / 60));
  const v = state.v * decay;
  const raw = Math.max(0, state.raw + v * step);
  const stopped = Math.abs(v) < 12;
  return { raw, v: stopped ? 0 : v, stopped };
}

/**
 * 绑定底部惯性下拉加载控制器：
 * - 支持桌面鼠标滚轮/触控板惯性超拉，与移动端触控上拉+甩动惯性
 * - 仅操作 GPU 合成属性（transform / opacity / SVG stroke-dashoffset）
 * @param {{ target: HTMLElement, indicator: HTMLElement, canPull: () => boolean, onTrigger: () => unknown }} opts
 * @returns {() => void} 清理函数
 */
function attachBottomPull({ target, indicator, canPull, onTrigger }) {
  let mode = 'idle'; // 'idle' | 'touch' | 'inertia' | 'spring' | 'loading'
  let raw = 0, y = 0, v = 0, armed = false, springTarget = 0;
  let lastWheelAt = 0, raf = 0, lastTs = 0, loadTimer = 0, armedHold = 0;
  let touchActive = false, touchStartY = 0, touchPrevY = 0, touchPrevTs = 0, touchVel = 0;
  let dead = false;

  const CIRC = 2 * Math.PI * 11; // r=11 SVG 进度环周长 ≈ 69.12
  const ringArc = $('.pm-arc', indicator);
  const labelEl = $('.pm-txt', indicator);
  const iconWrap = $('.pm-ico', indicator);

  const atBottom = () => {
    const doc = document.documentElement;
    return scrollY + innerHeight >= doc.scrollHeight - 6;
  };
  const busyBlocked = () => dead || !target.isConnected || !indicator.isConnected || !canPull() || !!$('.sheet-wrap') || (typeof Detail !== 'undefined' && !!Detail.cur);

  const paint = () => {
    const p = Math.min(1, y / PULL_CFG.threshold);
    const reduced = !Motion.ok();
    if (!reduced) {
      target.style.transform = y > 0.1 ? `translate3d(0,${(-y).toFixed(2)}px,0)` : '';
    } else {
      target.style.transform = '';
    }
    indicator.style.setProperty('--pm-p', p.toFixed(3));
    if (ringArc) ringArc.style.strokeDashoffset = (CIRC * (1 - p)).toFixed(2);
    if (iconWrap && !reduced) iconWrap.style.transform = `rotate(${(p * 180).toFixed(1)}deg)`;

    const nowArmed = mode !== 'loading' && p >= 1;
    if (nowArmed && !armed) {
      armed = true;
      indicator.classList.add('armed');
      Motion.haptic('tap');
      if (iconWrap && !reduced) Motion.pop(iconWrap, 1.16);
    } else if (!nowArmed && armed) {
      armed = false;
      indicator.classList.remove('armed');
    }
    indicator.classList.toggle('pulling', y > 1.5 && mode !== 'loading');
    if (labelEl && mode !== 'loading') {
      labelEl.textContent = nowArmed ? (touchActive ? '松开加载新内容' : '即将加载新内容') : (y > 4 ? '继续下拉加载更多' : '继续下拉，加载新内容');
    }
  };

  const stopRaf = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } lastTs = 0; };

  const startLoop = () => {
    if (raf || dead) return;
    lastTs = performance.now();
    raf = requestAnimationFrame(tick);
  };

  const triggerLoad = () => {
    if (mode === 'loading' || dead) return;
    mode = 'loading';
    armed = false;
    touchActive = false;
    indicator.classList.remove('armed', 'pulling');
    indicator.classList.add('loading');
    if (labelEl) labelEl.textContent = '正在加载新内容…';
    if (iconWrap) iconWrap.style.transform = '';
    springTarget = Motion.ok() ? PULL_CFG.holdStretch : 0;
    v = 0;
    startLoop();
    Motion.haptic('ok');
    clearTimeout(loadTimer);
    loadTimer = setTimeout(() => {
      if (dead) return;
      target.style.transform = '';
      stopRaf();
      Promise.resolve(onTrigger()).finally(() => {
        if (dead) return;
        mode = 'idle'; raw = 0; y = 0; v = 0;
        indicator.classList.remove('loading', 'armed', 'pulling');
        paint();
      });
    }, Motion.ok() ? 260 : 40);
  };

  const beginSpring = (to = 0) => {
    mode = 'spring';
    springTarget = to;
    startLoop();
  };

  const tick = now => {
    raf = 0;
    if (dead || !target.isConnected) { cleanup(); return; }
    const dt = Math.min(0.032, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;

    if (mode === 'inertia') {
      const next = pullInertiaStep({ raw, v }, dt);
      raw = next.raw;
      v = next.v;
      y = pullRubberBand(raw);
      paint();
      if (y >= PULL_CFG.threshold) {
        if (!armedHold) armedHold = now;
        if (now - armedHold >= 110 || next.stopped) { armedHold = 0; triggerLoad(); return; }
        raf = requestAnimationFrame(tick);
        return;
      }
      armedHold = 0;
      const idleLong = lastWheelAt > 0 && (now - lastWheelAt) >= PULL_CFG.wheelIdleMs;
      if (next.stopped || (idleLong && Math.abs(v) < 80)) {
        v = 0;
        beginSpring(0);
        return;
      }
      raf = requestAnimationFrame(tick);
      return;
    }

    if (mode === 'spring' || mode === 'loading') {
      const next = pullSpringStep({ y, v }, springTarget, dt);
      y = next.y;
      v = next.v;
      raw = pullInverseBand(y);
      paint();
      if (next.settled) {
        if (mode === 'spring') { mode = 'idle'; raw = 0; y = 0; v = 0; paint(); }
        return;
      }
      raf = requestAnimationFrame(tick);
      return;
    }
  };

  const onWheel = e => {
    if (busyBlocked() || mode === 'loading') return;
    if (e.deltaY > 0 && atBottom()) {
      const dy = Math.min(PULL_CFG.wheelMaxStep, e.deltaY);
      if (!Motion.ok()) {
        raw += dy;
        y = pullRubberBand(raw);
        paint();
        if (y >= PULL_CFG.threshold) triggerLoad();
        return;
      }
      if (mode !== 'inertia') {
        raw = pullInverseBand(y);
        mode = 'inertia';
        armedHold = 0;
      }
      v = Math.min(1800, Math.max(0, v) + dy * PULL_CFG.wheelGain);
      lastWheelAt = performance.now();
      startLoop();
    } else if (e.deltaY < 0 && y > 0 && mode !== 'loading') {
      v = Math.min(0, v) + e.deltaY * 3;
      raw = Math.max(0, raw + e.deltaY * 0.6);
      y = pullRubberBand(raw);
      paint();
      if (y <= 1) { mode = 'idle'; raw = 0; y = 0; v = 0; stopRaf(); paint(); }
    }
  };

  const onTouchStart = e => {
    if (busyBlocked() || mode === 'loading' || e.touches.length !== 1) return;
    if (!atBottom()) return;
    touchActive = true;
    touchStartY = touchPrevY = e.touches[0].clientY;
    touchPrevTs = performance.now();
    touchVel = 0;
  };

  const onTouchMove = e => {
    if (!touchActive || busyBlocked() || mode === 'loading') return;
    const cy = e.touches[0].clientY;
    const dy = touchStartY - cy; // 向上拖（继续往下看）为正
    if (dy <= 0) {
      if (y > 0) { raw = 0; y = 0; paint(); }
      return;
    }
    if (!atBottom() && y <= 0) { touchStartY = cy; return; }
    const now = performance.now(), dtMs = Math.max(1, now - touchPrevTs);
    touchVel = touchVel * 0.4 + ((touchPrevY - cy) / dtMs) * 0.6;
    touchPrevY = cy;
    touchPrevTs = now;
    mode = 'touch';
    stopRaf();
    raw = dy;
    y = pullRubberBand(raw);
    paint();
    if (e.cancelable) e.preventDefault();
  };

  const onTouchEnd = () => {
    if (!touchActive) return;
    touchActive = false;
    if (mode !== 'touch') return;
    if (y >= PULL_CFG.threshold) { triggerLoad(); return; }
    // 快速向上甩动：携带惯性继续滑行，若越过阈值则顺滑触发
    if (Motion.ok() && touchVel >= PULL_CFG.flickVelMin && raw > 16) {
      mode = 'inertia';
      v = Math.min(1800, touchVel * PULL_CFG.flickGain);
      lastWheelAt = 0;
      armedHold = 0;
      startLoop();
      return;
    }
    v = 0;
    beginSpring(0);
  };

  addEventListener('wheel', onWheel, { passive: true });
  addEventListener('touchstart', onTouchStart, { passive: true });
  addEventListener('touchmove', onTouchMove, { passive: false });
  addEventListener('touchend', onTouchEnd, { passive: true });
  addEventListener('touchcancel', onTouchEnd, { passive: true });

  const cleanup = () => {
    if (dead) return;
    dead = true;
    stopRaf();
    clearTimeout(loadTimer);
    if (target.isConnected) target.style.transform = '';
    removeEventListener('wheel', onWheel);
    removeEventListener('touchstart', onTouchStart);
    removeEventListener('touchmove', onTouchMove);
    removeEventListener('touchend', onTouchEnd);
    removeEventListener('touchcancel', onTouchEnd);
  };

  paint();
  return cleanup;
}
