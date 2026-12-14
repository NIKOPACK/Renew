/* ============ 学情模型：本机统计，不用大模型 ============ */
/* 掌握度：取题目「当天第一次作答」，按时间衰减加权（半衰期 30 天），用 Beta 分布估计答对概率并给出 80% 区间。
   自评的作答（问答、填空、思考题）按半权计入；知识点卡只计入记忆，不计入掌握度。
   一道题关联了知识点（it.kps）时计入对应知识点，否则只计入所在小节。小节总是汇总本节所有题目。 */
const MASTERY = { half: 30, minN: 3, weakHi: .6, goodLo: .75, goodMem: .85, z: .1 };
const M_LABEL = { good: '已掌握', mid: '巩固中', weak: '薄弱', none: '数据不足' };
/* 掌握状态的颜色：单独的一组主题变量（--mg / --mm / --mw），三色两两之间对红绿色盲也可区分（已用配色校验脚本检查浅色、深色、护眼三套） */
const M_COLOR = { good: 'var(--mg)', mid: 'var(--mm)', weak: 'var(--mw)', none: 'var(--fill)' };

/* --- Beta 分布分位数（正则化不完全 Beta 函数 + 二分） --- */
function lnGamma(x) {
  const c = [76.18009172947146, -86.50532032941678, 24.01409824083091, -1.231739572450155, .1208650973866179e-2, -.5395239384953e-5];
  let y = x, t = x + 5.5; t -= (x + .5) * Math.log(t); let s = 1.000000000190015;
  for (const v of c) s += v / ++y;
  return -t + Math.log(2.5066282746310007 * s / x);
}
function betaCF(a, b, x) {
  const EPS = 3e-12, FP = 1e-300; let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
  if (Math.abs(d) < FP) d = FP; d = 1 / d; let hh = d;
  for (let m = 1; m <= 200; m++) {
    const m2 = 2 * m; let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FP) d = FP; c = 1 + aa / c; if (Math.abs(c) < FP) c = FP; d = 1 / d; hh *= d * c;
    aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FP) d = FP; c = 1 + aa / c; if (Math.abs(c) < FP) c = FP; d = 1 / d;
    const del = d * c; hh *= del; if (Math.abs(del - 1) < EPS) break;
  }
  return hh;
}
function betaCdf(x, a, b, lbeta = lnGamma(a + b) - lnGamma(a) - lnGamma(b)) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lbeta + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betaCF(a, b, x) / a : 1 - bt * betaCF(b, a, 1 - x) / b;
}
function betaQ(p, a, b) {
  const lb = lnGamma(a + b) - lnGamma(a) - lnGamma(b);
  let lo = 0, hi = 1;
  for (let i = 0; i < 36; i++) { const m = (lo + hi) / 2; betaCdf(m, a, b, lb) < p ? lo = m : hi = m; }
  return (lo + hi) / 2;
}

