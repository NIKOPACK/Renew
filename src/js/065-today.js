/* ============ 今日 ============ */
function todayModel() {
  const t = todayStats(), H = homeCfg(), due = H.review ? Math.min(homeDue().length, reviewLeft()) : 0; // 首页的推荐范围决定今天的任务
  const courses = (H.learn ? activeCourses() : []).map(c => { const pace = coursePlan(c.id).pace, done = t.c[c.id] || 0; return { c, sec: homeNextSec(c), pace, done }; });
  const newGoal = courses.reduce((s, x) => s + (x.sec ? Math.max(x.pace, x.done) : x.done), 0);
  const goal = t.r + due + newGoal, doneN = t.r + t.n;
  const newLeft = courses.reduce((s, x) => s + (x.sec ? Math.max(0, x.pace - x.done) : 0), 0);
  const finished = due === 0 && newLeft === 0;
  return { t, due, courses, goal, doneN, finished, wrong: wrongItems().length };
}
/* 学习日历：按月显示，每天一格，点某天看当天学了什么；左右箭头或左右滑动切换月份 */
let calYM = '';
const ymAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number), d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };
function calRange() {
  const cur = dayKey().slice(0, 7), ks = [...Object.keys(S().stats), ...Object.keys(S().checkins)].sort();
  return { min: ks.length && ks[0].slice(0, 7) < cur ? ks[0].slice(0, 7) : cur, max: cur };
}
const checkinGoal = () => Math.max(1, Math.min(todayModel().goal, CHECKIN_N));
function monthCal(ym) {
  const today = dayKey(), { min, max } = calRange(); ym = ym && ym >= min && ym <= max ? ym : max;
  const [y, m] = ym.split('-').map(Number), st = S().stats, ck = S().checkins;
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, n = new Date(y, m, 0).getDate();
  let act = 0; const cells = Array.from({ length: lead }, () => '<span></span>');
  for (let d = 1; d <= n; d++) {
    const k = `${ym}-${pad2(d)}`, s = st[k], c = s ? s.n + s.r : 0, l = !c ? 0 : c < 15 ? 1 : c < 40 ? 2 : c < 80 ? 3 : 4; if (c) act++;
    cells.push(k > today ? `<span class="cd fut"><b>${d}</b></span>`
      : `<button class="cd${k === today ? ' today' : ''}" data-day="${k}" data-l="${l}" aria-label="${m}月${d}日${c ? `，学了 ${c} 个` : ''}${ck[k] ? '，已打卡' : ''}"><b>${d}</b>${ck[k] ? '<i class="ckd"></i>' : ''}</button>`);
  }
  const ckGoal = checkinGoal(), M = todayModel();
  const ckHint = ck[today] ? '今日已达标打卡' : `今日 ${Math.min(M.doneN, ckGoal)}/${ckGoal} 项 · 满 ${ckGoal} 项自动打卡`;
  return `<div class="calh"><button class="ibtn" data-cal="-1" aria-label="上个月" ${ym <= min ? 'disabled' : ''}>${ico('back')}</button>
    <div class="grow"><b>${y === Number(today.slice(0, 4)) ? '' : y + '年'}${m}月</b><span>${act ? `学习 ${act} 天` : '没有学习'}</span></div>
    <button class="ibtn" data-cal="1" aria-label="下个月" ${ym >= max ? 'disabled' : ''}>${ico('chev')}</button></div>
  <div class="calw">${['一', '二', '三', '四', '五', '六', '日'].map(w => `<span>${w}</span>`).join('')}</div>
  <div class="calg" data-ym="${ym}">${cells.join('')}</div>
  <div class="cal-leg"><span><i class="cal-sw l"></i>有学习</span><span><i class="cal-sw c"></i>达标打卡</span><span class="grow" style="text-align:right">${ckHint}</span></div>`;
}
function bindCal(box) {
  if (!box) return;
  const show = (dir) => {
    const ym = ymAdd($('.calg', box).dataset.ym, dir), { min, max } = calRange(); if (ym < min || ym > max) return;
    calYM = ym; box.innerHTML = monthCal(ym); Motion.haptic();
    Motion.anim($('.calg', box), [{ opacity: 0, transform: `translateX(${dir * 28}px)` }, { opacity: 1, transform: 'none' }], { duration: 300, easing: Motion.OUT });
  };
  box.addEventListener('click', e => { const b = e.target.closest('[data-cal]'); if (b && !b.disabled) show(+b.dataset.cal); });
  let x0 = null, y0 = 0;
  box.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX > 28 ? t.clientX : null; y0 = t.clientY; }, { passive: true });
  box.addEventListener('touchend', e => { if (x0 == null) return; const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) show(dx < 0 ? 1 : -1); });
}
function planSheet() {
  const body = h(`<div style="display:flex;flex-direction:column;gap:18px"></div>`);
  const stepper = (attr, id, val, unit) => `<div class="pstep"><button ${attr}="${id}" data-d="-1" aria-label="减少">${ico('minus')}</button><input ${attr.replace('step', 'val')}="${id}" inputmode="numeric" value="${val}" aria-label="${unit}"><button ${attr}="${id}" data-d="1" aria-label="增加">${ico('plus')}</button></div>`;
  const draw = () => {
    body.innerHTML = (shownCourses().length ? '' : `<button class="btn soft block" data-newc>${ico('plus')}新建课程</button>`) + shownCourses().map(c => {
      const cp = coursePlan(c.id), st = courseStats(c), days = cp.target ? Math.max(1, daysBetween(dayKey(), cp.target)) : 0, rec = days ? Math.ceil(st.remain / days) : 0;
      return `<div class="group plan-g">
        <div class="rowi"><span class="pdot" style="--c:${c.color}"></span><span class="grow"><div class="t">${esc(c.title)}</div><div class="m">${st.remain ? `剩 ${st.remain}` : '已学完'}</div></span><button class="toggle" role="switch" aria-checked="${cp.on}" data-on="${c.id}" aria-label="学习${esc(c.title)}"></button></div>
        ${cp.on ? `<div class="rowi"><span class="grow t">每天新学</span>${stepper('data-step', c.id, cp.pace, '每天新学')}</div>
        ${c.chapters.length > 1 ? `<button class="rowi" data-rng="${c.id}"><span class="grow t">学习范围</span><span class="r">${esc(rangeLabel(c))}</span>${ico('chev', 'chev')}</button>` : ''}
        <label class="rowi"><span class="grow t">目标日期</span><span class="pdate-w ${cp.target ? '' : 'empty'}"><span class="pdate-lbl" aria-hidden="true">${ico('calendar')}${cp.target ? esc(cp.target.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1年$2月$3日')) : '选择日期'}</span><input class="pdate ${cp.target ? '' : 'empty'}" type="date" data-target="${c.id}" value="${esc(cp.target)}" min="${dayKey()}" aria-label="目标日期"></span>${cp.target ? `<button class="pclr" data-clr="${c.id}" aria-label="清除目标日期">${ico('x')}</button>` : ''}</label>
        ${rec && rec !== cp.pace ? `<div class="rowi prec"><span class="grow m">按目标需要每天 ${rec} 个</span><button class="btn sm soft" data-rec="${c.id}" data-v="${rec}">采用</button></div>` : ''}` : ''}
      </div>`; }).join('') +
      `<div class="group plan-g"><div class="rowi"><span class="grow t">每天复习上限</span>${stepper('data-mstep', 'r', plan().maxReview, '每天复习上限')}</div><div class="rowi"><span class="grow t has-ico">${ico('aim')}每天加练薄弱点</span>${stepper('data-bstep', 'b', plan().boost ?? 3, '每天加练薄弱点')}</div></div>
      <div class="gh" style="margin:2px 4px -10px"><b>首页推送</b></div><div class="group plan-g">${homePushHTML()}</div>`;
    $$('[data-rng]', body).forEach(b => b.onclick = () => rangeSheet(COURSES.get(b.dataset.rng), draw));
    $$('[data-hk]', body).forEach(b => b.onclick = () => { toggleHomePush(b.dataset.hk); draw(); });
    $('[data-newc]', body)?.addEventListener('click', () => { s.close(); newCourseSheet(); });
    $$('[data-on]', body).forEach(b => b.onclick = () => { const cp = coursePlan(b.dataset.on); cp.on = !cp.on; saveState(); draw(); });
    $$('[data-target]', body).forEach(i => {
      i.onclick = () => { try { i.showPicker?.(); } catch {} };
      i.onchange = () => { coursePlan(i.dataset.target).target = i.value; saveState(); draw(); };
    });
    $$('[data-clr]', body).forEach(b => b.onclick = e => { e.preventDefault(); coursePlan(b.dataset.clr).target = ''; saveState(); draw(); });
    $$('[data-val]', body).forEach(i => i.onchange = () => { coursePlan(i.dataset.val).pace = Math.max(0, Math.min(300, parseInt(i.value) || 0)); saveState(); draw(); });
    $$('[data-step]', body).forEach(b => b.onclick = () => { const cp = coursePlan(b.dataset.step); cp.pace = Math.max(0, Math.min(300, cp.pace + +b.dataset.d * (cp.pace >= 20 ? 5 : 1))); saveState(); draw(); });
    $$('[data-rec]', body).forEach(b => b.onclick = () => { coursePlan(b.dataset.rec).pace = +b.dataset.v; saveState(); draw(); });
    $$('[data-mstep]', body).forEach(b => b.onclick = () => { plan().maxReview = Math.max(10, Math.min(2000, plan().maxReview + +b.dataset.d * 50)); saveState(); draw(); });
    $$('[data-mval]', body).forEach(i => i.onchange = () => { plan().maxReview = Math.max(10, parseInt(i.value) || 200); saveState(); draw(); });
    $$('[data-bstep]', body).forEach(b => b.onclick = () => { plan().boost = Math.max(0, Math.min(30, (plan().boost ?? 3) + +b.dataset.d)); saveState(); draw(); });
    $$('[data-bval]', body).forEach(i => i.onchange = () => { plan().boost = Math.max(0, Math.min(30, parseInt(i.value) || 0)); saveState(); draw(); });
  };
  let s; draw();
  const b0 = plan().boost ?? 3; s = sheet('学习计划', body); s.onclose = () => { if ((plan().boost ?? 3) < b0 && Daily.pr) { Daily.pr = null; Feed.params = null; } refresh(); };
}
