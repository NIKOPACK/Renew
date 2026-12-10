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
const kpsOf = it => (it?.kps || []).filter(id => { const k = ITEMS.get(id); return k && k.t === 'kp' && visible(k); });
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
  if (!kpIt || kpIt.t !== 'kp') return { explicit: [], inferred: [], all: [], isInferred: false };
  const explicit = [];
  for (const it of ITEMS.values()) {
    if (it.course === kpIt.course && isQ(it) && visible(it) && kpsOf(it).includes(kpIt.id)) explicit.push(it);
  }
  explicit.sort((a, b) => (a.sec === kpIt.sec ? 0 : 1) - (b.sec === kpIt.sec ? 0 : 1));
  if (explicit.length) return { explicit, inferred: [], all: explicit, isInferred: false };
  const sec = SECS.get(kpIt.sec); if (!sec) return { explicit: [], inferred: [], all: [], isInferred: false };
  const kps = secKps(sec), qs = secQs(sec);
  if (!qs.length) return { explicit: [], inferred: [], all: [], isInferred: false };
  if (kps.length === 1 && kps[0].id === kpIt.id) return { explicit: [], inferred: qs, all: qs, isInferred: true };
  const inferred = qs.filter(q => !kpsOf(q).length && inferKpIdsForQ(q, sec).includes(kpIt.id));
  return { explicit: [], inferred, all: inferred, isInferred: inferred.length > 0 };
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
function addEv(e, ok, w, t, k = 1) { if (ok) e.a += w; else e.b += w; e.n += w; e.raw += k; if (ok) e.ok += k; e.last = Math.max(e.last, t); }
/* 一次性算出所有小节与知识点的证据；作答记录有变化时缓存失效 */
function evidence() {
  const list = attAll(), now = Date.now();
  if (Att.ev && Att.ev.len === list.length && Att.ev.ver === Att.ver && Att.ev.items === ITEMS.size && now - Att.ev.at < 6e4) return Att.ev;
  const sec = new Map(), kp = new Map(), get = (m, k) => m.get(k) || (m.set(k, newEv()), m.get(k));
  for (const r of list) {
    if (r.ok === undefined || !r.first) continue;
    const it = r.id ? ITEMS.get(r.id) : null;
    if (r.id && (!it || !visible(it))) continue;
    const sid = it ? it.sec : r.s; if (!SECS.has(sid)) continue;
    const decay = Math.pow(.5, Math.max(0, now - r.t) / DAY / MASTERY.half), base = (r.self ? .5 : 1) * decay, k = r.k || 1;
    addEv(get(sec, sid), r.ok, base * k, r.t, k);
    const ks = it ? kpsOf(it) : [];
    for (const id of ks) addEv(get(kp, id), r.ok, base / ks.length, r.t, 1);
  }
  Att.ev = { len: list.length, ver: Att.ver, items: ITEMS.size, at: now, sec, kp };
  return Att.ev;
}
/* 记忆强度：当前回忆概率的平均值（只算学过的卡） */
function memOf(items) {
  const now = Date.now(), rs = items.map(getSt).filter(s => s && s.last && s.s).map(s => retr(Math.max(0, (now - s.last) / DAY), s.s));
  return rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
}
function judge(e, mem) {
  if (!e || e.n < MASTERY.minN) return { st: 'none', p: e ? e.a / (e.a + e.b) : null, lo: null, hi: null, n: e?.n || 0, raw: e?.raw || 0, ok: e?.ok || 0, mem };
  const p = e.a / (e.a + e.b), lo = betaQ(MASTERY.z, e.a, e.b), hi = betaQ(1 - MASTERY.z, e.a, e.b);
  const st = hi < MASTERY.weakHi ? 'weak' : lo >= MASTERY.goodLo && (mem == null || mem >= MASTERY.goodMem) ? 'good' : 'mid';
  return { st, p, lo, hi, n: e.n, raw: e.raw, ok: e.ok, mem, last: e.last };
}
function secMastery(sec) { return judge(evidence().sec.get(sec.id), memOf(secItems(sec))); }
function kpMastery(it) {
  const linked = [];
  for (const q of ITEMS.values()) if (q.course === it.course && isQ(q) && visible(q) && kpsOf(q).includes(it.id)) linked.push(q);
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
/* 小节页知识点圆点：有题目证据时按掌握度着色，否则按记忆（学过为蓝） */
function kpDot(it) {
  if (evidence().kp.has(it.id)) { const m = kpMastery(it); return 'm-' + m.st; }
  if (!getSt(it)) return '';
  const r = memOf([it]); return r != null && r < .7 ? 'm-fade' : 'h';
}

/* ============ 可视化用的数据（都由本机数据算出） ============ */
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
/* 遗忘预测：不复习的话，接下来每天预计还记得多少（每张卡按 FSRS 回忆概率），
   范围带是「模型准确时」实际记得比例的 80% 区间（各卡独立的二项方差）；below 为低于目标保持率的卡片数 */
function forgetForecast(c, days = 30) {
  const target = plan().retention || .9, now = Date.now(), cards = [];
  for (const s of courseSecs(c)) { if (S().sec[s.id] === 'skip') continue; for (const it of secItems(s)) { const st = getSt(it); if (st?.s && st.last) cards.push({ it, st, sec: s.id }); } }
  const tg = coursePlan(c.id).target, toExam = tg ? daysBetween(dayKey(), tg) : null;
  const D = toExam && toExam > days && toExam <= 90 ? toExam : days, out = [];
  for (let d = 0; d <= D; d++) {
    const t = now + d * DAY; let sum = 0, v = 0, below = 0;
    for (const x of cards) { const r = retr(Math.max(0, (t - x.st.last) / DAY), x.st.s); sum += r; v += r * (1 - r); if (r < target) below++; }
    const n = cards.length || 1, m = sum / n, sd = Math.sqrt(v) / n;
    out.push({ d, mean: m, lo: Math.max(0, m - 1.2816 * sd), hi: Math.min(1, m + 1.2816 * sd), below });
  }
  const secs = new Map(); // 每节平均回忆概率第一次低于目标的那天
  for (const x of cards) { const o = secs.get(x.sec) || { n: 0, st: [] }; o.n++; o.st.push(x.st); secs.set(x.sec, o); }
  const soon = [...secs].map(([sid, o]) => { let day = null; for (let d = 0; d <= D && day == null; d++) { const t = now + d * DAY, m = o.st.reduce((a, st) => a + retr(Math.max(0, (t - st.last) / DAY), st.s), 0) / o.n; if (m < target) day = d; } return { sec: SECS.get(sid), n: o.n, day }; })
    .filter(x => x.day != null).sort((a, b) => a.day - b.day);
  return { n: cards.length, target, days: out, D, exam: toExam != null && toExam >= 0 && toExam <= D ? toExam : null, soon };
}
/* 记忆曲线：每次复习把回忆概率拉回 1，之后按稳定度 s 下降。
   第 k 次复习前记下了预测的回忆概率 r 和距上次的天数 Δ，可以精确反推这段的稳定度：s = FF·Δ / (r^(1/DEC) − 1)。
   最后一段用当前的记忆状态，往后再推 30 天。第一条记录之前的部分无法还原，不画。 */
function memoryTrace(it) {
  const at = attOf(it.id).filter(r => r.g), st = getSt(it), segs = [], pts = [], now = Date.now();
  for (let k = 0; k < at.length; k++) {
    const r = at[k], prev = at[k - 1];
    if (prev && r.r != null && r.r > 0 && r.r < 1) { const dt = (r.t - prev.t) / DAY; if (dt > 1e-3) segs.push({ t0: prev.t, t1: r.t, s: FF * dt / (Math.pow(r.r, 1 / DEC) - 1) }); }
    pts.push({ t: r.t, r: r.r ?? null, ok: r.ok ?? (r.g > 1), g: r.g });
  }
  if (st?.s && st.last) segs.push({ t0: st.last, t1: now + 30 * DAY, s: st.s, future: now });
  return { segs, pts, st, from: segs.length ? Math.min(...segs.map(s => s.t0)) : now, to: now + 30 * DAY, now, partial: !at.length || at[0].r != null };
}
