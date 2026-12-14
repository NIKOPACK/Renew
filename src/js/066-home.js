/* ============ 首页：打开就能往下刷着学（今日学习流） ============ */
/* 今天的内容按计划生成一条信息流：到期复习穿插在新内容之间，新内容按课程计划的每日量、按小节顺序（先讲解后练习）排列。
   刷完后可以继续「再学一节」。原来首页的任务清单、打卡和本周统计收进顶部的「今日」条（点开是弹层）。 */
const Daily = { pr: null, day: '', extra: 0, party: 0, wfeed: null }, TabY = {};
/* 某门课从下一节开始往后的新内容：默认只推知识点，保持阅读连贯；若开启「首页穿插题目」则包含练习 */
function freshItems(c, max, includeQ = !!homeCfg().practice) {
  if (max <= 0) return [];
  const out = [], all = courseSecs(c), start = Math.max(0, all.indexOf(homeNextSec(c)));
  for (const sec of all.slice(start)) {
    if (!secInRange(sec)) continue;
    if (!['todo', 'learning'].includes(secStatus(sec))) { if (secStatus(sec) === 'empty') break; continue; }
    const list = includeQ ? [...learnItems(sec), ...practiceItems(sec)] : secKps(sec);
    for (const it of list) { if (!getSt(it) && visible(it)) out.push(it); if (out.length >= max) return out; }
  }
  return out;
}
function dailyQueue(extra = 0) {
  const H = homeCfg(), M = todayModel(), incQ = !!H.practice;
  const dueAll = H.review ? homeDue().slice(0, reviewLeft()) : [];
  const due = incQ ? dueAll : dueAll.filter(it => !isQ(it));
  const per = M.courses.filter(x => x.sec).map(x => freshItems(x.c, Math.max(0, x.pace - x.done) + extra, incQ));
  const fresh = []; // 各课程按 4 个一组轮流，保持同一节内容连贯
  for (let i = 0; per.some(l => l.length > i); i += 4) for (const l of per) fresh.push(...l.slice(i, i + 4));
  const bonus = homeBonus(new Set([...due, ...fresh].map(it => it.id))); // 错题、收藏：仅在用户显式开启时穿插
  const q = []; let r = 0, n = 0, b = 0;
  while (r < due.length || n < fresh.length || b < bonus.length) { q.push(...due.slice(r, r + 2)); r += 2; q.push(...fresh.slice(n, n + 4)); n += 4; if (b < bonus.length) q.push(bonus[b++]); }
  /* 补弱题仅在开启首页穿插题目时注入，避免打断纯知识阅读流 */
  const pr = dailyPr(), boost = incQ && (H.learn || H.review) ? boostItems((plan().boost ?? 3) - (pr.boost?.size || 0), q.map(it => it.id).concat([...(pr.boost || [])])) : [];
  pr.boost ||= new Set(); boost.forEach(it => pr.boost.add(it.id));
  boost.forEach((it, i) => q.splice(Math.min(q.length, (i + 1) * 6 + i), 0, it));
  return q;
}
/* 补弱候选：薄弱点里没做过的变式题优先，其次记忆开始变弱（预测回忆概率 0.6~0.85）的题；今天做过的不再推 */
function boostItems(n, exclude = []) {
  if (n <= 0) return [];
  const out = [], seen = new Set(exclude), today = dayKey(), done = it => attOf(it.id).some(r => dayKey(r.t) === today);
  const score = it => { const s = getSt(it); if (it.src === 'variant' && !s) return 0; if (!s) return 2; const r = attPrior(s); return r != null && r >= .6 && r <= .85 ? 1 : 3; };
  for (const c of activeCourses()) {
    const weak = courseInsight(c).weak, ws = new Set(weak.map(x => x.it ? x.it.sec : x.sec.id));
    const asked = askedRows(c).filter(x => x.n >= 2 && x.m.st !== 'good' && !ws.has(x.sec.id)).map(x => ({ sec: x.sec })); // 问过两次以上、还没掌握
    for (const x of [...weak, ...asked]) {
      const qs = weakItems(x).filter(it => isQ(it) && !it.unk && !seen.has(it.id) && !done(it)).sort((a, b) => score(a) - score(b));
      for (const it of qs.slice(0, 2)) { out.push(it); seen.add(it.id); }
    }
  }
  return out.slice(0, n);
}
const dailyPr = () => { if (!Daily.pr || Daily.day !== dayKey()) { Daily.pr = { kind: 'daily' }; Daily.day = dayKey(); Daily.extra = 0; Daily.party = 0; } return Daily.pr; };

