/* ============ 状态推导 ============ */
const SEC_LABEL = { todo: '未开始', learning: '学习中', done: '已学完', external: '标记已学', skip: '暂不学', empty: '待生成' };
function secStatus(sec) {
  const o = S().sec[sec.id]; if (o === 'external' || o === 'skip') return o;
  const items = coreItems(sec); if (!items.length) return 'empty';
  const n = items.filter(getSt).length; return n === items.length ? 'done' : n ? 'learning' : 'todo';
}
/* 小节自身的内容（不含举一反三的变式题：变式题在错题本和补弱里练，不影响小节进度） */
const coreItems = sec => secItems(sec).filter(it => it.src !== 'variant');
const learnItems = sec => coreItems(sec).filter(it => !it.pr);
const practiceItems = sec => coreItems(sec).filter(it => it.pr);
function secProg(sec) {
  const kp = secKps(sec), q = secQs(sec).filter(it => it.src !== 'variant'), l = learnItems(sec), pr = practiceItems(sec);
  return { kp: kp.length, kpd: kp.filter(getSt).length, q: q.length, qd: q.filter(getSt).length, l: l.length, ld: l.filter(getSt).length, p: pr.length, pd: pr.filter(getSt).length };
}
/* 复习按知识点排期，不再把每道做过的题堆进待复习队列 */
const isReviewItem = it => !!it && !isQ(it);
function courseStats(c) {
  let items = 0, learned = 0, mastered = 0, due = 0, secs = 0, secDone = 0, remain = 0;
  const recSet = typeof recommendReviewKps === 'function'
    ? new Set(recommendReviewKps({ course: c.id }).map(x => x.kp.id))
    : null;
  const eod = endOfToday();
  for (const sec of courseSecs(c)) {
    const st = secStatus(sec); secs++; if (['done', 'external'].includes(st)) secDone++;
    for (const it of secItems(sec)) {
      items++; const s = getSt(it);
      if (s) {
        learned++;
        if (s.ivl >= 21) mastered++;
        if (isReviewItem(it) && st !== 'skip' && (recSet ? recSet.has(it.id) : s.due <= eod)) due++;
      } else if (['todo', 'learning'].includes(st)) {
        remain++;
        if (isReviewItem(it) && st !== 'skip' && recSet?.has(it.id)) due++;
      }
    }
  }
  const emptySecs = courseSecs(c).filter(s => secStatus(s) === 'empty').length;
  return { items, learned, mastered, due, secs, secDone, remain, emptySecs };
}
function nextSection(c) {
  const cur = SECS.get(S().cur[c.id]);
  if (cur && ['todo', 'learning', 'empty'].includes(secStatus(cur))) return cur;
  return courseSecs(c).find(s => ['learning', 'todo', 'empty'].includes(secStatus(s))) || null;
}
function setSecStatus(sid, to, batch = { n: 0 }) {
  const sec = SECS.get(sid); if (!sec) return;
  const now = Date.now(), per = plan().extPerDay || 25;
  if (to === 'external') {
    for (const it of secItems(sec)) if (isReviewItem(it) && !getSt(it)) { const k = batch.n++; setSt(it, { s: W[2], d: W[4], reps: 0, lapses: 0, last: now, lr: 3, ivl: 1, ext: 1, due: dayStart(now) + (1 + Math.floor(k / per)) * DAY }); }
    S().sec[sid] = 'external';
  } else if (to === 'todo') {
    for (const it of sec.items) { const s = getSt(it); if (s && s.ext && !s.reps) setSt(it, null); }
    delete S().sec[sid];
  } else if (to === 'skip') S().sec[sid] = 'skip';
  else if (to === 'reset') { for (const it of sec.items) setSt(it, null); delete S().sec[sid]; }
  saveSrs(sec.course);
}
function setUpto(sid) {
  const sec = SECS.get(sid); if (!sec) return 0; const c = COURSES.get(sec.course), batch = { n: 0 };
  for (const s of courseSecs(c)) { if (['todo', 'learning'].includes(secStatus(s))) setSecStatus(s.id, 'external', batch); if (s.id === sid) break; }
  return batch.n;
}
function dueItems() {
  if (typeof recommendReviewKps === 'function') return recommendReviewKps().map(x => x.kp);
  const eod = endOfToday(), out = [];
  for (const it of ITEMS.values()) {
    if (!isReviewItem(it) || !visible(it) || S().hiddenCourses[it.course]) continue;
    const sec = SECS.get(it.sec); if (!sec || S().sec[sec.id] === 'skip') continue;
    const s = getSt(it); if (s && s.due <= eod) out.push([s.due, it]);
  }
  return out.sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
/* 题目作答结果回写到关联知识点：答对拉长知识点间隔（避免刚选对又很快复习），答错才把知识点拉回近期复习 */
function syncKpFromQuestion(qIt, ok, now = Date.now(), { reviewKpId = null, snaps = null, grade = null } = {}) {
  if (!qIt || !isQ(qIt)) return { kps: [], primary: null, nextSt: null };
  const targetMap = new Map();
  if (reviewKpId) {
    const rkp = ITEMS.get(reviewKpId);
    if (rkp && isReviewItem(rkp)) targetMap.set(rkp.id, rkp);
  }
  if (typeof questionKps === 'function') {
    for (const k of questionKps(qIt).all) if (isReviewItem(k) && !targetMap.has(k.id)) targetMap.set(k.id, k);
  }
  const kps = [...targetMap.values()];
  if (!kps.length) return { kps: [], primary: null, nextSt: null };
  const eod = endOfToday(), courses = new Set();
  let primarySt = null;
  for (let i = 0; i < kps.length; i++) {
    const kp = kps[i];
    const prev = snaps ? (snaps.get(kp.id) ?? null) : getSt(kp);
    let next;
    if (ok) {
      if (!prev) {
        // 首次通过做题验证就答对：直接按「简单/熟练」排更长间隔，不安排短期重复复习
        next = schedule(null, 4, now);
      } else if (prev.due <= eod + 2 * DAY) {
        // 知识点到期（或临近到期）并答对新题：推进复习周期，且答对无遗忘时至少间隔 7 天，绝不缩短原间隔
        const gUse = grade === 4 || (!prev.lapses && prev.reps >= 1) ? 4 : 3;
        next = schedule(prev, gUse, now);
        const minIvl = !prev.lapses ? 7 : 4;
        if (next.ivl < minIvl) {
          next.ivl = minIvl;
          next.s = Math.max(next.s, minIvl);
          next.due = dayStart(now) + minIvl * DAY;
        }
        if (prev.due > next.due) {
          next.due = prev.due;
          next.ivl = Math.max(next.ivl, prev.ivl || 0);
        }
      } else if (!prev.lapses && (prev.ivl || 0) <= 5) {
        // 刚学完不久又做对了配套题：把默认的短期初学间隔顺延到至少 10 天，且绝不缩短已有排期
        const targetIvl = Math.max(prev.ivl || 0, 10);
        const targetDue = Math.max(prev.due || 0, dayStart(now) + targetIvl * DAY);
        const effIvl = Math.max(targetIvl, Math.round((targetDue - dayStart(now)) / DAY));
        next = { ...prev, last: now, reps: (prev.reps || 0) + 1, lr: 4, ivl: effIvl, s: Math.max(prev.s || 0, 10), due: targetDue };
        delete next.ext;
      } else {
        // 知识点已在更远期排期中：保持原排期不变，避免频繁提前复习
        next = { ...prev };
      }
      if (prev) {
        if ((prev.due || 0) > next.due) next.due = prev.due;
        if ((prev.ivl || 0) > (next.ivl || 0)) next.ivl = prev.ivl;
      }
    } else {
      // 答错了：将该知识点拉回近期复习
      next = schedule(prev, 1, now);
    }
    setSt(kp, next);
    courses.add(kp.course);
    if (i === 0) primarySt = next;
  }
  for (const cid of courses) saveSrs(cid);
  return { kps, primary: kps[0], nextSt: primarySt };
}
function wrongItems() {
  const out = [];
  for (const it of ITEMS.values()) { if (!isQ(it) || !visible(it) || S().hiddenCourses[it.course]) continue; const s = getSt(it); if (s && s.lapses && !s.cl) out.push([s.lr === 1 ? 0 : 1, -s.lapses, it]); } // 知识点卡选「没懂」只重新排期，不进错题本
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
const starItems = () => [...ITEMS.values()].filter(it => S().stars[it.id] && visible(it));
const reviewLeft = () => Math.max(0, plan().maxReview - todayStats().r);
function streak() { const ck = S().checkins; let k = dayKey(), n = 0; if (!ck[k]) k = addDays(k, -1); while (ck[k]) { n++; k = addDays(k, -1); } return n; }