/* --- 证据汇总 & 知识点↔题目关联 --- */
const kpsOf = it => (it?.kps || []).filter(id => { const k = ITEMS.get(id); return k && k.t === 'kp' && (!it.course || it.course === k.course) && visible(k); });
function kpTitleTokens(title) {
  const s = String(title || '').replace(/^\d+(?:\.\d+)*\s*/, '').trim();
  if (!s) return [];
  const raw = s.split(/[\s,，、；;：:（）()【】\[\]《》"'“”‘’/\-—·]+|[与和及的]/g).map(x => x.trim().toLowerCase()).filter(x => x.length >= 2);
  const full = s.toLowerCase();
  if (full.length >= 2 && !raw.includes(full)) raw.unshift(full);
  return [...new Set(raw)];
}
const itemSearchText = it => `${it.title || ''} ${it.q || ''} ${(it.o || []).join(' ')} ${it.x || ''}`.toLowerCase();
function inferKpIdsForQ(qIt, sec) {
  // 指定过目标却找不到它时，等待作者修复，避免把作答结果归给同节的其他知识点。
  if (qIt.unresolved?.kps?.length || qIt.kps?.length) return [];
  const kps = secKps(sec);
  if (!kps.length) return [];
  if (kps.length === 1) return [kps[0].id];
  const scored = new Map(kps.map(k => [k.id, 0]));
  if (!qIt.pr) {
    const list = secItems(sec), qi = list.indexOf(qIt);
    for (let i = qi - 1; i >= 0; i--) {
      if (list[i].t === 'kp') { scored.set(list[i].id, (scored.get(list[i].id) || 0) + 10); break; }
    }
  }
  const hay = itemSearchText(qIt);
  for (const k of kps) {
    let sc = 0;
    for (const tok of kpTitleTokens(k.title)) if (hay.includes(tok)) sc += tok.length >= 4 ? 3 : 2;
    if (sc) scored.set(k.id, (scored.get(k.id) || 0) + sc);
  }
  const ranked = [...scored.entries()].filter(([, sc]) => sc > 0).sort((a, b) => b[1] - a[1]);
  return ranked.length ? ranked.slice(0, 2).map(([id]) => id) : [];
}
function questionKps(qIt) {
  if (!qIt || !isQ(qIt)) return { explicit: [], inferred: [], all: [], isInferred: false };
  const explicit = kpsOf(qIt).map(id => ITEMS.get(id)).filter(Boolean);
  if (explicit.length) return { explicit, inferred: [], all: explicit, isInferred: false };
  const sec = SECS.get(qIt.sec); if (!sec) return { explicit: [], inferred: [], all: [], isInferred: false };
  const inferred = inferKpIdsForQ(qIt, sec).map(id => ITEMS.get(id)).filter(Boolean);
  return { explicit: [], inferred, all: inferred, isInferred: inferred.length > 0 };
}
function kpQuestions(kpIt) {
  if (!kpIt || kpIt.t !== 'kp' || !visible(kpIt)) return { explicit: [], inferred: [], all: [], isInferred: false };
  const explicit = [];
  for (const it of ITEMS.values()) {
    if (it.course === kpIt.course && isQ(it) && visible(it) && kpsOf(it).includes(kpIt.id)) explicit.push(it);
  }
  explicit.sort((a, b) => (a.sec === kpIt.sec ? 0 : 1) - (b.sec === kpIt.sec ? 0 : 1));
  const sec = SECS.get(kpIt.sec);
  const seen = new Set(explicit.map(q => q.id));
  const inferred = sec
    ? secQs(sec).filter(q => !seen.has(q.id) && !kpsOf(q).length && inferKpIdsForQ(q, sec).includes(kpIt.id))
    : [];
  const all = [...explicit, ...inferred];
  return { explicit, inferred, all, isInferred: explicit.length === 0 && inferred.length > 0 };
}
function orderPracticeQs(list) {
  const rank = q => {
    const s = getSt(q);
    if (!s) return q.src === 'variant' ? 0 : 1;
    if (s.lapses && !s.cl) return 2;
    if (q.src === 'variant') return 3;
    return s.lr === 1 ? 4 : 5;
  };
  return [...list].sort((a, b) => rank(a) - rank(b));
}
/* 单题作答统计：做过/未做、历史正确率、是否已高正确率熟练（复习时可跳过，把机会留给新题与错题） */
function questionStats(qIt) {
  if (!qIt) return { total: 0, ok: 0, acc: null, done: false, highAcc: false, lastOk: null, status: 'new' };
  const list = attOf(qIt.id).filter(r => r.ok !== undefined);
  const total = list.length;
  if (!total) return { total: 0, ok: 0, acc: null, done: false, highAcc: false, lastOk: null, status: 'new' };
  const ok = list.filter(r => r.ok).length;
  const acc = Math.round(ok / total * 100);
  const lastOk = !!list[list.length - 1].ok;
  const highAcc = total >= 2 && acc >= 85 && lastOk;
  const status = !lastOk || acc < 60 ? 'weak' : highAcc ? 'mastered' : 'ok';
  return { total, ok, acc, done: true, highAcc, lastOk, status };
}
/* 知识点自适应组题：固定核心锚定题 + 题库加权随机抽题，兼顾多题型轮换，复习时自动避开高正确率熟练题 */
function selectKpPractice(kpIt, { mode = 'learn', limit = 4, exclude = null, rand = Math.random } = {}) {
  if (!kpIt) return { items: [], anchorIds: [], randomIds: [], skippedHighAcc: 0, poolSize: 0, mode };
  const isReview = mode === 'review';
  const excl = new Set(exclude || []);
  const linked = kpQuestions(kpIt).all.filter(q => !excl.has(q.id));
  const sec = SECS.get(kpIt.sec);
  const seen = new Set(linked.map(q => q.id));
  const secExtra = sec ? secQs(sec).filter(q => !seen.has(q.id) && !excl.has(q.id)) : [];
  secExtra.forEach(q => seen.add(q.id));
  const ch = sec && CHAPS.get(sec.chap);
  const chapExtra = [];
  if (ch && linked.length + secExtra.length < limit + 2) {
    for (const s of ch.sections) {
      if (s.id === sec.id || S().sec[s.id] === 'skip') continue;
      for (const q of secQs(s)) if (!seen.has(q.id) && !excl.has(q.id)) { seen.add(q.id); chapExtra.push(q); }
    }
  }
  const allPool = [...linked, ...secExtra, ...chapExtra];
  if (!allPool.length) return { items: [], anchorIds: [], randomIds: [], skippedHighAcc: 0, poolSize: 0, mode };

  const statsMap = new Map(allPool.map(q => [q.id, questionStats(q)]));
  const isCore = new Set(linked.map(q => q.id));
  const highAccCount = allPool.filter(q => statsMap.get(q.id).highAcc).length;

  // 1) 固定核心题（1~2 道）：优先保留未做或薄弱的关联题；复习时跳过高正确率熟练题，把位置留给新题/错题
  const target = Math.min(limit, allPool.length);
  const anchorQuota = target <= 2 ? 1 : Math.min(2, linked.length);
  const anchorRank = q => {
    const st = statsMap.get(q.id);
    if (st.status === 'weak') return 0;
    if (st.status === 'new') return 1;
    if (st.status === 'ok') return 2;
    return 3; // mastered
  };
  const anchorPool = [...linked].sort((a, b) => anchorRank(a) - anchorRank(b));
  const picked = [];
  const pickedIds = new Set();
  const pickedTypes = new Set();
  for (const q of anchorPool) {
    if (picked.length >= anchorQuota) break;
    const st = statsMap.get(q.id);
    if (isReview && st.highAcc && allPool.some(x => !statsMap.get(x.id).highAcc && !pickedIds.has(x.id))) continue;
    picked.push(q);
    pickedIds.add(q.id);
    pickedTypes.add(q.t);
  }
  const anchorIds = picked.map(q => q.id);

  // 2) 从关联题库与同节/同章题库加权随机抽取剩余题目：薄弱 > 未做新题 > 普通已做 > 高正确率熟练题，并奖励未出现过的题型
  const baseWeight = q => {
    const st = statsMap.get(q.id);
    const coreMul = isCore.has(q.id) ? 2.2 : secExtra.includes(q) ? 1.15 : 0.7;
    let w = st.status === 'weak' ? 6 : st.status === 'new' ? (isReview ? 5.5 : 4.5) : st.status === 'ok' ? 2.5 : (isReview ? 0.15 : 0.6);
    if (q.src === 'variant') w *= 1.3;
    return w * coreMul;
  };
  const remaining = allPool.filter(q => !pickedIds.has(q.id));
  const nonMasteredLeft = () => remaining.some(q => !statsMap.get(q.id).highAcc);
  while (picked.length < target && remaining.length) {
    const skipHigh = isReview && nonMasteredLeft();
    const cands = skipHigh ? remaining.filter(q => !statsMap.get(q.id).highAcc) : remaining;
    if (!cands.length) break;
    const weights = cands.map(q => baseWeight(q) * (pickedTypes.has(q.t) ? 1 : 2.1));
    const totalW = weights.reduce((a, b) => a + b, 0);
    let r = Math.min(0.999999, Math.max(0, rand())) * totalW;
    let idx = cands.length - 1;
    for (let i = 0; i < cands.length; i++) {
      r -= weights[i];
      if (r <= 0) { idx = i; break; }
    }
    const chosen = cands[idx];
    picked.push(chosen);
    pickedIds.add(chosen.id);
    pickedTypes.add(chosen.t);
    const rmIdx = remaining.indexOf(chosen);
    if (rmIdx >= 0) remaining.splice(rmIdx, 1);
  }
  const randomIds = picked.slice(anchorIds.length).map(q => q.id);
  const skippedHighAcc = isReview
    ? allPool.filter(q => statsMap.get(q.id).highAcc && !pickedIds.has(q.id)).length
    : 0;
  return { items: picked, anchorIds, randomIds, skippedHighAcc, poolSize: allPool.length, highAccCount, mode };
}
/* 复习知识点时优先挑一道「没做过的新题」来检验；没有新题时按薄弱 > 最久未做 > 高正确率依次降级 */
function pickReviewQuestionForKp(kpIt, usedIds = new Set(), rand = Math.random) {
  if (!kpIt || kpIt.t !== 'kp') return null;
  const cands = kpQuestions(kpIt).all.filter(q => !q.unk && !usedIds.has(q.id));
  if (!cands.length) return null;
  const scored = cands.map(q => {
    const qs = questionStats(q);
    const hist = attOf(q.id);
    const lastT = hist.length ? hist[hist.length - 1].t : 0;
    // 0: 未做新题（最优先）; 1: 薄弱/做错过; 2: 普通做过; 3: 高正确率熟练题（最后兜底）
    const tier = !qs.done ? 0 : qs.status === 'weak' ? 1 : !qs.highAcc ? 2 : 3;
    return { q, qs, tier, lastT, tie: rand() };
  });
  const bestTier = Math.min(...scored.map(x => x.tier));
  const top = scored.filter(x => x.tier === bestTier);
  if (bestTier === 0) {
    // 新题里优先变式或随机打散，增加复习新鲜感
    top.sort((a, b) => (b.q.src === 'variant' ? 1 : 0) - (a.q.src === 'variant' ? 1 : 0) || a.tie - b.tie);
  } else {
    // 做过的题优先挑最久没做过的
    top.sort((a, b) => a.lastT - b.lastT || a.tie - b.tie);
  }
  const chosen = top[0];
  return { q: chosen.q, isFresh: !chosen.qs.done, tier: chosen.tier, poolSize: cands.length };
}
/* 将待复习知识点列表转为复习队列：每个知识点尽量配一道新题检验，无题则回退到知识点卡本身 */
function buildKpReviewQueue(dueKps, { rand = Math.random } = {}) {
  const recallOn = typeof P === 'function' && P()?.recall === true;
  const items = [], reviewKpMap = new Map(), usedQIds = new Set();
  for (const kp of dueKps || []) {
    if (!kp) continue;
    if (kp.t === 'kp' && !recallOn && getSt(kp)?.lr !== 1) {
      const pick = pickReviewQuestionForKp(kp, usedQIds, rand);
      if (pick) {
        usedQIds.add(pick.q.id);
        reviewKpMap.set(pick.q.id, { kpId: kp.id, isFresh: pick.isFresh });
        items.push(pick.q);
        continue;
      }
    }
    items.push(kp);
  }
  return { items, reviewKpMap };
}
/* 课程 / 跨课程智能刷题：优先错题与未做新题，自动避开高正确率熟练题，并兼顾多题型轮换 */
function selectCoursePractice(courses, { limit = 8, exclude = null, rand = Math.random } = {}) {
  const list = Array.isArray(courses) ? courses : courses ? [courses] : [];
  const excl = new Set(exclude || []);
  const allPool = [];
  for (const c of list) {
    for (const sec of courseSecs(c)) {
      if (S().sec[sec.id] === 'skip') continue;
      for (const q of secQs(sec)) if (!excl.has(q.id)) allPool.push(q);
    }
  }
  if (!allPool.length) return { items: [], skippedHighAcc: 0, poolSize: 0 };
  const statsMap = new Map(allPool.map(q => [q.id, questionStats(q)]));
  const picked = [], pickedIds = new Set(), pickedTypes = new Set();
  const remaining = [...allPool];
  const target = Math.min(limit, allPool.length);
  const weightOf = q => {
    const st = statsMap.get(q.id);
    let w = st.status === 'weak' ? 6.5 : st.status === 'new' ? 5 : st.status === 'ok' ? 2.5 : 0.2;
    if (q.src === 'variant') w *= 1.25;
    return w * (pickedTypes.has(q.t) ? 1 : 2);
  };
  while (picked.length < target && remaining.length) {
    const hasFresh = remaining.some(q => !statsMap.get(q.id).highAcc);
    const cands = hasFresh ? remaining.filter(q => !statsMap.get(q.id).highAcc) : remaining;
    const weights = cands.map(weightOf);
    const totalW = weights.reduce((a, b) => a + b, 0);
    let r = Math.min(0.999999, Math.max(0, rand())) * totalW;
    let idx = cands.length - 1;
    for (let i = 0; i < cands.length; i++) {
      r -= weights[i];
      if (r <= 0) { idx = i; break; }
    }
    const chosen = cands[idx];
    picked.push(chosen);
    pickedIds.add(chosen.id);
    pickedTypes.add(chosen.t);
    const rmIdx = remaining.indexOf(chosen);
    if (rmIdx >= 0) remaining.splice(rmIdx, 1);
  }
  const skippedHighAcc = allPool.filter(q => statsMap.get(q.id).highAcc && !pickedIds.has(q.id)).length;
  return { items: picked, skippedHighAcc, poolSize: allPool.length };
}
function relatedQuestions(qIt, limit = 8) {
  if (!qIt || !isQ(qIt)) return { items: [], kps: [], hasVariants: false, scope: 'kp' };
  const { all: kps } = questionKps(qIt);
  const seen = new Set([qIt.id]), vars = [], pool = [];
  for (const it of ITEMS.values()) {
    if (it.of === qIt.id && visible(it) && !seen.has(it.id)) { seen.add(it.id); vars.push(it); }
  }
  for (const kp of kps) {
    for (const q of kpQuestions(kp).all) {
      if (!seen.has(q.id)) { seen.add(q.id); pool.push(q); }
    }
  }
  if (vars.length || pool.length) {
    return { items: [...orderPracticeQs(vars), ...orderPracticeQs(pool)].slice(0, limit), kps, hasVariants: vars.length > 0, scope: 'kp' };
  }
  const sec = SECS.get(qIt.sec);
  const fallback = sec ? orderPracticeQs(secQs(sec).filter(q => !seen.has(q.id))).slice(0, limit) : [];
  return { items: fallback, kps, hasVariants: false, scope: 'section' };
}
function newEv() { return { a: 1, b: 1, n: 0, raw: 0, ok: 0, last: 0, recent: [] }; }
function addEv(e, ok, w, t, k = 0) {
  if (w <= 0) return;
  if (ok) e.a += w; else e.b += w;
  e.n += w;
  if (k > 0) { e.raw += k; if (ok) e.ok += k; }
  e.last = Math.max(e.last, t);
}
/* 单次题目作答的心理测量学证据权重：校正猜测概率（判断题 vs 多选/填空）、提示依赖、极速盲猜、变式迁移与错因认知深度 */
function attemptEvidenceWeight(it, r, medMs = 0) {
  let w = 1;
  if (r.self) {
    w = 0.55;
    if (r.ok && it?.t === 'think' && r.hint > 0) {
      const ratio = Math.min(1, r.hint / Math.max(1, it.st?.length || 2));
      w *= Math.max(0.35, 1 - 0.5 * ratio);
    }
  } else if (it?.t === 'tf') {
    w = r.ok ? 0.72 : 1.05;
  } else if (it?.t === 'multi' || it?.t === 'cloze') {
    w = r.ok ? 1.12 : 1.0;
  }
  if (it?.src === 'variant' || r.m === 'variant' || r.m === 'paper' || it?.src === 'import') {
    w *= 1.12;
  }
  if (r.ok) {
    if (!r.self && r.ms > 0 && r.ms < 1200 && (it?.q?.length || 0) > 16) w *= 0.6;
    else if (medMs > 0 && r.ms > medMs * 2.5) w *= 0.86;
  } else {
    if (r.cause === 'slip') w *= 0.72;
    else if (r.cause === 'concept' || r.cause === 'method') w *= 1.18;
  }
  return w;
}
/* 一次性算出所有小节与知识点的证据（含推断关联题与同日重做边际递减权重）；作答记录或题目变更时缓存失效 */
function evidenceCacheSig() {
  const s = S();
  const hid = s?.hidden ? Object.keys(s.hidden).sort().join(',') : '';
  const hidC = s?.hiddenCourses ? Object.keys(s.hiddenCourses).sort().join(',') : '';
  return `${ITEMS.size}|${hid}|${hidC}`;
}
function evidence() {
  const list = attAll(), now = Date.now(), sig = evidenceCacheSig();
  if (Att.ev && Att.ev.len === list.length && Att.ev.ver === Att.ver && Att.ev.sig === sig && now - Att.ev.at < 6e4) return Att.ev;
  const sec = new Map(), kp = new Map(), get = (m, k) => m.get(k) || (m.set(k, newEv()), m.get(k));
  const qKpCache = new Map();
  const medMap = buildTypeMedianMap();
  const sameDayRetry = new Map(), seenFirst = new Set();
  const resolveQTargets = qIt => {
    let hit = qKpCache.get(qIt.id);
    if (hit) return hit;
    const exp = kpsOf(qIt);
    if (exp.length) hit = { ids: exp, mul: 1 };
    else {
      const secObj = SECS.get(qIt.sec);
      const inf = secObj ? inferKpIdsForQ(qIt, secObj).filter(id => { const k = ITEMS.get(id); return k && k.t === 'kp' && visible(k); }) : [];
      hit = { ids: inf, mul: 0.85 };
    }
    qKpCache.set(qIt.id, hit);
    return hit;
  };
  for (const r of list) {
    if (r.ok === undefined) continue;
    const it = r.id ? ITEMS.get(r.id) : null;
    if (r.id && (!it || !visible(it) || S().hiddenCourses?.[it.course])) continue;
    const sid = it ? it.sec : r.s; if (!SECS.has(sid)) continue;
    let dayMul = 1, rawCount = r.k || 1;
    const dk = r.id ? `${r.id}:${dayKey(r.t)}` : '';
    const isEffFirst = r.id ? (!!r.first && !seenFirst.has(dk)) : !!r.first;
    if (r.id && isEffFirst) seenFirst.add(dk);
    if (!isEffFirst) {
      if (!r.id) continue;
      const retryIdx = (sameDayRetry.get(dk) || 0) + 1;
      sameDayRetry.set(dk, retryIdx);
      dayMul = retryIdx === 1 ? 0.35 : retryIdx === 2 ? 0.15 : 0;
      if (dayMul <= 0) continue;
      rawCount = 0;
    }
    const decay = Math.pow(.5, Math.max(0, now - r.t) / DAY / MASTERY.half);
    const qual = attemptEvidenceWeight(it, r, it ? (medMap.get(it.t) || 0) : 0);
    const base = qual * dayMul * decay, k = r.k || 1;
    addEv(get(sec, sid), r.ok, base * k, r.t, rawCount);
    if (it && isQ(it)) {
      const { ids, mul } = resolveQTargets(it);
      for (const id of ids) addEv(get(kp, id), r.ok, (base * mul) / ids.length, r.t, rawCount ? 1 : 0);
    }
  }
  Att.ev = { len: list.length, ver: Att.ver, items: ITEMS.size, sig, at: now, sec, kp };
  return Att.ev;
}
/* 记忆强度：当前回忆概率的平均值（只算学过的卡） */
function memOf(items) {
  const now = Date.now(), rs = items.map(getSt).filter(s => s && s.last && s.s).map(s => retr(Math.max(0, (now - s.last) / DAY), s.s));
  return rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
}
function judge(e, mem) {
  if (!e || e.n < MASTERY.minN) return { st: 'none', p: e ? e.a / (e.a + e.b) : null, lo: null, hi: null, n: e?.n || 0, raw: e?.raw || 0, ok: e?.ok || 0, mem, last: e?.last || 0 };
  const p = e.a / (e.a + e.b), lo = betaQ(MASTERY.z, e.a, e.b), hi = betaQ(1 - MASTERY.z, e.a, e.b);
  const st = hi < MASTERY.weakHi ? 'weak' : lo >= MASTERY.goodLo && (mem == null || mem >= MASTERY.goodMem) ? 'good' : 'mid';
  return { st, p, lo, hi, n: e.n, raw: e.raw, ok: e.ok, mem, last: e.last };
}
function secMastery(sec) { return judge(evidence().sec.get(sec.id), memOf(secItems(sec))); }
function kpMastery(it) {
  const linked = kpQuestions(it).all;
  return judge(evidence().kp.get(it.id), memOf([it, ...linked]));
}
/* 一门课的学情：每个小节、有证据的知识点、薄弱列表、错因分布 */
function courseInsight(c) {
  const secs = courseSecs(c).filter(s => S().sec[s.id] !== 'skip'), rows = [], kps = [], cnt = { good: 0, mid: 0, weak: 0, none: 0 };
  for (const s of secs) {
    const items = secItems(s); if (!items.length) continue;
    const learned = items.some(getSt) || evidence().sec.has(s.id); if (!learned) continue;
    const m = secMastery(s); rows.push({ sec: s, ...m }); cnt[m.st]++;
    for (const k of secKps(s)) if (evidence().kp.has(k.id)) kps.push({ it: k, ...kpMastery(k) });
  }
  const weakK = kps.filter(x => x.st === 'weak'), weakSecWithKp = new Set(weakK.map(x => x.it.sec));
  const weakList = [...weakK, ...rows.filter(x => x.st === 'weak' && !weakSecWithKp.has(x.sec.id))];
  const scores = new Map(weakList.map(x => [x, pfaNext(c.id, x.it ? x.it.sec : x.sec.id) ?? x.p])); // PFA 检验更准时按它排序
  const weak = weakList.sort((a, b) => scores.get(a) - scores.get(b));
  return { c, rows, kps, cnt, weak, causes: causeCounts(c.id), n: attAll().filter(r => r.c === c.id && r.ok !== undefined).reduce((s, r) => s + (r.k || 1), 0) };
}
/* 错因分布：每道题只取最近一次答错的错因（规则推荐的也算，但单独计数） */
function causeCounts(cid) {
  const out = Object.fromEntries(CAUSES.map(([k]) => [k, { me: 0, all: 0, ids: [] }])), seen = new Set(), list = attAll();
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i]; if (!r.id || r.ok !== false || seen.has(r.id) || (cid && r.c !== cid)) continue;
    const it = ITEMS.get(r.id); if (!it || !visible(it)) continue;
    const st = getSt(it); if (!st?.lapses || st.cl) continue; // 已移出错题本的不算
    seen.add(r.id); if (!r.cause || !CAUSE[r.cause]) continue;
    const o = out[r.cause]; o.all++; if (r.by !== 'rule') o.me++; o.ids.push(r.id);
  }
  return out;
}
/* 近 N 周每周的正确率（第一次作答） */
function weeklyAcc(cid, weeks = 8) {
  const now = dayStart(), out = [];
  for (let i = weeks - 1; i >= 0; i--) out.push({ from: now - (i + 1) * 7 * DAY + DAY, to: now - i * 7 * DAY + DAY, ok: 0, n: 0 });
  for (const r of attAll()) { if (r.ok === undefined || !r.first || (cid && r.c !== cid)) continue; const w = out.find(x => r.t >= x.from && r.t < x.to); if (w) { const k = r.k || 1; w.n += k; if (r.ok) w.ok += k; } }
  return out;
}
/* FSRS 预测准确度：用作答前存下的回忆概率 r 和实际结果（评分 > 1 视为记得）对比 */
function calibration(cid) {
  const xs = attAll().filter(r => r.r != null && r.first && (!cid || r.c === cid)), bins = Array.from({ length: 5 }, (_, i) => ({ lo: .5 + i * .1, n: 0, pred: 0, act: 0 }));
  let ll = 0, base = 0; const mean = xs.length ? xs.reduce((s, r) => s + (r.g > 1 ? 1 : 0), 0) / xs.length : 0;
  const clip = p => Math.min(1 - 1e-4, Math.max(1e-4, p));
  for (const r of xs) {
    const y = r.g > 1 ? 1 : 0, p = clip(r.r);
    ll -= y * Math.log(p) + (1 - y) * Math.log(1 - p); base -= y * Math.log(clip(mean)) + (1 - y) * Math.log(1 - clip(mean));
    const b = bins[Math.max(0, Math.min(4, Math.floor((r.r - .5) / .1)))]; b.n++; b.pred += r.r; b.act += y;
  }
  return { n: xs.length, ll: xs.length ? ll / xs.length : null, base: xs.length ? base / xs.length : null, bins: bins.map(b => ({ ...b, pred: b.n ? b.pred / b.n : null, act: b.n ? b.act / b.n : null })) };
}
/* ============ 客观学情证据记录（站内学习与练习 · 作业/试卷识别 · AI 问答诊断；不支持手动标注） ============ */
const KP_LEVEL_PCT = { zero: 0, low: 36, mid: 72, high: 92 };
const KP_LEVEL_LABEL = { zero: '0%', low: '薄弱', mid: '基本掌握', high: '熟练' };