function dayBandHTML() {
  const M = todayModel(), sk = streak(), ck = !!S().checkins[dayKey()];
  const nGoal = M.courses.reduce((s, x) => s + (x.sec ? Math.max(x.pace, x.done) : x.done), 0), rGoal = M.t.r + M.due;
  const all = nGoal + rGoal, done = M.t.n + M.t.r;
  const ratio = all ? Math.min(1, done / all) : done ? 1 : 0;
  const H = homeCfg();
  const showRev = H.review && rGoal > 0;
  const fireCls = ck ? ' lit ck-today' : sk ? ' warm' : '';
  const lab = ['今日任务与统计', H.learn ? `新学 ${M.t.n}/${nGoal}` : '', showRev ? `复习 ${M.t.r}/${rGoal}` : '', `连续打卡 ${sk} 天`, ck ? '今日已达标' : ''].filter(Boolean).join('，');
  return `<div class="dayband"><button class="db-main${ck ? ' is-ck' : ''}" id="db-open" aria-label="${lab}">
      ${H.learn ? `<span class="db-k" data-dbk="new" title="新学">${ico('layers', '', 'fill')}<b class="num">${M.t.n}<small>/${nGoal}</small></b></span>` : ''}
      ${showRev ? `<span class="db-k rev" data-dbk="rev" title="复习">${ico('review', '', 'fill')}<b class="num">${M.t.r}<small>/${rGoal}</small></b></span>` : ''}
      <span class="db-k fire${fireCls}" data-dbk="fire" title="${ck ? '今日已达标 · 连续打卡' : '连续打卡'}"><span class="db-fi">${ico('flame', '', 'fill')}</span><b class="num">${sk}</b></span>
      ${ico('chev', 'chev')}<span class="db-bar"><i data-p="${ratio.toFixed(4)}" style="transform:scaleX(${ratio.toFixed(4)})"></i></span></button></div>`;
}
/* 打卡不用手点：今天的任务做完，或已学满 20 张，就自动打卡（忘了点会断掉连续天数，挫败感很强） */
const CHECKIN_N = 20;
function checkInReady() { const M = todayModel(); return !S().checkins[dayKey()] && M.doneN > 0 && (M.finished || M.doneN >= CHECKIN_N); }
function autoCheckIn(g) { if (!checkInReady()) return false; checkIn(g); return true; }
/* 每评完一张（不论在首页、复习还是小节里学）：够了就自动打卡；首页今天的最后一个内容评完：撒花（答错题时不撒花，免得情绪违和） */
function dailyRated(g) {
  const auto = autoCheckIn(g); if (Feed.params !== Daily.pr) return; updateDayband();
  const left = Feed.queue.filter(it => !Feed.results.has(it.id)).length;
  if (!left && !Daily.party && g !== 1) { Daily.party = 1; if (!auto) setTimeout(() => Motion.confetti(), 300); } // 刚自动打卡时已撒过花
}
function updateDayband() {
  const rv = $('#td-rv');
  if (rv) {
    const n = Math.min(dueItems().length, reviewLeft());
    rv.classList.toggle('has-due', n > 0);
    rv.setAttribute('aria-label', '复习' + (n ? ` ${n} 个` : ''));
    let bg = $('.badge', rv);
    const prevTxt = bg?.textContent || '';
    const nextTxt = n > 99 ? '99+' : String(n);
    if (n) {
      if (!bg) { bg = document.createElement('span'); bg.className = 'badge num'; rv.append(bg); }
      bg.textContent = nextTxt;
      if (prevTxt !== nextTxt) Motion.pop(bg, 1.18);
    } else bg?.remove();
  }
  const b = $('#view .dayband'); if (!b || Nav.stack[Nav.stack.length - 1]?.view !== 'today') return;
  const prevBar = $('.db-bar i', b);
  const prevP = prevBar ? parseFloat(prevBar.dataset.p || '0') : 0;
  const prevT = new Map($$('.db-k', b).map(k => [k.dataset.dbk, $('b', k)?.textContent || '']));
  const hadCk = !!$('.db-k.fire.ck-today', b);
  b.outerHTML = dayBandHTML();
  const nb = $('#view .dayband'); bindDayband($('#view'));
  const bar = $('.db-bar i', nb);
  const nextP = bar ? parseFloat(bar.dataset.p || '0') : 0;
  if (bar && Math.abs(prevP - nextP) > 0.001) {
    Motion.anim(bar, [{ transform: `scaleX(${prevP})` }, { transform: `scaleX(${nextP})` }], { duration: 460, easing: Motion.OUT });
    if (Motion.ok() && nextP > prevP) { bar.classList.add('sheen'); setTimeout(() => bar.classList.remove('sheen'), 720); }
  }
  $$('.db-k', nb).forEach(k => {
    const el = $('b', k), old = prevT.get(k.dataset.dbk);
    if (el && old != null && old !== el.textContent) {
      Motion.tick(el);
      IconFx.play($('.ic', k));
    }
  });
  if (!hadCk && $('.db-k.fire.ck-today', nb)) {
    const fire = $('.db-k.fire', nb), fi = $('.db-fi', fire) || fire;
    Motion.pop(fire, 1.09);
    Motion.burst?.(fi);
    IconFx.play($('.ic', fire));
  }
}
function bindDayband(v) {
  $('#db-open', v).onclick = todaySheet;
}
function checkIn(g) { S().checkins[dayKey()] = 1; logEvent('打卡'); saveState(); toast(`今天的目标完成了，连续 ${streak()} 天`); updateDayband(); if (g !== 1) Motion.confetti(); }

/* ---- 复习页：智能推荐、按日期选择复习、自由复习 ----
   不再使用机械的「几天后到期」排期，而是综合做题正确率、错题错因、耗时与提问记录推荐，同时支持按任意日期/区间与自由策略复习 */
const RV_TABS = [['smart', '智能推荐', 'aim'], ['date', '按日期', 'calendar'], ['free', '自由复习', 'compass']];
const DATE_PRESETS = [['today', '今天'], ['yesterday', '昨天'], ['3d', '近 3 天'], ['7d', '近 7 天'], ['14d', '近 14 天'], ['custom', '指定日期']];
const FREE_MODES = [
  ['smart', '薄弱优先', '错题、低正确率与待检验优先'],
  ['order', '目录顺序', '按章节原有顺序依次梳理'],
  ['random', '随机抽测', '打乱抽取最多 12 个知识点'],
  ['cards', '仅看知识点', '专注回想知识点，不穿插题目'],
];

function freeSecSheet(c, freeMode = 'smart') {
  if (!c) return;
  const modeLab = (FREE_MODES.find(x => x[0] === freeMode) || FREE_MODES[0])[1];
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px"></div>`);
  body.innerHTML = c.chapters.map(ch => {
    const secs = ch.sections.filter(s => secItems(s).length > 0);
    if (!secs.length) return '';
    return `<div><div class="eyebrow" style="margin:6px 2px">${esc(ch.title)}</div><div class="group">${secs.map(sec => {
      const p = secProg(sec);
      return `<button class="rowi" data-fsec="${esc(sec.id)}"><span class="sti" data-s="${secStatus(sec)}">${secStatus(sec) === 'done' ? ico('check') : ''}</span><span class="grow"><div class="t">${esc(sec.title)}</div><div class="m">${p.kp} 个知识点 · ${p.q} 道练习</div></span>${ico('chev', 'chev')}</button>`;
    }).join('')}</div></div>`;
  }).join('') || `<div class="empty">${tileIco('book')}<b>这门课还没有内容</b></div>`;
  const s = sheet(`${c.title} · 选择小节`, body);
  $$('[data-fsec]', body).forEach(b => b.onclick = () => {
    const sec = SECS.get(b.dataset.fsec);
    s.close();
    if (sec) openReview('free-review', { course: c.id, sid: sec.id, freeMode, lab: `${modeLab} · ${sec.title}` });
  });
}

