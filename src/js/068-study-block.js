/* 今日的可选学习安排。用既有学情证据选择任务；预览不写复习状态。 */
const BLOCK_MODES = { study: '系统精学', exam: '考试备考', gaps: '查漏补缺' };
function studyCost(it, kind) {
  const estimate = it.meta?.estimatedMinutes;
  if (kind === 'review') return 1;
  if (Number.isInteger(estimate) && estimate > 0 && estimate <= 1440) return estimate;
  if (isQ(it)) return it.t === 'think' ? 4 : 2;
  return Math.max(2, Math.ceil(plain(it.d || it.q || '').length / 320));
}
function planStudyBlock(minutes, mode, courses, reviews, practice, reviewLimit) {
  const tasks = [], seen = new Set(), remaining = new Map(courses.map(c => [c.id, c.left]));
  let used = 0, reviewed = 0, skippedCycles = false, blockedPrerequisites = false;
  const add = (it, kind, reason) => {
    if (seen.has(it.id)) return false;
    const cost = studyCost(it, kind), isNew = !getSt(it);
    if (used + cost > minutes || (isNew ? !(remaining.get(it.course) > 0) : reviewed >= reviewLimit)) return false;
    seen.add(it.id); used += cost;
    if (isNew) remaining.set(it.course, remaining.get(it.course) - 1);
    else reviewed++;
    tasks.push({ it, kind, reason, cost });
    return true;
  };
  // 已到期优先。其余推荐沿用原有复习模型的证据与排序。
  for (const { kp, profile, due } of reviews) {
    if (due) add(kp, 'review', '已到复习时间');
    else if (profile.recommended) add(kp, 'review', profile.reasons[0] || '建议巩固');
  }
  const reinforce = () => {
    for (const row of practice) {
      if (used >= minutes) break;
      if (row.weak || mode === 'exam') add(row.it, 'practice', row.reason || (row.weak ? '上次答错或正确率较低' : '检验已学知识的应用'));
    }
  };
  if (mode !== 'study') reinforce();
  if (mode !== 'gaps') {
    const queues = [];
    for (const c of courses) {
      if (!remaining.get(c.id)) continue;
      const graph = knowledgeGraph(c.fresh);
      const roots = [...graph.nodes.keys()];
      // 备考时优先重点，依赖链始终在目标之前。
      if (mode === 'exam') roots.sort((a, b) => (graph.nodes.get(b).imp || 0) - (graph.nodes.get(a).imp || 0));
      const { order, cycles } = prerequisiteOrder(graph, roots);
      if (cycles.length) skippedCycles = true;
      queues.push({ graph, order, blocked: c.blocked, pos: 0 });
    }
    // 轮流取各门课程，防止一门长课占满本次所有新学时间。
    while (used < minutes && queues.some(q => q.pos < q.order.length)) {
      for (const queue of queues) {
        const { graph, order } = queue;
        if (queue.pos >= order.length) continue;
        const id = order[queue.pos++], it = graph.nodes.get(id);
        if (queue.blocked?.has(id) || it.unresolved?.requires?.length) { blockedPrerequisites = true; continue; }
        if (graph.requires.get(id).some(k => !seen.has(k))) continue;
        const next = graph.nodes.get(graph.dependents.get(id)[0]);
        const reason = next ? '为「' + next.title + '」打基础' : mode === 'exam' && it.imp >= 2 ? '优先学习重点' : '按课程顺序学习';
        add(it, next ? 'prerequisite' : 'learn', reason);
      }
    }
  }
  if (mode === 'study') reinforce();
  return { tasks, used, skippedCycles, blockedPrerequisites };
}
function studyBlockInput(withPractice, route = null) {
  const cfg = homeCfg(), t = todayStats(), now = Date.now(), today = dayKey(now);
  const scope = route && new Set(route.map(it => it.id));
  const active = activeCourses().filter(c => !route || c.id === route.at(-1)?.course);
  const courses = [], activeIds = new Set(active.map(c => c.id)), practice = [];
  const reviews = [], weakKps = new Set(), limit = reviewLeft();
  if (cfg.review && limit || withPractice && cfg.learn) for (const { kp, profile } of recommendReviewKps({ includeOptional: true, now })) {
    const st = getSt(kp);
    if (!st || !activeIds.has(kp.course) || !inHomeRange(kp) || (scope && !scope.has(kp.id))) continue;
    // 会回忆但应用题仍常出错时，给一次新题练习的机会。
    if (profile.qTotal >= 2 && profile.qAcc < 60) weakKps.add(kp.id);
    if (!cfg.review || !limit || dayKey(st.last || 0) === today) continue;
    const due = st.due != null && st.due <= endOfToday();
    if (due || profile.recommended) reviews.push({ kp, profile, due });
  }
  reviews.sort((a, b) => +b.due - +a.due);
  for (const c of active) {
    const cp = coursePlan(c.id);
    const left = cfg.learn ? Math.max(0, cp.pace - (t.c[c.id] || 0)) : 0;
    const secs = new Set(courseSecs(c).filter(s => secInRange(s) && S().sec[s.id] !== 'skip'));
    const fresh = !left ? [] : route
      ? route.filter(it => it.course === c.id && visible(it) && !getSt(it) && secs.has(SECS.get(it.sec)) && S().sec[it.sec] !== 'external')
      : freshItems(c, Infinity, false);
    // 学习起点之前被跳过的小节也可能是后续内容的前置，仍须在用户允许的范围内。
    const seen = new Set(fresh.map(it => it.id)), blocked = new Set();
    for (const it of fresh) for (const id of cardRefs(it.requires)) {
      if (seen.has(id)) continue;
      const kp = ITEMS.get(id), sec = SECS.get(kp?.sec);
      if (!sec || kp.course !== c.id || kp.t !== 'kp' || !visible(kp) || (scope && !scope.has(id))) { blocked.add(it.id); continue; }
      if (getSt(kp) || S().sec[sec.id] === 'external') continue;
      if (!secs.has(sec)) { blocked.add(it.id); continue; }
      fresh.push(kp); seen.add(id);
    }
    courses.push({ id: c.id, left, fresh, blocked, target: cp.target || '9999-12-31' });
    if (!withPractice) continue;
    for (const sec of secs) for (const it of secQs(sec)) {
      if (it.unk || attOf(it.id).some(r => dayKey(r.t) === today)) continue;
      if (scope && (!it.kps?.length || it.unresolved?.kps?.length || it.kps.some(id => !scope.has(id)))) continue;
      const learned = !!getSt(it);
      if (learned ? !cfg.review : !cfg.learn) continue;
      if (questionStats(it).status === 'weak') { practice.push({ it, weak: true }); continue; }
      if (learned || it.unresolved?.kps?.length || !it.kps?.length) continue;
      const ids = kpsOf(it);
      if (ids.length !== it.kps.length || !ids.every(id => getSt(ITEMS.get(id)))) continue;
      const weak = ids.some(id => weakKps.has(id));
      if (!weak && it.meta?.level && !['L3', 'L4', 'L5'].includes(it.meta.level)) continue;
      practice.push({ it, weak, reason: weak ? '用新题巩固低正确率知识点' : '' });
    }
  }
  courses.sort((a, b) => a.target.localeCompare(b.target));
  practice.sort((a, b) => +b.weak - +a.weak || (b.it.imp || 0) - (a.it.imp || 0));
  return { courses, reviews, practice, limit };
}
function studyBlockSheet(route = null, onStart = null) {
  const saved = plan().block;
  const goal = route?.at(-1);
  let mode = !goal && Object.hasOwn(BLOCK_MODES, saved?.mode) ? saved.mode : 'study';
  const body = h(`<div class="block-plan">
    ${goal ? `<b>目标 · ${esc(goal.title || plain(goal.q).slice(0, 36))}</b>` : ''}
    <div class="seg">${Object.entries(BLOCK_MODES).map(([id, name]) => `<button data-mode="${id}">${name}</button>`).join('')}</div>
    <div class="row"><label class="field grow"><span>本次可用时间（分钟）</span><input class="inp" type="number" value="${Math.max(1, Math.min(240, Number(saved?.minutes) || 20))}" inputmode="numeric" min="1" max="240" id="block-time"></label>
    <label class="row"><input type="checkbox" id="block-qs" ${(saved?.practice ?? homeCfg().practice) ? 'checked' : ''}>加入练习</label></div>
    <div id="block-content"></div><button class="btn pri block" id="block-start">开始学习</button></div>`);
  const sh = sheet('按时间安排学习', body);
  const input = $('#block-time', body), qs = $('#block-qs', body), out = $('#block-content', body), start = $('#block-start', body);
  const source = studyBlockInput(true, route);
  function draw() {
    $$('[data-mode]', body).forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
    const minutes = +input.value;
    start.disabled = true;
    if (!input.validity.valid || !minutes) { out.textContent = '请填写 1–240 分钟的整数'; return; }
    const { tasks, used, skippedCycles, blockedPrerequisites } = planStudyBlock(minutes, mode, source.courses, source.reviews, qs.checked ? source.practice : [], source.limit);
    const labels = { review: '复习', practice: '练习', prerequisite: '补基础', learn: '新学' };
    const empty = goal && !source.courses.length ? '本课程未启用，请先在课程菜单中加入今日任务。' : '当前没有合适的任务，可调整时长、模式或学习计划。';
    out.innerHTML = `<div class="small" role="status">${tasks.length ? `共 ${tasks.length} 项，预计 ${used} 分钟` : empty}</div>
      <div class="group">${tasks.map(({ it, kind, reason, cost }) => `<div class="rowi"><div class="grow"><div class="t">${esc(it.title || plain(it.q).slice(0, 36))}</div><div class="m">${labels[kind]} · ${esc(COURSES.get(it.course).title)} · ${esc(reason)}</div></div><span class="r">${cost} 分</span></div>`).join('')}</div>
      <p class="small">优先复习，遵循学习范围和今日剩余额度。${mode === 'gaps' ? '只安排复习和补弱练习。' : mode === 'exam' ? '优先练习和重点知识。' : '按前置关系安排新知识。'}答错重练可能增加实际用时。${skippedCycles ? '已跳过循环依赖，请检查课程质量。' : ''}${blockedPrerequisites ? '有前置知识缺失或超出学习范围，已暂缓相关新课。' : ''}</p>`;
    start.disabled = !tasks.length;
    start.onclick = () => {
      if (!goal) { plan().block = { mode, minutes, practice: qs.checked }; saveState(); }
      sh.close(); onStart?.();
      go('session', { kind: 'items', ids: tasks.map(x => x.it.id), lab: BLOCK_MODES[mode] });
    };
  }
  $$('[data-mode]', body).forEach(b => b.onclick = () => { mode = b.dataset.mode; draw(); });
  input.oninput = draw; qs.onchange = draw;
  draw();
}