function getKpMeta(kpItOrId) {
  const id = typeof kpItOrId === 'string' ? kpItOrId : kpItOrId?.id;
  if (!id) return null;
  const meta = S().kpMeta?.[id];
  return meta && typeof meta === 'object' ? meta : null;
}

/**
 * 记录/更新某个知识点的客观学情证据（仅接受 AI 诊断评估、作业/试卷识别或站内客观交互，拒绝手动标注）
 * @param {any} kpItOrId
 * @param {{ src?: 'ai'|'upload'|'app'|string, level?: 'zero'|'low'|'mid'|'high'|'clear'|string, pct?: number, conf?: number, tag?: string, note?: string, ok?: boolean, total?: number, right?: number, t?: number, log?: boolean }} [opts]
 */
function recordKpStatus(kpItOrId, opts = {}) {
  const id = typeof kpItOrId === 'string' ? kpItOrId : kpItOrId?.id;
  if (!id) return null;
  const { src, level, pct, tag, note, ok, total, right, t = Date.now(), log = true } = opts;
  if (!src || src === 'manual' || (src !== 'ai' && src !== 'upload' && src !== 'app')) return null;
  const store = (S().kpMeta ||= {});
  const cur = (store[id] ||= {});
  const prevLevel = cur.level, prevTag = cur.tag || '', prevNote = cur.note || '';

  if (level === 'clear') {
    delete cur.level;
    delete cur.pct;
    delete cur.by;
    delete cur.tag;
    cur.at = t;
  } else if (level && Object.prototype.hasOwnProperty.call(KP_LEVEL_PCT, level)) {
    cur.level = level;
    cur.pct = typeof pct === 'number' && Number.isFinite(pct)
      ? Math.max(0, Math.min(100, Math.round(pct)))
      : KP_LEVEL_PCT[level];
    cur.by = src;
    cur.at = t;
  } else if (typeof pct === 'number' && Number.isFinite(pct)) {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    cur.pct = p;
    cur.level = p === 0 ? 'zero' : p < 50 ? 'low' : p < 80 ? 'mid' : 'high';
    cur.by = src;
    cur.at = t;
  }

  if (tag !== undefined) {
    const cleanTag = String(tag || '').trim().slice(0, 20);
    if (cleanTag) cur.tag = cleanTag;
    else delete cur.tag;
    cur.at = Math.max(cur.at || 0, t);
  }
  if (note !== undefined) {
    const cleanNote = String(note || '').trim().slice(0, 140);
    if (cleanNote) cur.note = cleanNote;
    else delete cur.note;
    cur.at = Math.max(cur.at || 0, t);
  }

  if (typeof opts.conf === 'number' && Number.isFinite(opts.conf)) {
    cur.conf = Math.max(0, Math.min(1, +opts.conf.toFixed(2)));
  }
  const changed = cur.level !== prevLevel || (cur.tag || '') !== prevTag || (cur.note || '') !== prevNote || total > 0 || typeof ok === 'boolean';
  if (log !== false && changed && level !== 'clear') {
    const prevLogs = (Array.isArray(cur.logs) ? cur.logs : []).filter(l => l && l.src !== 'manual');
    const coalesceDup = prevLogs[0] && prevLogs[0].src === src && prevLogs[0].level === cur.level && Math.abs(t - (prevLogs[0].t || 0)) < 30e3 && !(total > 0);
    const entry = {
      t,
      src,
      ...(cur.level ? { level: cur.level, pct: cur.pct } : {}),
      ...(cur.tag ? { tag: cur.tag } : {}),
      ...((note !== undefined || coalesceDup) && cur.note ? { note: cur.note } : {}),
      ...(typeof ok === 'boolean' ? { ok } : {}),
      ...(total > 0 ? { total: Math.round(total), right: Math.round(right ?? (ok ? total : 0)) } : {}),
    };
    cur.logs = coalesceDup ? [entry, ...prevLogs.slice(1)] : [entry, ...prevLogs].slice(0, 25);
  }

  Att.ver++;
  Att.ev = null;
  saveState();
  return cur;
}