function viewRvhub(params = {}) {
  const v = $('#view'), top = Nav.stack[Nav.stack.length - 1];
  let tab = RV_TABS.some(t => t[0] === params.tab) ? params.tab : 'smart';
  const preset = params.preset || '7d';
  const today = dayKey();
  const customFrom = params.from || addDays(today, -3);
  const customTo = params.to || today;
  const dCourse = params.dCourse && COURSES.has(params.dCourse) ? params.dCourse : '';
  const freeMode = FREE_MODES.some(m => m[0] === params.freeMode) ? params.freeMode : 'smart';
  if (top) top.params = { tab, preset, from: customFrom, to: customTo, dCourse, freeMode };

  const wrong = wrongItems().length, star = starItems().length;
  const allCourses = shownCourses();
  const mins = k => Math.max(1, Math.round(k * .8));

  let tabBody = '';
  if (tab === 'smart') {
    const recs = recommendReviewKps();
    const left = reviewLeft(), n = Math.min(recs.length, left);
    const urgentN = recs.filter(x => x.profile.level === 'urgent').length;
    const by = new Map();
    for (const { kp } of recs) {
      const sec = SECS.get(kp.sec); if (!sec) continue;
      const g = by.get(kp.course) || { n: 0, ch: new Map() };
      g.n++; g.ch.set(sec.chap, (g.ch.get(sec.chap) || 0) + 1); by.set(kp.course, g);
    }
    const courseRows = [...by].sort((a, b) => b[1].n - a[1].n).map(([cid, g]) => {
      const c = COURSES.get(cid), chs = [...g.ch].sort((a, b) => b[1] - a[1]);
      return `<div class="rvc"><button class="rowi" data-rvc="${esc(cid)}">${courseMark(c)}<span class="grow"><div class="t">${esc(c.title)}</div><div class="m">${g.n} 个推荐巩固 · 约 ${mins(g.n)} 分钟</div></span><span class="r num">${g.n}</span>${ico('chev', 'chev')}</button>
        ${chs.length > 1 ? `<div class="rvch">${chs.map(([ch, k]) => `<button class="chip" data-rvch="${esc(ch)}">${esc(CHAPS.has(ch) ? chapShort(CHAPS.get(ch)) : '')}<b class="num">${k}</b></button>`).join('')}</div>` : ''}</div>`;
    }).join('');
    const topKpsHTML = recs.length ? `<div class="gh"><b>优先巩固知识点</b><span>综合多维记录排序</span></div>
      <div class="group">${recs.slice(0, 8).map(({ kp, profile }) => {
        const sec = SECS.get(kp.sec), c = COURSES.get(kp.course);
        const lvl = profile.level === 'urgent' ? '<span class="rv-lvl urg">重点</span>' : '<span class="rv-lvl rec">建议</span>';
        return `<div class="rowi wrow"><button class="grow wr-t" data-rv-kp-info="${esc(kp.id)}"><div class="t">${lvl}${esc(kp.title || plain(kp.q).slice(0, 22) || '知识点')}</div><div class="m">${c && allCourses.length > 1 ? esc(c.title) + ' · ' : ''}${esc(sec?.title || '')}</div>${profile.reasons.length ? `<div class="rv-reasons">${profile.reasons.map(r => `<span>${esc(r)}</span>`).join('')}</div>` : ''}</button><button class="play sm" data-rv-kp-go="${esc(kp.id)}" aria-label="巩固练习：${esc(kp.title || '知识点')}">${ico('play', '', 'fill')}</button></div>`;
      }).join('')}</div>` : '';
    const subTxt = n
      ? `个知识点建议巩固${urgentN ? `（重点 ${urgentN} 个）` : ''} · 参考正确率、错题错因与做题记录`
      : recs.length
        ? `今日推荐额度已满 · 仍可在下方按课程继续巩固 (${recs.length})`
        : '当前已学内容掌握良好 · 可按日期回顾或自由抽测';
    tabBody = `<div class="rvh"><div class="grow"><b class="num" data-count>${n}</b><span>${subTxt}</span></div>${n ? `<button class="btn pri" data-rvall>${ico('play', '', 'fill')}开始复习</button>` : allCourses.length ? `<button class="btn soft" data-go-tab="free">${ico('compass')}自由抽测</button>` : ''}</div>
      ${topKpsHTML}
      ${courseRows ? `<div class="gh"><b>按课程推荐</b>${recs.length > n ? `<span>每日上限 ${plan().maxReview}，按课程不受限</span>` : ''}</div><div class="group icons">${courseRows}</div>` : ''}`;
  } else if (tab === 'date') {
    const range = resolveDateRange(preset, customFrom, customTo);
    const dr = itemsForDateRange({ from: range.from, to: range.to, course: dCourse });
    const rows = studyDateRows({ maxDays: 90, course: dCourse });
    const hasContent = dr.kps.length > 0 || dr.questions.length > 0;
    const rangeDisp = range.from === range.to ? range.from : `${range.from} 至 ${range.to}`;
    tabBody = `<div class="chips">${DATE_PRESETS.map(([k, l]) => `<button class="chip" data-dp="${k}" aria-pressed="${preset === k}">${l}</button>`).join('')}</div>
      ${preset === 'custom' ? `<div class="card rv-dinputs">
        <label class="rv-dinp"><span>起始日期</span><input class="inp" type="date" id="rv-from" value="${esc(range.from)}" max="${today}"></label>
        <label class="rv-dinp"><span>结束日期</span><input class="inp" type="date" id="rv-to" value="${esc(range.to)}" max="${today}"></label>
      </div>` : ''}
      ${allCourses.length > 1 ? `<div class="chips">${[['', '全部课程'], ...allCourses.map(c => [c.id, c.title])].map(([id, t]) => `<button class="chip" data-dc="${esc(id)}" aria-pressed="${dCourse === id}">${id ? `<i class="cdot" style="--c:${COURSES.get(id).color}"></i>` : ''}${esc(t)}</button>`).join('')}</div>` : ''}
      <div class="card rv-dsum">
        <div class="rv-dsum-h"><div><b>${esc(range.label)}</b><span class="num">${esc(rangeDisp)}</span></div>${dr.acc != null ? `<span class="pill ${dr.acc >= 80 ? 'good' : 'warn'}">正确率 ${dr.acc}%</span>` : ''}</div>
        <div class="kp3">
          <div><b class="num">${dr.kps.length}</b><span>涉及知识点</span></div>
          <div><b class="num">${dr.questions.length}</b><span>做过题目</span></div>
          <div><b class="num">${dr.wrongQuestions.length}</b><span>期间错题</span></div>
        </div>
        ${hasContent ? `<div class="rv-dacts">
          <button class="btn pri" data-rv-dr="kp">${ico('play', '', 'fill')}按知识点复习</button>
          ${dr.questions.length ? `<button class="btn soft" data-rv-dr="redo">${ico('repeat')}重练题目 (${dr.questions.length})</button>` : ''}
          ${dr.wrongQuestions.length ? `<button class="btn soft" data-rv-dr="wrong">${ico('alert')}仅练错题 (${dr.wrongQuestions.length})</button>` : ''}
        </div>` : `<div class="rv-dempty">${ico('calendar')}该日期区间暂无学习或做题记录，可在下方点选有记录的日期</div>`}
      </div>
      ${rows.length ? `<div class="gh"><b>有学习记录的日期</b><span>共 ${rows.length} 天</span></div>
        <div class="group">${rows.slice(0, 20).map(row => {
          const secNames = row.secIds.slice(0, 2).map(sid => SECS.get(sid)?.title).filter(Boolean).join('、');
          const meta = [
            row.kps.length ? `${row.kps.length} 个知识点` : '',
            row.questions.length ? `${row.questions.length} 道题` : '',
            row.acc != null ? `正确率 ${row.acc}%` : '',
          ].filter(Boolean).join(' · ');
          return `<div class="rowi wrow"><button class="grow wr-t" data-day-open="${row.day}"><div class="t">${esc(fmtDay(row.day))}<span class="rv-dayk num">${row.day}</span></div><div class="m">${meta || '已学习'}${secNames ? ` · ${esc(secNames)}${row.secIds.length > 2 ? ' 等' : ''}` : ''}</div></button><button class="btn soft sm" data-rv-oneday="${row.day}">${ico('review')}复习</button></div>`;
        }).join('')}</div>` : ''}`;
  } else {
    const curMode = FREE_MODES.find(m => m[0] === freeMode) || FREE_MODES[0];
    const freeCourses = allCourses.filter(c => courseStats(c).items > 0);
    tabBody = `<div class="rv-modes" role="radiogroup" aria-label="自由复习策略">${FREE_MODES.map(([k, l, desc]) => `<button type="button" class="rv-mode" data-fm="${k}" aria-pressed="${freeMode === k}"><b>${l}</b><span>${desc}</span></button>`).join('')}</div>
      ${freeCourses.length ? `<button class="btn pri block" data-free-all>${ico('play', '', 'fill')}全部课程自由复习（${curMode[1]}）</button>
        <div class="gh"><b>选择课程、章节或小节</b><span>不受排期限制，随时巩固</span></div>
        <div class="group icons">${freeCourses.map(c => {
          const st = courseStats(c);
          const chs = c.chapters.filter(ch => ch.sections.some(s => secItems(s).length > 0));
          return `<div class="rvc"><button class="rowi" data-free-c="${esc(c.id)}">${courseMark(c)}<span class="grow"><div class="t">${esc(c.title)}</div><div class="m">已学 ${st.learned}/${st.items} · ${st.secs} 节</div></span>${ico('chev', 'chev')}</button>
            <div class="rvch">${chs.map(ch => `<button class="chip" data-free-ch="${esc(ch.id)}">${esc(chapShort(ch))}</button>`).join('')}<button class="chip rv-pick" data-free-pick="${esc(c.id)}">${ico('list')}选小节</button></div></div>`;
        }).join('')}</div>` : `<div class="card empty-s">${ico('book')}还没有课程内容，先去书架添加或生成课程吧</div>`}`;
  }

  v.innerHTML = appbar('复习') + `<div class="wrap wide"><div class="stack rvs">
    <div class="seg" id="rv-tab">${RV_TABS.map(([k, l, i]) => `<button data-rtab="${k}" aria-pressed="${tab === k}">${ico(i)}${l}</button>`).join('')}</div>
    ${tabBody}
    <div class="group icons">
      <button class="rowi" data-rvk="wrong"><span class="tico" style="--c:var(--bad)">${tileIco('alert')}</span><span class="grow"><div class="t">错题本</div></span><span class="r num">${wrong}</span>${ico('chev', 'chev')}</button>
      <button class="rowi" data-rvk="star"><span class="tico" style="--c:var(--warn)">${tileIco('star')}</span><span class="grow"><div class="t">收藏</div></span><span class="r num">${star}</span>${ico('chev', 'chev')}</button>
    </div></div></div>`;

  const setParams = (patch, fxKind = '', dir = 1) => {
    if (top) top.params = { ...top.params, ...patch };
    Nav.fx = null;
    refresh();
    const nv = $('#view');
    if (!nv || !Motion.ok()) return;
    if (fxKind === 'tab') {
      const blocks = $$('.rvs > :not(#rv-tab)', nv);
      Motion.swap?.(blocks[0] ? [blocks[0]] : [], dir);
      Motion.rise?.(blocks, { y: 6, d: 190, step: 26, max: 130 });
      Motion.count?.(nv);
    } else if (fxKind === 'date') {
      const sum = $('.rv-dsum', nv), inp = $('.rv-dinputs', nv);
      Motion.rise?.([inp, sum].filter(Boolean), { y: 5, d: 180, step: 28 });
      if (sum) $$('.kp3 b', sum).forEach(el => Motion.tick?.(el));
    } else if (fxKind === 'free') {
      const sel = $(`.rv-mode[data-fm="${CSS.escape(patch.freeMode || '')}"]`, nv), cta = $('[data-free-all]', nv);
      if (sel) { Motion.pop?.(sel, 1.03); Motion.seal?.(sel); }
      if (cta) Motion.anim?.(cta, [{ opacity: .72, transform: 'scale(.99)' }, { opacity: 1, transform: 'none' }], { duration: 170, easing: Motion.OUT });
    }
  };
  const tabIdx = k => RV_TABS.findIndex(t => t[0] === k);
  $('[data-back]', v).onclick = back;
  $('#rv-from', v)?.addEventListener('change', e => setParams({ preset: 'custom', from: e.target.value || customFrom }, 'date'));
  $('#rv-to', v)?.addEventListener('change', e => setParams({ preset: 'custom', to: e.target.value || customTo }, 'date'));
  $('.rvs', v).onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.rtab) { if (b.dataset.rtab !== tab) { Motion.haptic?.(); setParams({ tab: b.dataset.rtab }, 'tab', Math.sign(tabIdx(b.dataset.rtab) - tabIdx(tab)) || 1); } }
    else if (b.dataset.goTab) { Motion.haptic?.(); setParams({ tab: b.dataset.goTab }, 'tab', Math.sign(tabIdx(b.dataset.goTab) - tabIdx(tab)) || 1); }
    else if (b.hasAttribute('data-rvall')) openReview('review');
    else if (b.dataset.rvc) openReview('review', { course: b.dataset.rvc });
    else if (b.dataset.rvch) { const ch = CHAPS.get(b.dataset.rvch); if (ch) openReview('review', { course: ch.course, chap: ch.id, lab: '复习 ' + chapShort(ch) }); }
    else if (b.dataset.rvKpInfo) { const kp = ITEMS.get(b.dataset.rvKpInfo); if (kp) kpRecordSheet(kp); }
    else if (b.dataset.rvKpGo) { const kp = ITEMS.get(b.dataset.rvKpGo); if (kp) practiceKp(kp, { isReview: true }); }
    else if (b.dataset.dp) { Motion.haptic?.(); setParams({ preset: b.dataset.dp }, 'date'); }
    else if (b.dataset.dc != null) { Motion.haptic?.(); setParams({ dCourse: b.dataset.dc }, 'date'); }
    else if (b.dataset.rvDr) {
      const range = resolveDateRange(preset, customFrom, customTo);
      const mode = b.dataset.rvDr;
      const lab = mode === 'wrong' ? `${range.label} · 错题` : mode === 'redo' ? `${range.label} · 题目重练` : `复习 · ${range.label}`;
      openReview('date-review', { from: range.from, to: range.to, course: dCourse || undefined, qMode: mode, lab });
    }
    else if (b.dataset.dayOpen) daySheet(b.dataset.dayOpen);
    else if (b.dataset.rvOneday) openReview('date-review', { from: b.dataset.rvOneday, to: b.dataset.rvOneday, course: dCourse || undefined, lab: '复习 ' + fmtDay(b.dataset.rvOneday) });
    else if (b.dataset.fm) { if (b.dataset.fm !== freeMode) { Motion.haptic?.(); setParams({ freeMode: b.dataset.fm }, 'free'); } }
    else if (b.hasAttribute('data-free-all')) {
      const modeLab = (FREE_MODES.find(m => m[0] === freeMode) || FREE_MODES[0])[1];
      openReview('free-review', { freeMode, lab: '自由复习 · ' + modeLab });
    }
    else if (b.dataset.freeC) {
      const modeLab = (FREE_MODES.find(m => m[0] === freeMode) || FREE_MODES[0])[1];
      openReview('free-review', { course: b.dataset.freeC, freeMode, lab: '自由复习 · ' + modeLab });
    }
    else if (b.dataset.freeCh) {
      const ch = CHAPS.get(b.dataset.freeCh);
      const modeLab = (FREE_MODES.find(m => m[0] === freeMode) || FREE_MODES[0])[1];
      if (ch) openReview('free-review', { course: ch.course, chap: ch.id, freeMode, lab: `${modeLab} · ${chapShort(ch)}` });
    }
    else if (b.dataset.freePick) {
      const c = COURSES.get(b.dataset.freePick);
      if (c) freeSecSheet(c, freeMode);
    }
    else if (b.dataset.rvk === 'wrong') go('wrongbook');
    else if (b.dataset.rvk === 'star') star ? openReview('star') : toast('学习时点卡片右上角「…」→ 收藏');
  };
}
function practiceHubSheet() {
  const cs = shownCourses(), act = activeCourses(), pool = act.length ? act : cs;
  const wrongN = wrongItems().length;
  const courseRows = cs.map(c => {
    const qs = courseSecs(c).filter(s => S().sec[s.id] !== 'skip').flatMap(secQs);
    const doneN = qs.filter(q => questionStats(q).done).length;
    return `<button class="rowi" data-pc="${esc(c.id)}">${courseMark(c)}<span class="grow"><div class="t">${esc(c.title)}</div><div class="m">已练 ${doneN}/${qs.length} 题</div></span>${ico('chev', 'chev')}</button>`;
  }).join('');
  const s = sheet('刷题练习', `<div style="display:flex;flex-direction:column;gap:14px">
    <button class="btn pri block" data-pall>${ico('play', '', 'fill')}智能刷题（优先错题与新题）</button>
    ${cs.length ? `<div class="gh" style="margin:2px 0 -6px"><b>按课程练习</b><span>${cs.length} 门</span></div><div class="group icons">${courseRows}</div>` : ''}
    ${wrongN ? `<div class="group icons"><button class="rowi" data-pwrong><span class="tico" style="--c:var(--bad)">${tileIco('alert')}</span><span class="grow"><div class="t">错题本</div></span><span class="r num">${wrongN}</span>${ico('chev', 'chev')}</button></div>` : ''}
  </div>`);
  s.body.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-pall')) { s.close(); practiceCourse(pool); }
    else if (b.dataset.pc) { const c = COURSES.get(b.dataset.pc); s.close(); if (c) practiceCourse(c); }
    else if (b.hasAttribute('data-pwrong')) { s.close(); go('wrongbook'); }
  };
}
function viewToday() {
  const v = $('#view'), d = new Date(Date.now() - CUT), pr = dailyPr(), same = Feed.params === pr;
  if (!same) { Feed.params = pr; Feed.queue = dailyQueue(Daily.extra); Feed.posts.clear(); Feed.rendered = 0; Feed.results = new Map(); Feed.resKey = 'daily'; }
  else { const have = new Set(Feed.queue.map(it => it.id)); Feed.queue.push(...dailyQueue(Daily.extra).filter(it => !have.has(it.id))); } // 计划调整、新生成的内容接到后面
  const W = homeSlots(), H = homeCfg(); Daily.wfeed = W.feed;
  const dueN = Math.min(dueItems().length, reviewLeft());
  v.innerHTML = `<div class="wrap"><header class="lt"><div class="t"><div class="date">${d.getMonth() + 1}月${d.getDate()}日 星期${WEEK[d.getDay()]}</div><h1>今日</h1></div><button class="hact" id="td-prac" aria-label="刷题练习">${ico('pen')}<span>刷题</span></button><button class="hact rvb${dueN ? ' has-due' : ''}" id="td-rv" aria-label="复习${dueN ? ` ${dueN} 个` : ''}">${ico('review')}<span>复习</span>${dueN ? `<span class="badge num">${dueN > 99 ? '99+' : dueN}</span>` : ''}</button><button class="round" id="td-plan" title="学习计划" aria-label="学习计划">${ico('target')}</button><button class="round" data-go="settings" title="设置" aria-label="设置">${ico('gear')}</button></header>
  ${dayBandHTML()}
  ${W.top.length ? '<div class="feed home hws" id="hws"></div>' : ''}<div class="feed home" id="feed"></div><div class="sentinel"></div></div>`;
  bindDayband(v); $('#td-plan').onclick = planSheet;
  $('#td-prac').onclick = practiceHubSheet;
  $('#td-rv').onclick = () => go('rvhub');
  const feed = $('#feed'), top = $('#hws');
  if (top) { W.top.forEach(w => top.append(homeWidgetEl(w))); bindHomeWidgets(top); }
  bindHomeWidgets(feed);
  if (!Feed.queue.length && !W.top.length && !W.feed.length && (!H.learn || !shownCourses().length || !activeCourses().length)) { feed.append(startCard()); return; }
  if (same) { let i = 0; for (const p of Feed.posts.values()) { const el = h(`<article class="post" data-pk="${p.pk}" data-cid="${esc(p.it.course)}"></article>`); el.innerHTML = postHTML(p); feed.append(el); hydrateCourseImgs(el, p.it.course); homeSlotAfter(feed, i++); } }
  else for (; Feed.rendered < Math.min(Feed.queue.length, 5); Feed.rendered++) { feed.append(makePost(Feed.queue[Feed.rendered])); homeSlotAfter(feed, Feed.rendered); }
  syncEndCard();
  Feed.obs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) moreFeed(); }, { rootMargin: '900px' });
  Feed.obs.observe($('.sentinel', v));
  feed.addEventListener('click', onFeedClick);
}
/* 还没有在学的课程；或者学习计划里关掉了新内容 */
function startCard() {
  const H = homeCfg(), el = H.learn
    ? h(`<article class="post"><div class="endc">${heroBadge('book')}<h3>先选一门课程</h3><p>在计划里打开一门课，首页就会按每天的量推送要学和要复习的内容</p><div class="acts"><button class="btn pri" data-go-lib>去选课程</button><button class="btn" data-plan>学习计划</button></div></div></article>`)
    : h(`<article class="post"><div class="endc">${heroBadge('flag')}<h3>首页没有要推的内容</h3><p>在学习计划里打开「新知识」或「复习推荐」</p><div class="acts"><button class="btn pri" data-plan>${ico('target')}学习计划</button></div></div></article>`);
  $('[data-go-lib]', el)?.addEventListener('click', () => go('library', {}, { tab: true })); $('[data-plan]', el)?.addEventListener('click', planSheet);
  return el;
}
/* 判断今日流是否还有可继续加载的内容（未学新知识点、未练巩固题或新一轮巩固） */
function hasMoreDailyContent() {
  const H = homeCfg();
  if (!H.learn && !H.review) return false;
  const cs = activeCourses().length ? activeCourses() : shownCourses();
  return cs.some(c => courseSecs(c).some(sec => secInRange(sec) && secStatus(sec) !== 'skip' && secItems(sec).some(visible)));
}
/* 生成下一批今日学习内容：1) 计划内未学新内容 → 2) 课程里未出现的新练习/卡片 → 3) 最待巩固的新一轮内容 */
function pullNextDailyBatch() {
  const have = new Set(Feed.queue.map(it => it.id));
  Daily.extra += 8;
  let add = dailyQueue(Daily.extra).filter(it => !have.has(it.id));
  let kind = 'fresh';
  const cs = activeCourses().length ? activeCourses() : shownCourses();
  const rankPool = list => list.sort((a, b) => {
    const sa = getSt(a), sb = getSt(b);
    const ra = sa ? (attPrior(sa) ?? 0.5) : -1;
    const rb = sb ? (attPrior(sb) ?? 0.5) : -1;
    return ra - rb || ((sa?.last || 0) - (sb?.last || 0));
  });
  if (!add.length) {
    const unseen = [];
    for (const c of cs) {
      for (const sec of courseSecs(c)) {
        if (!secInRange(sec) || secStatus(sec) === 'skip') continue;
        for (const it of secItems(sec)) if (visible(it) && !have.has(it.id)) unseen.push(it);
      }
    }
    rankPool(unseen);
    add = unseen.slice(0, 5);
    kind = 'practice';
  }
  if (!add.length) {
    const recentIds = new Set(Feed.queue.slice(-4).map(it => it.id));
    const pool = [];
    for (const c of cs) {
      for (const sec of courseSecs(c)) {
        if (!secInRange(sec) || secStatus(sec) === 'skip') continue;
        for (const it of secItems(sec)) if (visible(it) && !recentIds.has(it.id)) pool.push(it);
      }
    }
    rankPool(pool);
    add = pool.slice(0, 4);
    kind = 'reinforce';
  }
  return { add, kind };
}
function loadMoreDaily({ fromPull = false } = {}) {
  const feed = $('#feed'); if (!feed || Feed.params !== Daily.pr) return false;
  const { add, kind } = pullNextDailyBatch();
  if (!add.length) {
    toast('今天的内容已全部学完');
    const pm = $('.pull-more', feed);
    if (pm) { pm.classList.add('done'); pm.innerHTML = '<span>本轮内容已全部学完</span>'; }
    Feed.pullOff?.(); Feed.pullOff = null;
    return false;
  }
  const prevCount = Feed.posts.size;
  dropEnd(feed);
  Feed.queue.push(...add);
  moreFeed();
  const newEls = $$('.post[data-pk]', feed).slice(prevCount);
  if (newEls.length) {
    newEls.forEach(el => { el.classList.remove('rv'); el.classList.add('in'); });
    Motion.rise(newEls, { y: fromPull ? 22 : 12, scale: 0.985, d: 340, step: 42 });
    if (fromPull) {
      const top = Math.max(0, newEls[0].getBoundingClientRect().top + scrollY - 22);
      scrollTo({ top, behavior: Motion.scroll() });
    }
  }
  if (fromPull && kind === 'practice') toast(`已加载 ${add.length} 道巩固练习`);
  else if (fromPull && kind === 'reinforce') toast(`已补充 ${add.length} 个巩固内容`);
  return true;
}
function mountDailyPullMore(feed) {
  if (!feed || Feed.params !== Daily.pr || !$('.endc', feed) || $('.pull-more', feed)) return;
  const H = homeCfg();
  if (!Feed.queue.length && !H.learn && !H.review) return;
  if (!hasMoreDailyContent()) {
    feed.append(h('<div class="pull-more done"><span>本轮内容已全部学完</span></div>'));
    return;
  }
  const pm = h(`<div class="pull-more" role="status" aria-live="polite">
    <span class="pm-orb" aria-hidden="true">
      <svg class="pm-ring" viewBox="0 0 28 28" fill="none">
        <circle class="pm-bg" cx="14" cy="14" r="11" stroke-width="2"/>
        <circle class="pm-arc" cx="14" cy="14" r="11" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <span class="pm-ico">${ico('down')}</span>
      <span class="pm-spin"><span class="spin"></span></span>
    </span>
    <span class="pm-txt">继续下拉，加载新内容</span>
  </div>`);
  feed.append(pm);
  Feed.pullOff?.();
  Feed.pullOff = attachBottomPull({
    target: feed,
    indicator: pm,
    canPull: () => Feed.params === Daily.pr && sessionCompleted() && hasMoreDailyContent(),
    onTrigger: () => { loadMoreDaily({ fromPull: true }); },
  });
}
/* 今日学习流刷完 */
function dailyEndCard() {
  const M = todayModel(), H = homeCfg();
  if (!Feed.queue.length && !H.learn && !H.review) { const el = h(`<div class="endc slim"><button class="btn ghost sm" data-plan>${ico('target')}学习计划</button></div>`); $('[data-plan]', el).onclick = planSheet; return el; } // 首页只推错题、收藏或笔记
  const el = h(`<article class="post"><div class="endc"></div></article>`), box = $('.endc', el);
  const empty = M.courses.find(x => x.sec && secStatus(x.sec) === 'empty'), more = hasMoreDailyContent();
  box.innerHTML = `${heroBadge('check')}<h3>${Feed.queue.length ? '完成' : '今天没有内容'}</h3>
    <div class="kp3"><div><b>${M.t.n}</b><span>${ico('layers')}新学</span></div><div><b>${M.t.r}</b><span>${ico('review')}复习</span></div><div><b>${M.t.ok + M.t.bad ? Math.round(M.t.ok / (M.t.ok + M.t.bad) * 100) + '%' : '—'}</b><span>${ico('check')}正确率</span></div></div>
    ${empty ? `<div class="group menu" style="margin-bottom:14px"><button data-gen="${empty.sec.id}">${ico('wand')}<span class="grow">${esc(empty.c.title)}：${esc(empty.sec.title)}<small>${ico('wand')}生成内容</small></span></button></div>` : ''}
    ${todayWrongLine()}
    <div class="acts">${more ? `<button class="btn pri" data-more>${ico('plus')}再学一些</button>` : ''}${M.wrong ? `<button class="btn" data-wrong>${ico('alert')}错题 ${M.wrong}</button>` : ''}<button class="btn ghost" data-reflect-day>${ico('edit')}写笔记</button></div>`;
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.gen) genSheet({ sid: b.dataset.gen });
    else if (b.hasAttribute('data-wrong')) openReview('wrong');
    else if (b.hasAttribute('data-more')) loadMoreDaily();
    else if (b.hasAttribute('data-reflect-day')) reflectToday();
    else if (b.hasAttribute('data-tw-var')) variantSheet(todayWrongIds().slice(0, 5));
    else if (b.dataset.twIns) go('review', { tab: 'status', course: b.dataset.twIns, sort: 'pct' }, { tab: true });
  };
  return el;
}
/* 「今日」弹层：原首页的任务清单、打卡、本周 */
function todaySheet() {
  const M = todayModel(), ck = S().checkins[dayKey()], sk = streak(), ckGoal = checkinGoal();
  const nGoal = M.courses.reduce((s, x) => s + (x.sec ? Math.max(x.pace, x.done) : x.done), 0), rGoal = M.t.r + M.due;
  const task = (done, title, sub, attrs, right = '') => `<button class="rowi ${done ? 'done' : ''}" ${attrs}><span class="chk ${done ? 'on' : ''}">${ico('check')}</span><span class="grow"><div class="t">${title}</div>${sub ? `<div class="m">${sub}</div>` : ''}</span>${right}${ico('chev', 'chev')}</button>`;
  const rows = [task(M.due === 0, '复习', '', 'data-rv="review"', M.due ? `<span class="r num">${M.due}</span>` : '')];
  const left = c => { const t = coursePlan(c.id).target, n = t ? daysBetween(dayKey(), t) : null; return n == null || n < 0 ? '' : ` · ${n ? `距目标 ${n} 天` : '今天是目标日'}`; };
  for (const x of M.courses) rows.push(x.sec ? task(x.done >= x.pace, esc(x.c.title), esc(x.sec.title) + left(x.c), `data-sec="${x.sec.id}"`, `<span class="r num">${x.done}/${x.pace}</span>`) : task(true, esc(x.c.title), '', `data-course="${x.c.id}"`));
  if (M.wrong) rows.push(task(false, '错题', '', 'data-rv="wrong"', `<span class="r num">${M.wrong}</span>`));
  const days = [], today = dayKey(); let k0 = today; while ((keyToDate(k0).getDay() + 6) % 7 !== 0) k0 = addDays(k0, -1);
  for (let i = 0; i < 7; i++) { const k = addDays(k0, i), s = S().stats[k], n = s ? s.n + s.r : 0; days.push({ k, n, l: !n ? 0 : n < 15 ? 1 : n < 40 ? 2 : 3, ck: !!S().checkins[k], future: k > today }); }
  const ckCaption = ck ? '今日已计入连续天数' : `完成 ${Math.min(M.doneN, ckGoal)}/${ckGoal} 项自动计入连续天数`;
  const s = sheet('今日', `<div class="stat3">
      <div><span class="rb">${ring(nGoal ? M.t.n / nGoal : 0, 46, 3.6, 'var(--accent)')}${ico('layers', '', 'fill')}</span><b>${M.t.n}<small>/${nGoal || 0}</small></b><span>新学</span></div>
      <div><span class="rb">${ring(rGoal ? M.t.r / rGoal : 0, 46, 3.6, 'var(--good)')}${ico('review', '', 'fill')}</span><b>${M.t.r}<small>/${rGoal}</small></b><span>复习</span></div>
      <div><span class="rb">${ring(Math.min(1, sk / 7), 46, 3.6, 'var(--warn)')}${ico('flame', '', 'fill')}</span><b>${sk}<small> 天</small></b><span>连续打卡</span></div></div>
    <div class="gh" style="margin-top:4px"><b>今日任务</b><button class="link" data-plan>计划</button></div><div class="group">${rows.join('')}</div>
    <button class="btn soft block" data-study-block>${ico('clock')}按时间安排学习</button>
    <div class="gh"><b>本周</b><button class="link" data-stats>学习记录</button></div>
    <div class="week">${days.map(x => `<div class="${x.k === today ? 'today' : ''} ${x.future ? 'future' : ''}" ${x.future ? '' : `data-wday="${x.k}" role="button" tabindex="0"`}><span>${WEEK[keyToDate(x.k).getDay()]}</span><span class="d" data-l="${x.l}">${keyToDate(x.k).getDate()}</span><span class="ckm ${x.ck ? 'on' : ''}"></span></div>`).join('')}</div>
    <div class="ck-sub">${esc(ckCaption)}</div>`);
  Motion.rise?.([...$$('.group .rowi', s.body), ...$$('.week > div', s.body)], { y: 5, d: 190, step: 20, max: 140 });
  if (sk > 0) IconFx.play?.($('.stat3 [data-icon="flame"]', s.body));
  s.body.onclick = e => {
    const b = e.target.closest('button,[data-wday]'); if (!b) return;
    const run = f => { s.close(); f(); };
    if (b.dataset.rv) run(() => openReview(b.dataset.rv));
    else if (b.dataset.sec) run(() => startSection(b.dataset.sec));
    else if (b.dataset.course) run(() => go('course', { id: b.dataset.course }));
    else if (b.hasAttribute('data-study-block')) run(studyBlockSheet);
    else if (b.hasAttribute('data-plan')) run(planSheet);
    else if (b.hasAttribute('data-stats')) run(() => go('review', { tab: 'records' }, { tab: true }));
    else if (b.dataset.wday) run(() => daySheet(b.dataset.wday));
  };
}
/* 结束卡：今天错在哪——最常见的错因和最弱的一个小节 */
function todayWrongIds() { const k = dayKey(); return [...new Set(attAll().filter(r => r.id && r.ok === false && dayKey(r.t) === k && ITEMS.has(r.id)).map(r => r.id))]; }
function todayWrongLine() {
  const ids = todayWrongIds(); if (!ids.length) return '';
  const cnt = {}; for (const id of ids) { const z = lastWrong(id)?.cause; if (z && CAUSE[z]) cnt[z] = (cnt[z] || 0) + 1; }
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  const secs = [...new Set(ids.map(id => ITEMS.get(id).sec))].map(id => SECS.get(id)).map(s => ({ s, m: secMastery(s) })).sort((a, b) => (a.m.p ?? 1) - (b.m.p ?? 1));
  const w = secs[0];
  return `<div class="tw">${ico('x')}<b class="num">${ids.length}</b>${top ? `<span>${ico(CAUSE[top[0]].i)}${CAUSE[top[0]].l}<b class="num">${top[1]}</b></span>` : ''}${w ? `<button class="tw-s" data-tw-ins="${w.s.course}"><span class="mtag"><i style="background:${M_COLOR[w.m.st]}"></i>${esc(w.s.title)}</span>${ico('chev', 'chev')}</button>` : ''}${AI.ok ? `<button class="btn soft sm" data-tw-var>${ico('repeat')}变式练习</button>` : ''}</div>`;
}
