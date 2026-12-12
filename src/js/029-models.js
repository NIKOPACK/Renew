/* ============ 按你的记录拟合的模型：FSRS 参数个性化、PFA 答对预测 ============ */
/* 两者都只在本机拟合，并用留出数据检验：比默认模型更准才启用，否则保持默认。 */
const MODEL_MIN = { fsrs: 400, pfa: 300 };
const bce = (y, p) => { p = Math.min(1 - 1e-4, Math.max(1e-4, p)); return -(y * Math.log(p) + (1 - y) * Math.log(1 - p)); };
const hashSplit = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 5 === 0; }; // 约 20% 的卡片留作检验

/* ---- FSRS：用完整记录下来的卡片（第一次作答就在记录里）重放评分，比较预测的回忆概率与实际 ---- */
function fsrsHistories() {
  const by = new Map();
  for (const r of attAll()) { if (!r.id || !r.g || r.m === 'paper' && r.k) continue; const l = by.get(r.id); l ? l.push(r) : by.set(r.id, [r]); }
  const out = [];
  for (const [id, l] of by) if (l[0].r == null && l.length >= 2) out.push({ id, l }); // 第一次作答时还没有记忆状态 = 从头记录
  return out;
}
function prepFsrsHistory(h) {
  if (h._prep) return h._prep;
  const l = h.l, len = l.length;
  const gs = new Uint8Array(len), dts = new Float64Array(len), evals = new Uint8Array(len);
  const d11 = new Float64Array(len), dPow = new Float64Array(len);
  const w4 = W[4], w5 = W[5], w6 = W[6], w7 = W[7], w74 = w7 * w4, w71 = 1 - w7, nw12 = -W[12];
  let prevT = 0, prevDay = '', d = 0;
  for (let i = 0; i < len; i++) {
    const r = l[i], dk = dayKey(r.t), g = r.g;
    gs[i] = g;
    if (i === 0) {
      d = w4 - (g - 3) * w5;
      if (d < 1) d = 1; else if (d > 10) d = 10;
    } else {
      dts[i] = Math.max(0, (r.t - prevT) / DAY);
      evals[i] = dk !== prevDay ? 1 : 0;
      d11[i] = 11 - d;
      dPow[i] = Math.pow(d, nw12);
      d = w74 + w71 * (d - w6 * (g - 3));
      if (d < 1) d = 1; else if (d > 10) d = 10;
    }
    prevT = r.t; prevDay = dk;
  }
  return (h._prep = { len, g0: len ? gs[0] : 0, gs, dts, evals, d11, dPow });
}
/* 重放一组卡片，返回平均对数损失和预测次数；只评估隔天以上的复习（当天重做不算预测） */
function fsrsLossRaw(hs, w) {
  const w4 = w[4], w5 = w[5], w6 = w[6], w7 = w[7], w74 = w7 * w4, w71 = 1 - w7;
  const ew8 = Math.exp(w[8]), nw9 = -w[9], w10 = w[10], w11 = w[11], nw12 = -w[12], w13 = w[13], w14 = w[14], w15 = w[15], w16 = w[16];
  const useDefD = w4 === W[4] && w5 === W[5] && w6 === W[6] && w7 === W[7] && w[12] === W[12];
  const ff = FF, dec = DEC, isNegHalf = dec === -.5;
  const sqrt = Math.sqrt, pow = Math.pow, exp = Math.exp, log = Math.log;
  let ll = 0, n = 0;
  for (let hi = 0; hi < hs.length; hi++) {
    const p = hs[hi]._prep || prepFsrsHistory(hs[hi]);
    const len = p.len;
    if (len < 2) continue;
    const gs = p.gs, dts = p.dts, evals = p.evals;
    const g0 = gs[0];
    let s = w[g0 - 1];
    if (useDefD) {
      const d11 = p.d11, dPow = p.dPow;
      for (let i = 1; i < len; i++) {
        const g = gs[i], base = 1 + ff * dts[i] / s;
        const r = isNegHalf ? 1 / sqrt(base) : pow(base, dec);
        if (evals[i]) {
          const pr = r < 1e-4 ? 1e-4 : r > 1 - 1e-4 ? 1 - 1e-4 : r;
          ll -= log(g > 1 ? pr : 1 - pr);
          n++;
        }
        const ns = g === 1
          ? w11 * dPow[i] * (pow(s + 1, w13) - 1) * exp((1 - r) * w14)
          : s * (1 + ew8 * d11[i] * pow(s, nw9) * (exp((1 - r) * w10) - 1) * (g === 2 ? w15 : 1) * (g === 4 ? w16 : 1));
        s = ns < .1 ? .1 : ns;
      }
    } else {
      let d = w4 - (g0 - 3) * w5;
      if (d < 1) d = 1; else if (d > 10) d = 10;
      for (let i = 1; i < len; i++) {
        const g = gs[i], base = 1 + ff * dts[i] / s;
        const r = isNegHalf ? 1 / sqrt(base) : pow(base, dec);
        if (evals[i]) {
          const pr = r < 1e-4 ? 1e-4 : r > 1 - 1e-4 ? 1 - 1e-4 : r;
          ll -= log(g > 1 ? pr : 1 - pr);
          n++;
        }
        let nd = w74 + w71 * (d - w6 * (g - 3));
        if (nd < 1) nd = 1; else if (nd > 10) nd = 10;
        const ns = g === 1
          ? w11 * pow(d, nw12) * (pow(s + 1, w13) - 1) * exp((1 - r) * w14)
          : s * (1 + ew8 * (11 - d) * pow(s, nw9) * (exp((1 - r) * w10) - 1) * (g === 2 ? w15 : 1) * (g === 4 ? w16 : 1));
        d = nd;
        s = ns < .1 ? .1 : ns;
      }
    }
  }
  return { sum: ll, n };
}
function fsrsLoss(hs, w) {
  const r = fsrsLossRaw(hs, w);
  return { ll: r.n ? r.sum / r.n : null, n: r.n };
}
/* 坐标搜索：在对数尺度上调整初始稳定度、稳定度增长和遗忘后稳定度这几个最影响间隔的参数 */
const FIT_IDX = [0, 1, 2, 3, 8, 11];
function fitFsrs() {
  const hs = fsrsHistories();
  for (let i = 0; i < hs.length; i++) prepFsrsHistory(hs[i]);
  const train = [], test = [], byG0 = [[], [], [], []];
  for (let i = 0; i < hs.length; i++) {
    const h = hs[i];
    if (hashSplit(h.id)) test.push(h);
    else { train.push(h); const g0 = h._prep.g0; if (g0 >= 1 && g0 <= 4) byG0[g0 - 1].push(h); }
  }
  const base = fsrsLoss(hs, W); if (base.n < MODEL_MIN.fsrs) return { ok: false, n: base.n, need: MODEL_MIN.fsrs };
  const reg = c => FIT_IDX.reduce((s, i) => s + Math.log(c[i] / W[i]) ** 2, 0) * .004; // 轻微拉向默认参数，防止数据少时过拟合
  let w = [...W];
  let bSum = [0, 0, 0, 0], bN = [0, 0, 0, 0], totalN = 0;
  for (let b = 0; b < 4; b++) { const r = fsrsLossRaw(byG0[b], w); bSum[b] = r.sum; bN[b] = r.n; totalN += r.n; }
  let best = totalN ? (bSum[0] + bSum[1] + bSum[2] + bSum[3]) / totalN + reg(w) : Infinity;
  const STEPS = [.5, .7, .85, 1.18, 1.4, 2], LIM = { 0: [.05, 30], 1: [.1, 60], 2: [.2, 120], 3: [.5, 365], 8: [.3, 3.5], 11: [.3, 6] };
  for (let pass = 0; pass < 3; pass++) {
    let improved = false;
    for (const i of FIT_IDX) {
      if (i < 4 && !bN[i]) continue;
      for (const k of STEPS) {
        const nv = Math.min(LIM[i][1], Math.max(LIM[i][0], w[i] * k));
        if (nv === w[i]) continue;
        const c = [...w]; c[i] = nv;
        if (i < 4) for (let j = 1; j < 4; j++) c[j] = Math.max(c[j], c[j - 1]); // 初始稳定度保持递增
        const nextSum = bSum.slice();
        if (i < 4) {
          for (let b = 0; b < 4; b++) if (c[b] !== w[b] && bN[b]) nextSum[b] = fsrsLossRaw(byG0[b], c).sum;
        } else {
          for (let b = 0; b < 4; b++) if (bN[b]) nextSum[b] = fsrsLossRaw(byG0[b], c).sum;
        }
        const v = totalN ? (nextSum[0] + nextSum[1] + nextSum[2] + nextSum[3]) / totalN + reg(c) : Infinity;
        if (v < best - 1e-6) { best = v; w = c; bSum = nextSum; improved = true; }
      }
    }
    if (!improved) break;
  }
  const t0 = fsrsLoss(test, W), t1 = fsrsLoss(test, w);
  const better = t0.n >= 60 && t1.ll < t0.ll * .99;
  return { ok: better, n: base.n, testN: t0.n, ll0: t0.ll, ll1: t1.ll, w: better ? w.map(x => +x.toFixed(4)) : null };
}