function kpAskRecords(kpIt) {
  if (!kpIt || typeof askLive !== 'function') return [];
  const sec = SECS.get(kpIt.sec);
  const onlyKpInSec = !!(sec && secKps(sec).length === 1);
  const out = [];
  for (const r of askLive()) {
    const hit = (r.kps || []).includes(kpIt.id) || (onlyKpInSec && !(r.kps && r.kps.length) && r.s === kpIt.sec);
    if (hit) out.push(r);
  }
  return out;
}

function kpRelatedMaterials(kpIt) {
  if (!kpIt || typeof MATS === 'undefined' || !MATS || typeof MATS.values !== 'function') return [];
  return [...MATS.values()].filter(m => m && m.course === kpIt.course);
}

function kpEvidenceSources(kpIt) {
  const empty = { manual: false, ai: false, upload: false, app: false, primary: '', labels: [], paperTotal: 0, paperOk: 0, appQTotal: 0, appStudyTotal: 0, askCount: 0, matCount: 0 };
  if (!kpIt || kpIt.t !== 'kp') return empty;
  const meta = getKpMeta(kpIt.id);
  const isObjMeta = meta?.by === 'ai' || meta?.by === 'upload';
  const logs = (Array.isArray(meta?.logs) ? meta.logs : []).filter(l => l && (l.src === 'ai' || l.src === 'upload'));
  const st = getSt(kpIt);
  const activeSt = st && (!st.ext || (st.reps || 0) > 0) ? st : null;

  let appStudyTotal = 0, appQTotal = 0, paperTotal = 0, paperOk = 0;
  let lastAppAt = activeSt ? (activeSt.last || 0) : 0;
  let lastUploadAt = 0;
  let lastAiAt = 0;

  for (const r of attOf(kpIt.id)) {
    if (!r.g && r.ok === undefined) continue;
    if (r.m === 'paper') {
      paperTotal++;
      if (r.ok || (r.g != null && r.g > 1)) paperOk++;
      lastUploadAt = Math.max(lastUploadAt, r.t || 0);
    } else {
      appStudyTotal++;
      lastAppAt = Math.max(lastAppAt, r.t || 0);
    }
  }
  for (const q of kpQuestions(kpIt).all) {
    const isImportedQ = q.src === 'import';
    for (const r of attOf(q.id)) {
      if (r.ok === undefined && !r.g) continue;
      const ok = r.ok !== undefined ? !!r.ok : r.g > 1;
      if (r.m === 'paper' || isImportedQ) {
        paperTotal++;
        if (ok) paperOk++;
        lastUploadAt = Math.max(lastUploadAt, r.t || 0);
      } else {
        appQTotal++;
        lastAppAt = Math.max(lastAppAt, r.t || 0);
      }
    }
  }

  const asks = kpAskRecords(kpIt);
  for (const a of asks) lastAiAt = Math.max(lastAiAt, a.t || 0);
  for (const l of logs) {
    if (l.src === 'ai' && l.level !== 'zero') lastAiAt = Math.max(lastAiAt, l.t || 0);
    else if (l.src === 'upload' && l.level !== 'zero') lastUploadAt = Math.max(lastUploadAt, l.t || 0);
  }
  if (isObjMeta && meta?.at && meta.level && meta.level !== 'zero') {
    if (meta.by === 'ai') lastAiAt = Math.max(lastAiAt, meta.at);
    else if (meta.by === 'upload') lastUploadAt = Math.max(lastUploadAt, meta.at);
  }

  const mats = kpRelatedMaterials(kpIt);
  const ai = lastAiAt > 0;
  const upload = lastUploadAt > 0;
  const app = appStudyTotal > 0 || appQTotal > 0 || !!activeSt;

  if (isObjMeta && meta?.level === 'zero' && (meta.at || 0) >= Math.max(lastAppAt, lastUploadAt, lastAiAt)) {
    return { ...empty, matCount: mats.length };
  }

  const pairs = [
    { key: 'ai', active: ai, at: lastAiAt, label: logs.some(l => l.src === 'ai') || (isObjMeta && meta?.by === 'ai') ? 'AI 诊断' : `AI 答疑 ${asks.length} 次` },
    { key: 'upload', active: upload, at: lastUploadAt, label: paperTotal > 0 ? `作业识别 ${paperOk}/${paperTotal} 对` : '作业识别' },
    { key: 'app', active: app, at: lastAppAt, label: appQTotal > 0 ? `站内练习 ${appQTotal} 次` : '卡片学习' },
  ].filter(x => x.active).sort((a, b) => b.at - a.at);

  const primary = isObjMeta && meta?.level && meta.level !== 'zero' && (meta.at || 0) >= (pairs[0]?.at || 0)
    ? meta.by
    : (pairs[0]?.key || '');

  return {
    manual: false, ai, upload, app,
    primary,
    labels: pairs.map(x => x.label),
    paperTotal, paperOk, appQTotal, appStudyTotal,
    askCount: asks.length,
    matCount: mats.length,
  };
}

