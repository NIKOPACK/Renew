/* ============ 首页：打开就能往下刷着学（今日学习流） ============ */
/* 今天的内容按计划生成一条信息流：到期复习穿插在新内容之间，新内容按课程计划的每日量、按小节顺序（先讲解后练习）排列。
   刷完后可以继续「再学一节」。原来首页的任务清单、打卡和本周统计收进顶部的「今日」条（点开是弹层）。 */
const Daily = { pr: null, day: '', extra: 0, party: 0, wfeed: null }, TabY = {};
/* 某门课从下一节开始往后的新内容（每节先讲解后练习）；只取首页推荐范围内的章 */
function freshItems(c, max) {
  const out = [], all = courseSecs(c), start = Math.max(0, all.indexOf(homeNextSec(c)));
  for (const sec of all.slice(start)) {
    if (!secInRange(sec)) continue;
    if (!['todo', 'learning'].includes(secStatus(sec))) { if (secStatus(sec) === 'empty') break; continue; }
    for (const it of [...learnItems(sec), ...practiceItems(sec)]) { if (!getSt(it) && visible(it)) out.push(it); if (out.length >= max) return out; }
  }
  return out;
}
function dailyQueue(extra = 0) {
  const M = todayModel(), due = homeCfg().review ? homeDue().slice(0, reviewLeft()) : [];
  const per = M.courses.filter(x => x.sec).map(x => freshItems(x.c, Math.max(0, x.pace - x.done) + extra));
  const fresh = []; // 各课程按 4 个一组轮流，保持同一节内容连贯
  for (let i = 0; per.some(l => l.length > i); i += 4) for (const l of per) fresh.push(...l.slice(i, i + 4));
  const bonus = homeBonus(new Set([...due, ...fresh].map(it => it.id))); // 错题、收藏：每轮穿插一张
  const q = []; let r = 0, n = 0, b = 0;
  while (r < due.length || n < fresh.length || b < bonus.length) { q.push(...due.slice(r, r + 2)); r += 2; q.push(...fresh.slice(n, n + 4)); n += 4; if (b < bonus.length) q.push(bonus[b++]); }
  /* 补弱：从薄弱点挑题，约每 6 张穿插 1 张（首页设成只看卡片、不推新内容也不推复习时不穿插） */
  const H = homeCfg(), pr = dailyPr(), boost = H.learn || H.review ? boostItems((plan().boost ?? 3) - (pr.boost?.size || 0), q.map(it => it.id).concat([...(pr.boost || [])])) : [];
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
  const M = todayModel(), sk = streak(), ck = S().checkins[dayKey()];
  const nGoal = M.courses.reduce((s, x) => s + (x.sec ? Math.max(x.pace, x.done) : x.done), 0), rGoal = M.t.r + M.due;
  const all = nGoal + rGoal, done = M.t.n + M.t.r;
  const H = homeCfg();
  const lab = ['今日任务与统计', H.learn ? `新学 ${M.t.n}/${nGoal}` : '', H.review ? `复习 ${M.t.r}/${rGoal}` : '', `连续打卡 ${sk} 天`].filter(Boolean).join('，'); // 图标和数字读屏读不出，写进按钮名
  return `<div class="dayband"><button class="db-main" id="db-open" aria-label="${lab}">
      ${H.learn ? `<span class="db-k" title="新学">${ico('layers', '', 'fill')}<b class="num">${M.t.n}<small>/${nGoal}</small></b></span>` : ''}
      ${H.review ? `<span class="db-k" title="复习">${ico('review', '', 'fill')}<b class="num">${M.t.r}<small>/${rGoal}</small></b></span>` : ''}
      <span class="db-k fire${sk ? ' lit' : ''}" title="连续打卡">${ico('flame', '', 'fill')}<b class="num">${sk}</b></span>
      ${ico('chev', 'chev')}<span class="db-bar"><i style="width:${all ? Math.min(100, done / all * 100) : done ? 100 : 0}%"></i></span></button>
    ${ck ? `<span class="db-ck on">${ico('check')}已打卡</span>` : ''}</div>`;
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
    if (n) { if (!bg) { bg = document.createElement('span'); bg.className = 'badge num'; rv.append(bg); } bg.textContent = n > 99 ? '99+' : String(n); }
    else bg?.remove();
  }
  const b = $('#view .dayband'); if (!b || Nav.stack[Nav.stack.length - 1]?.view !== 'today') return;
  const prevW = $('.db-bar i', b)?.style.width || '0%', prevT = $$('.db-k b', b).map(x => x.textContent), hadCk = !!$('.db-ck', b);
  b.outerHTML = dayBandHTML();
  const nb = $('#view .dayband'); bindDayband($('#view'));
  const bar = $('.db-bar i', nb);
  if (bar && prevW !== bar.style.width) {
    Motion.anim(bar, [{ width: prevW }, { width: bar.style.width }], { duration: 480, easing: Motion.OUT });
    if (Motion.ok() && parseFloat(bar.style.width) > parseFloat(prevW)) { bar.classList.add('sheen'); setTimeout(() => bar.classList.remove('sheen'), 760); }
  }
  $$('.db-k b', nb).forEach((el, i) => { if (prevT[i] != null && prevT[i] !== el.textContent) Motion.tick(el); });
  if (!hadCk && $('.db-ck', nb)) { Motion.pop($('.db-ck', nb), 1.08); IconFx.play($('.db-k.fire .ic', nb)); }
}
function bindDayband(v) {
  $('#db-open', v).onclick = todaySheet;
}
function checkIn(g) { S().checkins[dayKey()] = 1; logEvent('打卡'); saveState(); toast(`今天的目标完成了，已自动打卡 · 连续 ${streak()} 天`); updateDayband(); if (g !== 1) Motion.confetti(); }