/* ---- PFA：按小节，答对概率 = σ(小节难度 + γ·ln(1+之前答对次数) + ρ·ln(1+之前答错次数)) ---- */
function pfaRows(cid) {
  const cnt = new Map(), rows = [];
  for (const r of attAll()) {
    if (r.ok === undefined || !r.first || r.c !== cid || r.self) continue;
    const sid = r.id ? ITEMS.get(r.id)?.sec : r.s; if (!sid || !SECS.has(sid)) continue;
    const c = cnt.get(sid) || { s: 0, f: 0, a: 0, b: 0, t: r.t };
    const dec = Math.pow(.5, Math.max(0, r.t - c.t) / DAY / MASTERY.half); c.a *= dec; c.b *= dec; c.t = r.t; // 学情页掌握度（Beta）的计数，按时间增量衰减
    for (let k = 0; k < (r.k || 1); k++) { rows.push({ sid, y: r.ok ? 1 : 0, s: c.s, f: c.f, base: (1 + c.a) / (2 + c.a + c.b) }); r.ok ? (c.s++, c.a++) : (c.f++, c.b++); }
    cnt.set(sid, c);
  }
  return rows.length > 6000 ? rows.slice(-6000) : rows;
}
const sigm = z => 1 / (1 + Math.exp(-z));
function pfaFit(rows, iters = 400) {
  const sids = [], sidIdx = new Map(), n = rows.length;
  const idx = new Int32Array(n), y = new Uint8Array(n), ls = new Float64Array(n), lf = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = rows[i];
    let k = sidIdx.get(x.sid);
    if (k === undefined) { k = sids.length; sidIdx.set(x.sid, k); sids.push(x.sid); }
    idx[i] = k; y[i] = x.y; ls[i] = Math.log1p(x.s); lf[i] = Math.log1p(x.f);
  }
  const m = sids.length, bv = new Float64Array(m), gb = new Float64Array(m);
  let g = 0, rho = 0; const lr = .1, L2 = .05, invN = 1 / (n || 1), exp = Math.exp;
  for (let it = 0; it < iters; it++) {
    gb.fill(0); let gg = 0, gr = 0;
    for (let i = 0; i < n; i++) {
      const k = idx[i], lsi = ls[i], lfi = lf[i];
      const p = 1 / (1 + exp(-(bv[k] + g * lsi + rho * lfi))), e = p - y[i];
      gb[k] += e; gg += e * lsi; gr += e * lfi;
    }
    for (let k = 0; k < m; k++) bv[k] -= lr * (gb[k] * invN * 20 + L2 * bv[k]);
    g -= lr * gg * invN * 5; rho -= lr * gr * invN * 5;
  }
  const b = new Map();
  for (let k = 0; k < m; k++) b.set(sids[k], bv[k]);
  return { b, g, rho, p: x => sigm((b.get(x.sid) || 0) + g * Math.log1p(x.s) + rho * Math.log1p(x.f)) };
}
/* 基线：学情页用的 Beta 掌握度（同样的半衰期），按时间顺序只用之前的作答 */
const betaPred = x => x.base;
function fitPfa(cid) {
  const rows = pfaRows(cid); if (rows.length < MODEL_MIN.pfa) return { ok: false, n: rows.length, need: MODEL_MIN.pfa };
  const cut = Math.floor(rows.length * .8), train = rows.slice(0, cut), test = rows.slice(cut), m = pfaFit(train);
  const ll1 = test.reduce((s, x) => s + bce(x.y, m.p(x)), 0) / test.length, ll0 = test.reduce((s, x) => s + bce(x.y, betaPred(x)), 0) / test.length;
  const ok = ll1 < ll0 * .98;
  return { ok, n: rows.length, testN: test.length, ll0, ll1, ...(ok ? { b: Object.fromEntries([...m.b].map(([k, v]) => [k, +v.toFixed(4)])), g: +m.g.toFixed(4), rho: +m.rho.toFixed(4) } : {}) };
}
/* 学情页打开时调用：每 7 天或作答增加 20% 以上时重新拟合，结果存在学习计划里 */
function refreshModels(force) {
  const pl = plan(), fit = pl.fit ||= {}, n = attAll().length, now = Date.now();
  if (!force && fit.at && now - fit.at < 7 * DAY && n < (fit.n || 0) * 1.2) return fit;
  const f = fitFsrs();
  fit.fsrs = { ok: f.ok, n: f.n, need: f.need, testN: f.testN, ll0: f.ll0, ll1: f.ll1 };
  if (f.ok && !pl.fsrsOff) pl.fsrsW = f.w; else delete pl.fsrsW;
  fit.pfa = {}; for (const c of shownCourses()) { const p = fitPfa(c.id); if (p.n) fit.pfa[c.id] = p; }
  fit.at = now; fit.n = n; saveState(); return fit;
}
/* PFA 启用时：预测这一节下一题答对的概率（用于给薄弱点排序）；按课程和作答版本缓存计数，避免反复全表扫描 */
let _pfaCache = { ver: -1, byCourse: new Map() };
function pfaNext(cid, sid) {
  const m = plan().fit?.pfa?.[cid]; if (!m?.ok || !m.b) return null;
  if (_pfaCache.ver !== Att.ver) _pfaCache = { ver: Att.ver, byCourse: new Map() };
  let bySec = _pfaCache.byCourse.get(cid);
  if (!bySec) {
    bySec = new Map();
    for (const r of attAll()) {
      if (!r.first || r.ok === undefined || r.self || r.c !== cid) continue;
      const k = r.id ? ITEMS.get(r.id)?.sec : r.s; if (!k) continue;
      let o = bySec.get(k); if (!o) { o = [0, 0]; bySec.set(k, o); }
      o[r.ok ? 0 : 1] += r.k || 1;
    }
    _pfaCache.byCourse.set(cid, bySec);
  }
  const [s, f] = bySec.get(sid) || [0, 0];
  return sigm((m.b[sid] || 0) + m.g * Math.log1p(s) + m.rho * Math.log1p(f));
}