/* 小节页知识点圆点：与 kpProgress 统一融合结果保持语义一致 */
function kpDot(it) {
  const prog = kpProgress(it);
  if (prog.pct <= 0 || prog.tone === 'zero') return '';
  const hasObjMeta = !!(prog.meta?.level && prog.meta.level !== 'zero');
  if (evidence().kp.has(it.id) || hasObjMeta) {
    return prog.tone === 'high' ? 'm-good' : prog.tone === 'low' ? 'm-weak' : 'm-mid';
  }
  if (prog.st?.lr === 1) return 'm-weak';
  const r = memOf([it]);
  return r != null && r < .7 ? 'm-fade' : 'h';
}
/* 知识点学习情况百分比（0~100%）：基于作答后验、FSRS 记忆保留率与时间衰减 AI 虚拟样本的统一贝叶斯融合 */
function kpProgress(it) {
  const now = Date.now();
  const srcs = kpEvidenceSources(it);
  const rawSt = getSt(it);
  const st = rawSt && (!rawSt.ext || (rawSt.reps || 0) > 0) ? rawSt : null;
  const m = kpMastery(it), hasEv = evidence().kp.has(it.id);
  const rawMeta = getKpMeta(it?.id);
  const meta = (rawMeta?.by === 'ai' || rawMeta?.by === 'upload') ? rawMeta : null;
  let autoScore = 0, lastAutoAt = Math.max(st?.last || 0, m?.last || 0);
  if (st || hasEv) {
    let memScore = 0, curRetr = 0.85;
    if (st) {
      if (st.lr === 1) { memScore = .15; curRetr = .45; }
      else {
        curRetr = memOf([it]) ?? .85;
        const mat = Math.min(1, Math.log1p(Math.max(0, st.ivl || 0)) / Math.log1p(21));
        memScore = (.38 + .62 * mat) * Math.max(.4, curRetr);
      }
    }
    if (hasEv && m.p != null) {
      if (st) {
        const evRaw = evidence().kp.get(it.id);
        const wOk = Math.max(0, (evRaw?.a ?? 1) - 1), wBad = Math.max(0, (evRaw?.b ?? 1) - 1);
        const priorN = 1.6;
        let evScore = (priorN * memScore + wOk) / (priorN + wOk + wBad);
        if (curRetr < 0.78 && now - (m.last || 0) > DAY) evScore *= (0.76 + 0.24 * curRetr);
        autoScore = .68 * evScore + .32 * memScore;
      } else {
        const conf = Math.min(1, m.n / MASTERY.minN);
        autoScore = m.p * (.55 + .45 * conf);
      }
      if (st?.lr === 1 && (st.last || 0) >= (m.last || 0)) autoScore = Math.min(autoScore, .38);
    } else {
      autoScore = memScore;
    }
  }
  const asks = kpAskRecords(it);
  let lastAskAt = 0;
  for (const a of asks) lastAskAt = Math.max(lastAskAt, a.t || 0);

  let score = autoScore;
  const metaAt = meta?.at || 0;
  // 拍照录题已通过 attPaper 写入精确题目证据（srcs.paperTotal > 0），避免在 kpMeta 上重复计分
  const isDupUploadMeta = meta?.by === 'upload' && srcs.paperTotal > 0 && hasEv;
  if (meta?.level === 'zero' && metaAt >= Math.max(lastAutoAt, lastAskAt)) {
    score = 0;
  } else if (!isDupUploadMeta && meta?.level && meta.level !== 'zero') {
    const ageDays = Math.max(0, (now - (metaAt || now)) / DAY);
    const metaDecay = Math.pow(0.5, ageDays / 45);
    const rawPct = typeof meta.pct === 'number' ? meta.pct : (KP_LEVEL_PCT[meta.level] ?? 72);
    const metaBase = Math.max(0, Math.min(1, rawPct / 100));
    const decayedMetaScore = metaBase * (0.55 + 0.45 * metaDecay);
    const qN = hasEv ? (m.n || 0) : 0;
    const stN = st ? Math.min(2.0, 0.65 + 0.45 * Math.log1p(st.reps || 1)) : 0;
    const autoN = qN + (hasEv ? 0.35 * stN : stN);
    if (autoN <= 0) {
      score = decayedMetaScore;
    } else {
      const metaConf = typeof meta.conf === 'number' ? Math.max(0.4, Math.min(1, meta.conf)) : 0.85;
      const recencyMul = metaAt >= lastAutoAt ? 1.25 : 0.6;
      const metaN = 2.4 * metaConf * Math.pow(0.5, ageDays / MASTERY.half) * recencyMul;
      const wMeta = metaN / (metaN + autoN);
      score = wMeta * decayedMetaScore + (1 - wMeta) * autoScore;
      if (meta.level === 'low' && metaAt >= lastAutoAt) {
        score = Math.min(score, autoN >= 5 ? 0.62 : 0.46);
      }
    }
  }

  const pct = Math.round(Math.max(0, Math.min(1, score)) * 100);
  const tone = pct === 0 ? 'zero' : pct < 50 ? 'low' : pct < 80 ? 'mid' : 'high';
  return { pct, tone, st, m, meta, primarySrc: srcs.primary, sources: srcs };
}
function pctTier(p) {
  const v = Number(p) || 0;
  if (v <= 0) return 0;
  if (v < 35) return 1;
  if (v < 65) return 2;
  if (v < 85) return 3;
  return 4;
}
function courseKpCoverage(c) {
  const kps = [], chapters = [];
  let sum = 0, covered = 0;
  for (const ch of c.chapters) {
    const secs = [];
    let chSum = 0, chTot = 0, chCov = 0;
    for (const sec of ch.sections) {
      if (S().sec[sec.id] === 'skip') continue;
      const list = secKps(sec);
      if (!list.length) continue;
      let secSum = 0, secCov = 0;
      const items = list.map(it => {
        const kp = kpProgress(it);
        secSum += kp.pct;
        chSum += kp.pct;
        sum += kp.pct;
        chTot++;
        if (kp.pct > 0) { secCov++; chCov++; covered++; }
        const row = { it, sec, ...kp, tier: pctTier(kp.pct) };
        kps.push(row);
        return row;
      });
      const secPct = items.length ? Math.round(secSum / items.length) : 0;
      secs.push({ sec, kps: items, total: items.length, covered: secCov, pct: secPct, tier: pctTier(secPct) });
    }
    if (secs.length) {
      const chPct = chTot ? Math.round(chSum / chTot) : 0;
      chapters.push({ ch, secs, total: chTot, covered: chCov, pct: chPct, tier: pctTier(chPct) });
    }
  }
  const total = kps.length;
  const pct = total ? Math.round(sum / total) : 0;
  return { c, total, covered, pct, tier: pctTier(pct), kps, chapters };
}
function summarizeCourseStatus(cov) {
  const counts = { high: 0, mid: 0, low: 0, zero: 0 };
  const sourceCounts = { manual: 0, ai: 0, upload: 0, app: 0 };
  if (!cov || !cov.kps) return { counts, sourceCounts, focus: [], hasRecs: false, nextKp: null, ctaLabel: '开始学习', ctaMode: 'learn' };
  for (const x of cov.kps) {
    counts[x.tone] = (counts[x.tone] || 0) + 1;
    const s = x.sources || kpEvidenceSources(x.it);
    if (s.ai) sourceCounts.ai++;
    if (s.upload) sourceCounts.upload++;
    if (s.app) sourceCounts.app++;
  }
  const recs = typeof recommendReviewKps === 'function' ? recommendReviewKps({ course: cov.c.id, limit: 3 }) : [];
  const kpById = new Map(cov.kps.map(x => [x.it.id, x]));
  const focus = recs.map(({ kp, profile }) => {
    const hit = kpById.get(kp.id);
    const kpProg = hit || kpProgress(kp);
    return {
      it: kp,
      sec: hit?.sec || SECS.get(kp.sec),
      pct: kpProg.pct,
      tone: kpProg.tone,
      level: profile.level,
      reasons: profile.reasons || [],
    };
  });
  const lowKps = cov.kps.filter(x => x.tone === 'low').sort((a, b) => a.pct - b.pct);
  for (const x of lowKps) {
    if (focus.length >= 3) break;
    if (focus.some(f => f.it.id === x.it.id)) continue;
    const prof = typeof kpReviewProfile === 'function' ? kpReviewProfile(x.it) : { level: 'recommend', reasons: [] };
    focus.push({
      it: x.it,
      sec: x.sec,
      pct: x.pct,
      tone: x.tone,
      level: prof.level === 'urgent' ? 'urgent' : 'recommend',
      reasons: prof.reasons || [],
    });
  }
  const firstUnlearned = cov.kps.find(x => x.tone === 'zero') || null;
  let nextKp = null, ctaLabel = '开始学习', ctaMode = 'learn';
  if (!cov.total) {
    nextKp = null;
  } else if (cov.covered === 0) {
    nextKp = firstUnlearned || cov.kps[0] || null;
    ctaLabel = '开始学习';
    ctaMode = 'learn';
  } else if (focus.length) {
    nextKp = focus[0];
    ctaLabel = '巩固薄弱';
    ctaMode = 'weak';
  } else if (firstUnlearned) {
    nextKp = firstUnlearned;
    ctaLabel = '继续学习';
    ctaMode = 'learn';
  } else {
    nextKp = [...cov.kps].sort((a, b) => a.pct - b.pct)[0] || null;
    ctaLabel = '自由复习';
    ctaMode = 'review';
  }
  return { counts, sourceCounts, focus, hasRecs: recs.length > 0, nextKp, ctaLabel, ctaMode };
}
function kpRecords(kpIt) {
  if (!kpIt) return { studyCount: 0, reviewCount: 0, qTotal: 0, qOk: 0, qAcc: null, paperTotal: 0, paperOk: 0, askCount: 0, meta: null, sources: kpEvidenceSources(null), mats: [], cardNote: '', events: [], questions: [] };
  const rawMeta = getKpMeta(kpIt.id);
  const meta = (rawMeta?.by === 'ai' || rawMeta?.by === 'upload') ? rawMeta : null;
  const sources = kpEvidenceSources(kpIt);
  const mats = kpRelatedMaterials(kpIt);
  const cardNote = String(S().notes?.[kpIt.id] || '').trim();
  const kpAtts = attOf(kpIt.id).filter(r => r.g || r.ok !== undefined);
  let studyCount = 0, reviewCount = 0;
  const events = [];

  for (const l of (Array.isArray(rawMeta?.logs) ? rawMeta.logs : [])) {
    if (!l || (l.src !== 'ai' && l.src !== 'upload')) continue;
    const srcKind = l.src;
    const lvLabel = l.level ? (KP_LEVEL_LABEL[l.level] || '') : '';
    const detailParts = [];
    if (l.tag) detailParts.push(l.tag);
    if (l.total > 0) detailParts.push(`${l.total} 题对 ${l.right ?? 0} 题`);
    if (l.note) detailParts.push(l.note);
    events.push({
      t: l.t,
      kind: 'meta',
      srcKind,
      label: srcKind === 'ai' ? 'AI 诊断' : '作业识别',
      level: l.level || '',
      pct: l.pct,
      tag: l.tag || '',
      title: detailParts.join(' · '),
      resLabel: lvLabel || (l.ok === false ? '待加强' : l.ok === true ? '表现良好' : '已更新'),
      ok: l.level ? l.level !== 'low' : (l.ok !== false),
    });
  }

  kpAtts.forEach((r, idx) => {
    const isPaper = r.m === 'paper';
    const isRev = !isPaper && (idx > 0 || r.m === 'review');
    if (!isPaper) { if (isRev) reviewCount++; else studyCount++; }
    const ok = r.ok !== undefined ? r.ok : (r.g != null ? r.g > 1 : true);
    events.push({
      t: r.t,
      kind: isPaper ? 'upload' : 'kp',
      srcKind: isPaper ? 'upload' : 'app',
      label: isPaper ? '上传作业' : (isRev ? '知识点复习' : '知识点学习'),
      ok,
      g: r.g,
      item: kpIt,
      cause: r.cause || null,
    });
  });

  const linked = kpQuestions(kpIt).all;
  let qTotal = 0, qOk = 0, paperTotal = 0, paperOk = 0;
  const questions = linked.map(q => {
    const st = questionStats(q);
    const isImported = q.src === 'import';
    for (const r of attOf(q.id)) {
      if (r.ok === undefined && !r.g) continue;
      const ok = r.ok !== undefined ? r.ok : r.g > 1;
      const isPaper = r.m === 'paper' || isImported;
      qTotal++;
      if (ok) qOk++;
      if (isPaper) { paperTotal++; if (ok) paperOk++; }
      events.push({
        t: r.t,
        kind: isPaper ? 'upload' : 'q',
        srcKind: isPaper ? 'upload' : 'app',
        label: isPaper ? '上传作业' : ((typeof TYPE_LABEL !== 'undefined' && TYPE_LABEL[q.t]) || '站内练习'),
        title: (typeof plain === 'function' ? plain(q.title || q.q) : String(q.title || q.q || '')).slice(0, 48),
        ok,
        g: r.g,
        item: q,
        cause: r.cause || null,
      });
    }
    return { q, stats: st };
  });

  const aiMetaTimes = events.filter(e => e.kind === 'meta' && e.srcKind === 'ai').map(e => e.t || 0);
  const asks = kpAskRecords(kpIt);
  const askCount = asks.length;
  for (const r of asks) {
    // 同一轮对话既记了提问又触发了 AI 诊断评估时，采集记录只展示更完整的 AI 诊断条目，避免同秒双条重复
    if (aiMetaTimes.some(mt => Math.abs(mt - (r.t || 0)) <= 5000)) continue;
    const kindLab = (typeof ASK_KIND !== 'undefined' && ASK_KIND[r.kind]?.[0]) || '概念';
    events.push({
      t: r.t,
      kind: 'ask',
      srcKind: 'ai',
      label: r.img ? 'AI 识图答疑' : 'AI 答疑',
      askKind: kindLab,
      title: String(r.conf || r.topic || r.q || '').slice(0, 48),
      ok: true,
      askId: r.id,
      hasImg: !!r.img,
    });
  }

  events.sort((a, b) => (b.t || 0) - (a.t || 0));
  const qAcc = qTotal ? Math.round(qOk / qTotal * 100) : null;
  return { studyCount, reviewCount, qTotal, qOk, qAcc, paperTotal, paperOk, askCount, meta, sources, mats, cardNote, events, questions };
}