/* ---- 复习页：先看今天要复习什么，再选全部、某门课或某一章 ----
   全部复习受每日上限约束；按课程、按章复习不受上限（主动选的就让学完）。错题本、收藏也在这里，它们同样是复习。
   从今日页右上角进入（推入），复习完返回时重新统计 */
function viewRvhub() {
  const v = $('#view'), due = dueItems(), left = reviewLeft(), n = Math.min(due.length, left), wrong = wrongItems().length, star = starItems().length;
  const by = new Map(); // 课程 → { n, ch: Map(章 → 数量) }
  for (const it of due) { const sec = SECS.get(it.sec), g = by.get(it.course) || { n: 0, ch: new Map() }; g.n++; g.ch.set(sec.chap, (g.ch.get(sec.chap) || 0) + 1); by.set(it.course, g); }
  const mins = k => Math.max(1, Math.round(k * .4));
  const courses = [...by].sort((a, b) => b[1].n - a[1].n).map(([cid, g]) => {
    const c = COURSES.get(cid), chs = [...g.ch].sort((a, b) => b[1] - a[1]);
    return `<div class="rvc"><button class="rowi" data-rvc="${cid}">${courseMark(c)}<span class="grow"><div class="t">${esc(c.title)}</div><div class="m">约 ${mins(g.n)} 分钟</div></span><span class="r num">${g.n}</span>${ico('chev', 'chev')}</button>
      ${chs.length > 1 ? `<div class="rvch">${chs.map(([ch, k]) => `<button class="chip" data-rvch="${ch}">${esc(CHAPS.has(ch) ? chapShort(CHAPS.get(ch)) : '')}<b class="num">${k}</b></button>`).join('')}</div>` : ''}</div>`;
  }).join('');
  v.innerHTML = appbar('复习') + `<div class="wrap wide"><div class="stack rvs">
    <div class="rvh"><div class="grow"><b class="num" data-count>${n}</b><span>${n ? `待复习 · 约 ${mins(n)} 分钟` : due.length ? '今天的复习额度已用完' : '今天没有要复习的'}</span></div>${n ? `<button class="btn pri" data-rvall>${ico('play', '', 'fill')}全部复习</button>` : ''}</div>
    ${courses ? `<div class="gh"><b>课程分类</b>${due.length > n ? `<span>每日上限 ${plan().maxReview}，按课程复习不受限</span>` : ''}</div><div class="group icons">${courses}</div>` : ''}
    <div class="group icons">
      <button class="rowi" data-rvk="wrong"><span class="tico" style="--c:var(--bad)">${tileIco('alert')}</span><span class="grow"><div class="t">错题本</div></span><span class="r num">${wrong}</span>${ico('chev', 'chev')}</button>
      <button class="rowi" data-rvk="star"><span class="tico" style="--c:var(--warn)">${tileIco('star')}</span><span class="grow"><div class="t">收藏</div></span><span class="r num">${star}</span>${ico('chev', 'chev')}</button>
    </div></div></div>`;
  $('[data-back]', v).onclick = back;
  $('.rvs', v).onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-rvall')) openReview('review');
    else if (b.dataset.rvc) openReview('review', { course: b.dataset.rvc });
    else if (b.dataset.rvch) { const ch = CHAPS.get(b.dataset.rvch); openReview('review', { course: ch.course, chap: ch.id, lab: '复习 ' + chapShort(ch) }); }
    else if (b.dataset.rvk === 'wrong') go('wrongbook');
    else if (b.dataset.rvk === 'star') star ? openReview('star') : toast('学习时点卡片右上角「…」→ 收藏');
  };
}
function onboardingCardHTML() {
  if (P().onboarded || Object.values(S().stats).some(x => x && (x.n > 0 || x.r > 0))) return '';
  return `<section class="card onboard" id="onboard" aria-label="新手引导">
    <div class="ob-h"><b>欢迎使用温新</b><button class="ibtn" data-ob-close aria-label="关闭引导">${ico('close')}</button></div>
    <div class="ob-list">
      <div>${ico('lock')}<span><b>纯本地存储</b>：学习记录与笔记仅保存在本机，建议定期在「设置」导出备份</span></div>
      <div>${ico('brain')}<span><b>FSRS 记忆复习</b>：按掌握程度评分排期，可在「设置」开启「主动回忆」先想再看</span></div>
      <div>${ico('spark')}<span><b>自带 Key 用 AI</b>：AI 助手与解析需在「设置 → AI 服务」填入 API Key（仅存本机）</span></div>
    </div>
    <div class="acts"><button class="btn soft sm" data-ob-ai>${ico('gear')}去配置 AI</button><button class="btn pri sm" data-ob-close>知道了，开始学习</button></div>
  </section>`;
}
function bindOnboarding(v) {
  const ob = $('#onboard', v); if (!ob) return;
  const dismiss = () => { P().onboarded = true; savePrefs(); ob.remove(); };
  $$('[data-ob-close]', ob).forEach(b => b.onclick = dismiss);
  $('[data-ob-ai]', ob)?.addEventListener('click', () => { dismiss(); openAiSettings(true); });
}
function viewToday() {
  const v = $('#view'), d = new Date(Date.now() - CUT), pr = dailyPr(), same = Feed.params === pr;
  if (!same) { Feed.params = pr; Feed.queue = dailyQueue(Daily.extra); Feed.posts.clear(); Feed.rendered = 0; Feed.results = new Map(); Feed.resKey = 'daily'; }
  else { const have = new Set(Feed.queue.map(it => it.id)); Feed.queue.push(...dailyQueue(Daily.extra).filter(it => !have.has(it.id))); } // 计划调整、新生成的内容接到后面
  const W = homeSlots(), H = homeCfg(); Daily.wfeed = W.feed;
  v.innerHTML = `<div class="wrap"><header class="lt"><div class="t"><div class="date">${d.getMonth() + 1}月${d.getDate()}日 星期${WEEK[d.getDay()]}</div><h1>今日</h1></div>${(n => `<button class="round rvb${n ? ' has-due' : ''}" id="td-rv" title="复习" aria-label="复习${n ? ` ${n} 个` : ''}">${ico('review')}${n ? `<span class="badge num">${n > 99 ? '99+' : n}</span>` : ''}</button>`)(Math.min(dueItems().length, reviewLeft()))}<button class="round" id="td-plan" title="学习计划" aria-label="学习计划">${ico('target')}</button><button class="round" data-go="settings" title="设置" aria-label="设置">${ico('gear')}</button></header>
  ${dayBandHTML()}
  ${onboardingCardHTML()}
  ${W.top.length ? '<div class="feed home hws" id="hws"></div>' : ''}<div class="feed home" id="feed"></div><div class="sentinel"></div></div>`;
  bindDayband(v); bindOnboarding(v); $('#td-plan').onclick = planSheet;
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
    : h(`<article class="post"><div class="endc">${heroBadge('flag')}<h3>首页没有要推的内容</h3><p>在学习计划里打开「新内容」或「到期复习」</p><div class="acts"><button class="btn pri" data-plan>${ico('target')}学习计划</button></div></div></article>`);
  $('[data-go-lib]', el)?.addEventListener('click', () => go('library', {}, { tab: true })); $('[data-plan]', el)?.addEventListener('click', planSheet);
  return el;
}
/* 今日学习流刷完 */
function dailyEndCard() {
  const M = todayModel(), H = homeCfg();
  if (!Feed.queue.length && !H.learn && !H.review) { const el = h(`<div class="endc slim"><button class="btn ghost sm" data-plan>${ico('target')}学习计划</button></div>`); $('[data-plan]', el).onclick = planSheet; return el; } // 首页只推错题、收藏或笔记
  const el = h(`<article class="post"><div class="endc"></div></article>`), box = $('.endc', el);
  const empty = M.courses.find(x => x.sec && secStatus(x.sec) === 'empty'), more = M.courses.some(x => freshItems(x.c, 1).length);
  box.innerHTML = `${heroBadge('check')}<h3>${Feed.queue.length ? '完成' : '今天没有内容'}</h3>
    <div class="kp3"><div><b>${M.t.n}</b><span>${ico('layers')}新学</span></div><div><b>${M.t.r}</b><span>${ico('review')}复习</span></div><div><b>${M.t.ok + M.t.bad ? Math.round(M.t.ok / (M.t.ok + M.t.bad) * 100) + '%' : '—'}</b><span>${ico('check')}正确率</span></div></div>
    ${empty ? `<div class="group menu" style="margin-bottom:14px"><button data-gen="${empty.sec.id}">${ico('wand')}<span class="grow">${esc(empty.c.title)}：${esc(empty.sec.title)}<small>${ico('wand')}生成内容</small></span></button></div>` : ''}
    ${todayWrongLine()}
    <div class="acts">${more ? `<button class="btn pri" data-more>${ico('plus')}再学一些</button>` : ''}${M.wrong ? `<button class="btn" data-wrong>${ico('alert')}错题 ${M.wrong}</button>` : ''}<button class="btn ghost" data-reflect-day>${ico('edit')}写笔记</button></div>`;
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.gen) genSheet({ sid: b.dataset.gen });
    else if (b.hasAttribute('data-wrong')) openReview('wrong');
    else if (b.hasAttribute('data-more')) {
      Daily.extra += 8; const have = new Set(Feed.queue.map(it => it.id)), add = dailyQueue(Daily.extra).filter(it => !have.has(it.id));
      if (!add.length) return toast('计划内的小节都学完了');
      el.remove(); Feed.queue.push(...add); moreFeed();
    } else if (b.hasAttribute('data-reflect-day')) reflectToday();
    else if (b.hasAttribute('data-tw-var')) variantSheet(todayWrongIds().slice(0, 5));
    else if (b.dataset.twIns) go('insight', { course: b.dataset.twIns });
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
  const s = sheet('今日', `<div class="stat3">
      <div><span class="rb">${ring(nGoal ? M.t.n / nGoal : 0, 46, 3.6, 'var(--accent)')}${ico('layers', '', 'fill')}</span><b>${M.t.n}<small>/${nGoal || 0}</small></b><span>新学</span></div>
      <div><span class="rb">${ring(rGoal ? M.t.r / rGoal : 0, 46, 3.6, 'var(--good)')}${ico('review', '', 'fill')}</span><b>${M.t.r}<small>/${rGoal}</small></b><span>复习</span></div>
      <div><span class="rb">${ring(Math.min(1, sk / 7), 46, 3.6, 'var(--warn)')}${ico('flame', '', 'fill')}</span><b>${sk}<small> 天</small></b><span>连续打卡</span></div></div>
    <div class="gh" style="margin-top:4px"><b>今日任务</b><button class="link" data-plan>计划</button></div><div class="group">${rows.join('')}</div>
    <div class="ckline${ck ? ' on' : ''}">${ck ? `${ico('check')}今日已打卡` : `${ico('calendar')}完成今天的任务后自动打卡 · ${Math.min(M.doneN, ckGoal)}/${ckGoal}`}</div>
    <div class="gh"><b>本周</b><button class="link" data-stats>学习记录</button></div>
    <div class="week">${days.map(x => `<div class="${x.k === today ? 'today' : ''} ${x.future ? 'future' : ''}" ${x.future ? '' : `data-wday="${x.k}" role="button" tabindex="0"`}><span>${WEEK[keyToDate(x.k).getDay()]}</span><span class="d" data-l="${x.l}">${keyToDate(x.k).getDate()}</span><span class="ckm ${x.ck ? 'on' : ''}"></span></div>`).join('')}</div>`);
  s.body.onclick = e => {
    const b = e.target.closest('button,[data-wday]'); if (!b) return;
    const run = f => { s.close(); f(); };
    if (b.dataset.rv) run(() => openReview(b.dataset.rv));
    else if (b.dataset.sec) run(() => startSection(b.dataset.sec));
    else if (b.dataset.course) run(() => go('course', { id: b.dataset.course }));
    else if (b.hasAttribute('data-plan')) run(planSheet);
    else if (b.hasAttribute('data-stats')) run(() => go('review', {}, { tab: true }));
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