/* ============ 可视化用的数据（都由本机数据算出） ============ */
/* 单张卡/题的记忆稳定度轨迹：优先从每次作答记录的回忆概率 r 反推当时真实稳定度，无 r 时按排程回放 */
function memoryTrace(it) {
  if (!it) return { segs: [], atts: [], st: null };
  const rawAtts = attOf(it.id).filter(r => r.g != null || r.ok !== undefined);
  const firstAtts = rawAtts.filter(r => r.first !== false);
  const atts = (firstAtts.length ? firstAtts : rawAtts).slice().sort((a, b) => a.t - b.t);
  const segs = [];
  let simSt = null;
  for (let i = 0; i < atts.length; i++) {
    const a = atts[i], g = a.g || (a.ok === false ? 1 : 3);
    simSt = schedule(simSt, g, a.t);
    if (i + 1 < atts.length) {
      const nx = atts[i + 1], dt = Math.max(0, (nx.t - a.t) / DAY);
      let s = simSt.s;
      if (dt > 0 && typeof nx.r === 'number' && nx.r > 0 && nx.r < 1) {
        const denom = Math.pow(nx.r, 1 / DEC) - 1;
        const invS = denom > 0 ? (FF * dt) / denom : NaN;
        if (Number.isFinite(invS) && invS > 0) s = invS;
      }
      segs.push({ t0: a.t, t1: nx.t, s, g, ok: a.ok !== undefined ? !!a.ok : g >= 2, future: false });
    }
  }
  const cur = getSt(it) || simSt;
  if (cur?.s > 0) {
    const t0 = cur.last || atts.at(-1)?.t || Date.now();
    const t1 = Math.max(t0 + DAY, cur.due || (t0 + Math.max(1, cur.ivl || 1) * DAY));
    segs.push({ t0, t1, s: cur.s, g: cur.lr || 3, ok: (cur.lr || 3) >= 2, future: true });
  }
  return { segs, atts, st: cur };
}
/* 某个时刻的小节证据：只用那之前的作答，衰减也以那个时刻为准，用来画「4 周前 vs 现在」 */
function evidenceAt(at) {
  const sec = new Map(), get = k => sec.get(k) || (sec.set(k, newEv()), sec.get(k));
  for (const r of attAll()) {
    if (r.t >= at) break; if (r.ok === undefined || !r.first) continue;
    const it = r.id ? ITEMS.get(r.id) : null; if (r.id && (!it || !visible(it))) continue;
    const sid = it ? it.sec : r.s; if (!SECS.has(sid)) continue;
    const w = Math.pow(.5, Math.max(0, at - r.t) / DAY / MASTERY.half) * (r.self ? .5 : 1) * (r.k || 1);
    addEv(get(sid), r.ok, w, r.t, r.k || 1);
  }
  return sec;
}
/* 进步对比：每节「那时」与「现在」的掌握度；两头都数据不足的不列 */
function progressRows(c, days = 28) {
  const then = evidenceAt(Date.now() - days * DAY), now = evidence().sec;
  return courseSecs(c).map(s => ({ sec: s, a: judge(then.get(s.id), null), b: judge(now.get(s.id), null) }))
    .filter(x => x.a.st !== 'none' || x.b.st !== 'none')
    .map(x => ({ ...x, d: x.a.st !== 'none' && x.b.st !== 'none' ? x.b.p - x.a.p : null }))
    .sort((x, y) => (y.d ?? -2) - (x.d ?? -2));
}
/* ============ 多维智能复习推荐、按日期复习与自由复习引擎 ============ */
/* 不做机械的「几天后复习」倒计时，而是综合本机全部学习信号计算复习推荐优先级（0~100）：
   1) 正确率与错误率：关联题目的时间衰减 Beta 后验失误风险、置信区间宽度与 PFA 答对预测
   2) 近期错题与连错：未攻克错题数、末尾连续答错次数、同一错误选项重复次数、变式题失误
   3) 错因认知深度：概念不清 > 方法不会 > 遗忘 > 计算失误 > 审题偏差 > 粗心笔误
   4) 作答行为信号：知识点/主观题自评未掌握或犹豫、相对同题型中位耗时的慢速作答、思考题提示依赖度
   5) AI 答疑困惑度：在该知识点或所在小节向 AI 提问的频次与问题类型权重
   6) 练习检验缺口：已学或外部同步的知识点尚未通过做题检验，或题量覆盖不足
   7) 重点标记与当日冷却：高频重点适当加权；当天已答对验证过的内容自动降温，答错则保持高优 */
const CAUSE_URGENCY = { concept: 1.0, method: 0.88, forget: 0.72, calc: 0.58, read: 0.45, slip: 0.32 };
const REC_THRESHOLD = { urgent: 60, recommend: 32 };

function buildKpQuestionMap() {
  const explicitByKp = new Map(), qsBySec = new Map(), kpsBySec = new Map();
  for (const it of ITEMS.values()) {
    if (!visible(it) || S().hiddenCourses[it.course]) continue;
    if (it.t === 'kp') {
      const l = kpsBySec.get(it.sec); l ? l.push(it) : kpsBySec.set(it.sec, [it]);
    } else if (isQ(it)) {
      const sl = qsBySec.get(it.sec); sl ? sl.push(it) : qsBySec.set(it.sec, [it]);
      for (const kid of kpsOf(it)) {
        const kl = explicitByKp.get(kid); kl ? kl.push(it) : explicitByKp.set(kid, [it]);
      }
    }
  }
  const out = new Map();
  for (const [sid, kps] of kpsBySec) {
    const qs = qsBySec.get(sid) || [];
    const sec = SECS.get(sid);
    for (const kp of kps) {
      const exp = (explicitByKp.get(kp.id) || []).filter(q => q.course === kp.course);
      exp.sort((a, b) => (a.sec === kp.sec ? 0 : 1) - (b.sec === kp.sec ? 0 : 1));
      const seen = new Set(exp.map(q => q.id));
      const inf = sec
        ? qs.filter(q => !seen.has(q.id) && !kpsOf(q).length && inferKpIdsForQ(q, sec).includes(kp.id))
        : [];
      out.set(kp.id, [...exp, ...inf]);
    }
  }
  return out;
}

function buildTypeMedianMap() {
  const byT = new Map();
  for (const r of attAll()) {
    if (!(r.ms > 0) || !r.id) continue;
    const it = ITEMS.get(r.id); if (!it) continue;
    const l = byT.get(it.t); l ? l.push(r.ms) : byT.set(it.t, [r.ms]);
  }
  const out = new Map();
  for (const [t, xs] of byT) {
    if (xs.length >= 5) { xs.sort((a, b) => a - b); out.set(t, xs[xs.length >> 1]); }
  }
  return out;
}

function kpReviewProfile(kpIt, now = Date.now(), _ctx = null) {
  const empty = {
    score: 0, level: 'unlearned', recommended: false, touched: false, reasons: [],
    qTotal: 0, qOk: 0, qBad: 0, qAcc: null, errRate: null, postP: null, pfaP: null,
    wrongCount: 0, failStreak: 0, topCause: null, askCount: 0, unverified: false, lastAt: 0,
    signals: { acc: 0, error: 0, cause: 0, behavior: 0, ask: 0, verify: 0 },
  };
  if (!kpIt || kpIt.t !== 'kp') return empty;
  const st = getSt(kpIt), sec = SECS.get(kpIt.sec);
  if (!sec || S().sec[sec.id] === 'skip' || S().hiddenCourses[kpIt.course] || !visible(kpIt)) return empty;
  const secSt = secStatus(sec);
  const linked = _ctx?.kpMap ? (_ctx.kpMap.get(kpIt.id) || []) : kpQuestions(kpIt).all;
  const medMap = _ctx?.medMap || null;
  const kpAtts = attOf(kpIt.id).filter(r => r.g != null || r.ok !== undefined);
  const todayK = dayKey(now);

  let qTotal = 0, qOk = 0, qBad = 0, qDoneCount = 0;
  let wOk = 0, wBad = 0, wrongCount = 0, variantFail = 0, repeatWrongMax = 0;
  let causeMax = 0, topCause = null, topCauseAt = 0;
  let slowCount = 0, hintWeight = 0;
  let todayOk = 0, todayFail = 0;
  let lastAt = st?.last || 0;
  const allQEvents = [];

  for (const q of linked) {
    const qs = getSt(q);
    const atts = attOf(q.id).filter(r => r.ok !== undefined || r.g != null);
    if (qs?.last) lastAt = Math.max(lastAt, qs.last);
    const inWrongBook = !!(qs?.lapses && !qs?.cl);
    if (inWrongBook) wrongCount++;
    if (!atts.length) continue;
    qDoneCount++;
    const med = (medMap ? medMap.get(q.t) : typeMedianMs(q.t)) || (SELF_TYPES.has(q.t) ? 45000 : 20000);
    const perDayCnt = new Map();
    let lastQOk = true;
    for (const r of atts) {
      const ok = r.ok !== undefined ? !!r.ok : (r.g != null ? r.g >= 3 : true);
      lastQOk = ok;
      const dk = dayKey(r.t);
      const idxInDay = r.first ? 0 : ((perDayCnt.get(dk) || 0) + 1);
      if (!r.first) perDayCnt.set(dk, idxInDay);
      const dayMul = idxInDay === 0 ? 1 : idxInDay === 1 ? 0.35 : idxInDay === 2 ? 0.15 : 0;
      if (idxInDay === 0) {
        qTotal++;
        if (ok) qOk++; else qBad++;
      }
      lastAt = Math.max(lastAt, r.t);
      const ageDays = Math.max(0, (now - r.t) / DAY);
      const qual = attemptEvidenceWeight(q, r, med);
      const w = Math.pow(0.5, ageDays / MASTERY.half) * qual * dayMul;
      if (ok) wOk += w; else wBad += w;
      if (dk === todayK) { if (ok) todayOk++; else todayFail++; }
      if (!ok) {
        if (q.src === 'variant') variantFail++;
        const sw = sameWrongCount(r);
        if (sw > repeatWrongMax) repeatWrongMax = sw;
        if (r.cause && CAUSE_URGENCY[r.cause]) {
          const cu = CAUSE_URGENCY[r.cause] * Math.pow(0.5, ageDays / 45);
          if (cu >= causeMax || !topCause || r.t >= topCauseAt) {
            causeMax = Math.max(causeMax, cu);
            topCause = r.cause;
            topCauseAt = r.t;
          }
        }
      } else if (r.ms > 0 && r.ms > med * 1.85) {
        slowCount++;
      }
      if (q.t === 'think' && r.hint > 0) {
        hintWeight = Math.max(hintWeight, Math.min(1, r.hint / Math.max(1, q.st?.length || 2)));
      }
      allQEvents.push({ t: r.t, ok, qId: q.id });
    }
    if (!lastQOk && !inWrongBook) wrongCount++;
  }

  for (const r of kpAtts) {
    lastAt = Math.max(lastAt, r.t);
    const ok = r.ok !== undefined ? !!r.ok : (r.g != null ? r.g >= 3 : true);
    if (dayKey(r.t) === todayK) { if (ok) todayOk++; else todayFail++; }
  }
  if (st?.last && dayKey(st.last) === todayK) {
    if (st.lr === 1) todayFail = Math.max(todayFail, 1);
    else if (st.lr >= 3 && !st.ext) todayOk = Math.max(todayOk, 1);
  }

  let askCount = 0, askWeight = 0, lastAskAt = 0;
  if (typeof askStats === 'function') {
    const as = _ctx?.askByCourse ? (_ctx.askByCourse.get(kpIt.course) || (_ctx.askByCourse.set(kpIt.course, askStats(kpIt.course)), _ctx.askByCourse.get(kpIt.course))) : askStats(kpIt.course);
    const ka = as.kp.get(kpIt.id);
    if (ka) { askCount += ka.n; askWeight += ka.w; lastAskAt = Math.max(lastAskAt, ka.last || 0); lastAt = Math.max(lastAt, ka.last || 0); }
    const sa = as.sec.get(kpIt.sec);
    if (sa && !ka) {
      const kLen = Math.max(1, secKps(sec).length);
      askWeight += sa.w * (1 / kLen) * 0.7;
      if (kLen === 1) { askCount += sa.n; lastAskAt = Math.max(lastAskAt, sa.last || 0); }
    }
  }

  const rawMeta = getKpMeta(kpIt.id);
  const meta = (rawMeta?.by === 'ai' || rawMeta?.by === 'upload') ? rawMeta : null;
  const rawMetaLevel = meta?.level || '';
  const metaAt = meta?.at || 0;
  if (metaAt) lastAt = Math.max(lastAt, metaAt);
  if (rawMetaLevel === 'zero' && metaAt >= lastAt) return empty;

  allQEvents.sort((a, b) => a.t - b.t);
  let failStreak = 0;
  for (let i = allQEvents.length - 1; i >= 0; i--) {
    if (!allQEvents[i].ok) failStreak++; else break;
  }

  // 时间因果校验：若历史 AI/外部诊断之后学生已经通过多道练习全对完成纠偏（或反之：曾评熟练但后续做错题），动态修正有效诊断状态
  let postMetaOk = 0, postMetaFail = 0;
  if (metaAt > 0) {
    const okQSet = new Set();
    for (const ev of allQEvents) {
      if (ev.t > metaAt) {
        if (ev.ok) okQSet.add(ev.qId);
        else postMetaFail++;
      }
    }
    postMetaOk = okQSet.size;
  }
  let metaLevel = rawMetaLevel;
  if (rawMetaLevel === 'low' && postMetaOk >= 2 && postMetaFail === 0 && failStreak === 0 && wrongCount === 0) {
    metaLevel = 'mid'; // 后续客观练习已证实攻克，解除永久高优锁定
  } else if ((rawMetaLevel === 'high' || rawMetaLevel === 'mid') && (postMetaFail > 0 || failStreak > 0)) {
    metaLevel = ''; // 后续做题失误推翻了先前的掌握判断
  }
  const hasMetaActive = !!(metaLevel && metaLevel !== 'zero');
  if (metaAt && dayKey(metaAt) === todayK) {
    if (metaLevel === 'low') todayFail = Math.max(todayFail, 1);
    else if (metaLevel === 'high' && postMetaFail === 0) todayOk = Math.max(todayOk, 1);
  }
  const activeSt = st && (!st.ext || (st.reps || 0) > 0) ? st : null;

  const touched = !!(rawMetaLevel && rawMetaLevel !== 'zero') || !!activeSt || secSt === 'done' || qTotal > 0 || kpAtts.length > 0 || askCount > 0;
  if (!touched) return empty;

  // 区分「问过已弄懂」与「问了还不会」：提问后通过 >=2 道练习验证且无新失误时，大幅衰减提问困惑权重
  let postAskOk = 0, postAskFail = 0;
  if (lastAskAt > 0) {
    const okAfterAsk = new Set();
    for (const ev of allQEvents) {
      if (ev.t > lastAskAt) {
        if (ev.ok) okAfterAsk.add(ev.qId);
        else postAskFail++;
      }
    }
    postAskOk = okAfterAsk.size;
  }
  const askResolved = lastAskAt > 0 && ((postAskOk >= 2 && postAskFail === 0 && failStreak === 0) || (metaLevel === 'high' && metaAt > lastAskAt && postAskFail === 0));

  const qAcc = qTotal ? Math.round(qOk / qTotal * 100) : null;
  const errRate = qTotal ? qBad / qTotal : null;
  const pfaP = typeof pfaNext === 'function' ? pfaNext(kpIt.course, kpIt.sec) : null;

  // 1) 正确率/错误率后验风险（0~38）
  let postP = null, accScore = 0;
  if (qTotal > 0) {
    const alpha = 1.2 + wOk, beta = 1.2 + wBad;
    postP = alpha / (alpha + beta);
    const unc = betaQ(0.9, alpha, beta) - betaQ(0.1, alpha, beta);
    const effP = pfaP != null ? (0.72 * postP + 0.28 * pfaP) : postP;
    const failRisk = 0.65 * (1 - effP) + 0.35 * (qBad / qTotal);
    accScore = Math.min(38, failRisk * 52 + unc * 8);
  } else if (hasMetaActive) {
    postP = (typeof meta.pct === 'number' ? meta.pct : KP_LEVEL_PCT[metaLevel] ?? 72) / 100;
    accScore = metaLevel === 'low' ? 28 : metaLevel === 'mid' ? 10 : 2;
  } else {
    const sm = secMastery(sec);
    postP = sm?.p ?? null;
    const refP = pfaP ?? (sm?.st !== 'none' ? sm?.p : null);
    accScore = refP != null ? Math.min(24, (1 - refP) * 32) : 10;
  }

  // 2) 错题、连错、重选同一错项与变式失误（0~26）
  const errorScore = Math.min(26, wrongCount * 8 + failStreak * 7 + (repeatWrongMax >= 2 ? 6 : 0) + (variantFail > 0 ? 5 : 0));

  // 3) 错因认知权重（0~12）
  const causeScore = topCause ? Math.min(12, Math.round((CAUSE_URGENCY[topCause] || 0.5) * 12)) : 0;

  // 4) AI 客观诊断、答题耗时与提示依赖（0~18）
  const lastKpG = kpAtts.length ? kpAtts[kpAtts.length - 1].g : activeSt?.lr;
  const kpHard = metaLevel === 'low' || ((activeSt?.lr === 1 || lastKpG === 1) && !(postMetaOk >= 2 && failStreak === 0 && wrongCount === 0));
  const kpHesitant = !kpHard && (activeSt?.lr === 2 || lastKpG === 2);
  const slowRatio = qOk > 0 ? slowCount / qOk : 0;
  const behaviorScore = Math.min(18, (metaLevel === 'low' ? 16 : kpHard ? 12 : kpHesitant ? 6 : 0) + Math.min(4, slowRatio * 6) + Math.round(hintWeight * 5));

  // 5) AI 答疑困惑信号（0~10）：若提问后已被证实攻克则衰减为 0.25 倍
  const askScore = Math.min(10, askWeight * 4.5 * (askResolved ? 0.25 : 1));

  // 6) 练习检验缺口（0~22）：若已通过 AI 诊断或作业识别客观验证掌握（mid/high 且未被后续错题推翻），不重复催促做题
  const confirmedOutside = metaLevel === 'high' || metaLevel === 'mid';
  const unverified = !confirmedOutside && linked.length > 0 && qDoneCount === 0;
  const partialVerified = !confirmedOutside && linked.length >= 2 && qDoneCount === 1 && qTotal === 1;
  const noQSingle = !confirmedOutside && linked.length === 0 && (activeSt?.reps || 0) <= 1 && !hasMetaActive;
  const verifyScore = unverified ? 22 : partialVerified ? 9 : noQSingle ? 16 : 0;

  // 7) 重点加权、平滑陈旧度与长周期遗忘回捞（兼顾抗短期到期打扰与长周期防遗忘）
  const daysSince = lastAt ? Math.max(0, (now - lastAt) / DAY) : 3;
  const provenSolid = (metaLevel === 'high' && wrongCount === 0) || (qDoneCount >= 2 && (qAcc ?? 0) >= 90 && wrongCount === 0 && !kpHard);
  let staleScore = provenSolid
    ? Math.min(4, Math.log1p(daysSince) * 1.1)
    : Math.min(12, Math.log1p(daysSince) * 4.2);
  if (activeSt?.s && daysSince > 30) {
    const rNow = retr(daysSince, activeSt.s);
    if (rNow < 0.60) staleScore += Math.min(18, Math.round((0.60 - rNow) * 36));
  }
  const impBonus = kpIt.imp >= 2 ? 5 : 0;

  let raw = accScore + errorScore + causeScore + behaviorScore + askScore + verifyScore + staleScore + impBonus;
  if (metaLevel === 'low') {
    const metaAgeDays = metaAt ? Math.max(0, (now - metaAt) / DAY) : 0;
    const lowFloor = metaAgeDays > 45 ? 48 : 64;
    raw = Math.max(raw, lowFloor);
  }
  if (todayFail > 0 || (kpHard && activeSt?.last && dayKey(activeSt.last) === todayK)) {
    raw = Math.max(raw, 68);
  } else if (todayOk > 0 && !kpHard && wrongCount === 0) {
    raw *= 0.32;
  } else if (todayOk > 0 && !kpHard) {
    raw *= 0.55;
  }

  const score = Math.round(Math.max(0, Math.min(100, raw)));
  const level = score >= REC_THRESHOLD.urgent ? 'urgent' : score >= REC_THRESHOLD.recommend ? 'recommend' : 'good';
  const recommended = score >= REC_THRESHOLD.recommend;

  const reasons = [];
  if (metaLevel === 'low') {
    reasons.push(meta?.by === 'ai' ? 'AI 诊断薄弱' : '作业识别薄弱');
  }
  if (failStreak >= 2) reasons.push(`连错 ${failStreak} 次`);
  else if (qTotal > 0 && (qAcc ?? 100) < 75) reasons.push(`正确率 ${qAcc}%`);
  if (topCause && typeof CAUSE !== 'undefined' && CAUSE[topCause]) reasons.push(`错因：${CAUSE[topCause].l}`);
  if (repeatWrongMax >= 2) reasons.push('重复选同一错项');
  else if (wrongCount > 0) reasons.push(`关联错题 ${wrongCount} 道`);
  if (kpHard && metaLevel !== 'low') reasons.push('回忆困难');
  if (askCount > 0 && !askResolved) reasons.push(`AI 提问 ${askCount} 次`);
  if (unverified) reasons.push('待做题检验');
  if (hintWeight >= 0.5) reasons.push('解题依赖提示');
  else if (slowRatio >= 0.5 && qOk >= 1) reasons.push('作答耗时偏长');
  if (kpIt.imp >= 2 && reasons.length < 3) reasons.push('重点内容');
  if (!reasons.length && touched) {
    reasons.push(qTotal > 0 ? `正确率 ${qAcc}%` : '建议巩固回顾');
  }

  return {
    score, level, recommended, touched: true, reasons: reasons.slice(0, 3),
    qTotal, qOk, qBad, qAcc, errRate, postP, pfaP,
    wrongCount, failStreak, topCause, askCount, askResolved, unverified, lastAt,
    signals: {
      acc: Math.round(accScore), error: Math.round(errorScore), cause: Math.round(causeScore),
      behavior: Math.round(behaviorScore), ask: Math.round(askScore), verify: Math.round(verifyScore),
    },
  };
}

function recommendReviewKps({ course = '', chap = '', sec = '', includeOptional = false, limit = 1e9, now = Date.now() } = {}) {
  const ctx = { kpMap: buildKpQuestionMap(), medMap: buildTypeMedianMap(), askByCourse: new Map() };
  const out = [];
  for (const it of ITEMS.values()) {
    if (it.t !== 'kp' || !visible(it) || S().hiddenCourses[it.course]) continue;
    if (course && it.course !== course) continue;
    if (sec && it.sec !== sec) continue;
    const sObj = SECS.get(it.sec);
    if (!sObj || S().sec[sObj.id] === 'skip') continue;
    if (chap && sObj.chap !== chap) continue;
    const profile = kpReviewProfile(it, now, ctx);
    if (!profile.touched) continue;
    if (!includeOptional && !profile.recommended) continue;
    out.push({ kp: it, profile });
  }
  out.sort((a, b) => b.profile.score - a.profile.score || (a.profile.qAcc ?? 50) - (b.profile.qAcc ?? 50) || (a.profile.lastAt || 0) - (b.profile.lastAt || 0));
  return out.slice(0, limit);
}

/* ---- 按日期选择复习：支持快捷区间、单日与自定义起止日期 ---- */
function resolveDateRange(preset = 'today', customFrom = '', customTo = '', now = Date.now()) {
  const today = dayKey(now);
  const validDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (preset === 'yesterday') {
    const y = addDays(today, -1);
    return { from: y, to: y, label: '昨天' };
  }
  if (preset === '3d') return { from: addDays(today, -2), to: today, label: '近 3 天' };
  if (preset === '7d') return { from: addDays(today, -6), to: today, label: '近 7 天' };
  if (preset === '14d') return { from: addDays(today, -13), to: today, label: '近 14 天' };
  if (preset === 'custom') {
    let f = validDay(customFrom) ? customFrom : today;
    let t = validDay(customTo) ? customTo : f;
    if (f > t) { const tmp = f; f = t; t = tmp; }
    return { from: f, to: t, label: f === t ? f : `${f.slice(5)} 至 ${t.slice(5)}` };
  }
  if (validDay(preset)) return { from: preset, to: preset, label: preset === today ? '今天' : preset };
  return { from: today, to: today, label: '今天' };
}

function itemsForDateRange({ from, to, course = '', now = Date.now() }) {
  const f = from <= to ? from : to, t = from <= to ? to : from;
  const kpSet = new Set(), qSet = new Set(), wrongQSet = new Set(), secSet = new Set();
  let okCount = 0, badCount = 0, studyN = 0;

  for (const r of attAll()) {
    if (course && r.c !== course) continue;
    if (r.c && S().hiddenCourses[r.c]) continue;
    const dk = dayKey(r.t);
    if (dk < f || dk > t) continue;
    if (r.s && SECS.has(r.s)) secSet.add(r.s);
    if (!r.id) {
      if (r.ok !== undefined) { const cnt = r.k || 1; if (r.ok) okCount += cnt; else badCount += cnt; }
      continue;
    }
    const it = ITEMS.get(r.id);
    if (!it || !visible(it) || S().hiddenCourses[it.course]) continue;
    secSet.add(it.sec);
    if (it.t === 'kp') {
      kpSet.add(it.id);
      studyN++;
    } else if (isQ(it)) {
      qSet.add(it.id);
      if (r.ok !== undefined) { const cnt = r.k || 1; if (r.ok) okCount += cnt; else badCount += cnt; }
      if (r.ok === false || r.g === 1) wrongQSet.add(it.id);
      for (const k of questionKps(it).all) if (visible(k)) kpSet.add(k.id);
    }
  }

  // 兼容早期未写 att/* 但有 hist 或卡片 last 时间戳的日期记录
  for (const it of ITEMS.values()) {
    if (!visible(it) || S().hiddenCourses[it.course] || (course && it.course !== course)) continue;
    const s = getSt(it);
    if (!s?.last) continue;
    const dk = dayKey(s.last);
    if (dk < f || dk > t) continue;
    secSet.add(it.sec);
    if (it.t === 'kp') kpSet.add(it.id);
    else if (isQ(it)) {
      qSet.add(it.id);
      if (s.lr === 1) wrongQSet.add(it.id);
      for (const k of questionKps(it).all) if (visible(k)) kpSet.add(k.id);
    }
  }
  const hist = S().hist || {};
  for (const [dk, bySec] of Object.entries(hist)) {
    if (dk < f || dk > t || !isPlainObj(bySec)) continue;
    for (const sid of Object.keys(bySec)) {
      const sec = SECS.get(sid);
      if (!sec || S().hiddenCourses[sec.course] || (course && sec.course !== course)) continue;
      secSet.add(sid);
      for (const kp of secKps(sec)) if (getSt(kp)) kpSet.add(kp.id);
    }
  }
  for (const [kid, meta] of Object.entries(S().kpMeta || {})) {
    const it = ITEMS.get(kid);
    if (!it || it.t !== 'kp' || !visible(it) || S().hiddenCourses[it.course] || (course && it.course !== course)) continue;
    const isObj = meta?.by === 'ai' || meta?.by === 'upload';
    const hitLog = (meta?.logs || []).some(l => l && l.src !== 'manual' && dayKey(l.t) >= f && dayKey(l.t) <= t);
    const hitAt = isObj && meta?.at && dayKey(meta.at) >= f && dayKey(meta.at) <= t;
    if ((hitLog || hitAt) && meta?.level !== 'zero') {
      kpSet.add(kid);
      secSet.add(it.sec);
    }
  }
  if (typeof askLive === 'function') {
    for (const a of askLive()) {
      const dk = dayKey(a.t);
      if (dk < f || dk > t) continue;
      for (const kid of (a.kps || [])) {
        const it = ITEMS.get(kid);
        if (it && it.t === 'kp' && visible(it) && !S().hiddenCourses[it.course] && (!course || it.course === course)) {
          kpSet.add(kid);
          secSet.add(it.sec);
        }
      }
    }
  }

  const ctx = { kpMap: buildKpQuestionMap(), medMap: buildTypeMedianMap(), askByCourse: new Map() };
  const kps = [...kpSet].map(id => ITEMS.get(id)).filter(Boolean);
  kps.sort((a, b) => kpReviewProfile(b, now, ctx).score - kpReviewProfile(a, now, ctx).score);
  const questions = orderPracticeQs([...qSet].map(id => ITEMS.get(id)).filter(Boolean));
  const wrongQuestions = orderPracticeQs([...wrongQSet].map(id => ITEMS.get(id)).filter(Boolean));
  const acc = okCount + badCount > 0 ? Math.round(okCount / (okCount + badCount) * 100) : null;
  return { from: f, to: t, kps, questions, wrongQuestions, secIds: [...secSet], studyN, okCount, badCount, acc };
}

function studyDateRows({ maxDays = 90, course = '', now = Date.now() } = {}) {
  const daysSet = new Set();
  const today = dayKey(now), minDay = addDays(today, -maxDays);
  for (const r of attAll()) {
    if (course && r.c !== course) continue;
    if (r.c && S().hiddenCourses[r.c]) continue;
    const dk = dayKey(r.t);
    if (dk >= minDay && dk <= today) daysSet.add(dk);
  }
  if (!course) {
    for (const [dk, st] of Object.entries(S().stats || {})) {
      if (dk >= minDay && dk <= today && st && (st.n + st.r > 0)) daysSet.add(dk);
    }
  }
  for (const [dk, bySec] of Object.entries(S().hist || {})) {
    if (dk < minDay || dk > today || !isPlainObj(bySec)) continue;
    if (!course || Object.keys(bySec).some(sid => SECS.get(sid)?.course === course)) daysSet.add(dk);
  }
  for (const it of ITEMS.values()) {
    if (!visible(it) || S().hiddenCourses[it.course] || (course && it.course !== course)) continue;
    const last = getSt(it)?.last;
    if (!last) continue;
    const dk = dayKey(last);
    if (dk >= minDay && dk <= today) daysSet.add(dk);
  }
  for (const [kid, meta] of Object.entries(S().kpMeta || {})) {
    const it = ITEMS.get(kid);
    if (!it || !visible(it) || S().hiddenCourses[it.course] || (course && it.course !== course)) continue;
    for (const l of (meta?.logs || [])) {
      if (!l || l.src === 'manual') continue;
      const dk = dayKey(l.t);
      if (dk >= minDay && dk <= today) daysSet.add(dk);
    }
  }
  if (typeof askLive === 'function') {
    for (const a of askLive()) {
      if (course && a.c && a.c !== course) continue;
      const dk = dayKey(a.t);
      if (dk >= minDay && dk <= today) daysSet.add(dk);
    }
  }
  const days = [...daysSet].sort((a, b) => b.localeCompare(a));
  return days.map(day => ({ day, ...itemsForDateRange({ from: day, to: day, course, now }) }))
    .filter(row => row.kps.length > 0 || row.questions.length > 0 || (S().stats?.[row.day]?.n + S().stats?.[row.day]?.r > 0));
}

/* ---- 自由复习：不受任何排期限制，支持薄弱优先 / 按目录顺序 / 随机抽测 / 仅看知识点 ---- */
function buildFreeReviewQueue({ course = '', chap = '', sec = '', mode = 'smart', limit = 0, rand = Math.random, now = Date.now() } = {}) {
  const secs = [];
  const cs = course && COURSES.has(course) ? [COURSES.get(course)] : shownCourses();
  for (const c of cs) {
    for (const s of courseSecs(c)) {
      if (sec && s.id !== sec) continue;
      if (chap && s.chap !== chap) continue;
      if (!sec && S().sec[s.id] === 'skip') continue;
      secs.push(s);
    }
  }
  const allKps = secs.flatMap(secKps);
  const allQs = secs.flatMap(secQs);
  if (!allKps.length) {
    let qs = mode === 'order' ? allQs : orderPracticeQs(allQs);
    if (mode === 'random') {
      qs = [...allQs];
      for (let i = qs.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [qs[i], qs[j]] = [qs[j], qs[i]]; }
    }
    if (limit > 0) qs = qs.slice(0, limit);
    return { items: qs, reviewKpMap: new Map() };
  }

  const ctx = { kpMap: buildKpQuestionMap(), medMap: buildTypeMedianMap(), askByCourse: new Map() };
  let kps = [...allKps];
  if (mode === 'smart') {
    const rankOf = kp => {
      const p = kpReviewProfile(kp, now, ctx);
      if (p.recommended) return -100 - p.score;
      if (p.touched) return -p.score;
      return 10 - (kp.imp >= 2 ? 5 : 0);
    };
    kps.sort((a, b) => rankOf(a) - rankOf(b));
  } else if (mode === 'random') {
    for (let i = kps.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [kps[i], kps[j]] = [kps[j], kps[i]];
    }
  }
  const maxN = limit > 0 ? limit : (mode === 'random' ? Math.min(12, kps.length) : kps.length);
  kps = kps.slice(0, maxN);
  if (mode === 'cards') return { items: kps, reviewKpMap: new Map() };
  return buildKpReviewQueue(kps, { rand });
}
