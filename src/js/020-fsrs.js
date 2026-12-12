/* ============ FSRS 间隔重复 ============ */
const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const FF = 19 / 81, DEC = -0.5;
const validFsrsW = w => Array.isArray(w) && w.length === W.length && w.every(Number.isFinite)
  && w[0] >= .05 && w[1] >= .05 && w[2] >= .05 && w[3] >= .05 && w[4] > 0 && w[11] > 0 && w[15] > 0 && w[16] > 0;
const Wp = () => { const w = S()?.plan?.fsrsW; return validFsrsW(w) ? w : W; };
const clampD = d => Math.min(10, Math.max(1, d));
const retr = (t, s) => Math.pow(1 + FF * t / s, DEC);
const ivlDays = (s, r) => s / FF * (Math.pow(r, 1 / DEC) - 1);
/* w：FSRS 参数，默认用按你的记录个性化过的参数（见 029-models.js），没有就用默认参数 */
/** @param {CardState | null} prev @param {number} g 评分 1–4 @returns {CardState} */
function schedule(prev, g, now = Date.now(), w = Wp()) {
  const pw = validFsrsW(w) ? w : W;
  const gr = g === 1 || g === 2 || g === 3 || g === 4 ? g : Math.min(4, Math.max(1, Math.round(Number(g) || 3)));
  const rawRet = Number(plan().retention);
  const ret = Number.isFinite(rawRet) && rawRet > 0 && rawRet < 1 ? rawRet : .9;
  const n = prev ? { ...prev } : { reps: 0, lapses: 0 };
  delete n.ext; if (gr === 1) { delete n.cl; delete n.won; } // 已移出 / 已攻克的错题，再答错才回到错题本
  if (!prev || !prev.last) {
    n.s = Math.max(.05, pw[gr - 1]);
    n.d = clampD(pw[4] - (gr - 3) * pw[5]);
  } else {
    const prevS = Number.isFinite(prev.s) && prev.s > 0 ? prev.s : pw[2];
    const prevD = clampD(Number.isFinite(prev.d) ? prev.d : pw[4]);
    const t = Math.max(0, (now - prev.last) / DAY), r = retr(t, prevS);
    n.d = clampD(pw[7] * pw[4] + (1 - pw[7]) * (prevD - pw[6] * (gr - 3)));
    const nextS = gr === 1
      ? pw[11] * Math.pow(prevD, -pw[12]) * (Math.pow(prevS + 1, pw[13]) - 1) * Math.exp((1 - r) * pw[14])
      : prevS * (1 + Math.exp(pw[8]) * (11 - prevD) * Math.pow(prevS, -pw[9]) * (Math.exp((1 - r) * pw[10]) - 1) * (gr === 2 ? pw[15] : 1) * (gr === 4 ? pw[16] : 1));
    n.s = Number.isFinite(nextS) && nextS > .1 ? nextS : .1;
  }
  n.reps = (prev?.reps || 0) + 1; n.last = now; n.lr = gr;
  if (gr === 1) { n.lapses = (prev?.lapses || 0) + 1; n.due = now + 10 * 60e3; n.ivl = 0; }
  else { const d = Math.max(1, Math.round(ivlDays(n.s, ret))); n.ivl = d; n.due = dayStart(now) + d * DAY; }
  return n;
}
/** @type {(cid: string) => SrsDoc} */
const srsDoc = cid => Store.docs['srs/' + cid] ||= { c: {} };
/** @type {(it: any) => CardState | null} */
const getSt = it => srsDoc(it.course).c[it.id] || null;
/** @param {any} it @param {CardState | null} st */
function setSt(it, st) { const d = srsDoc(it.course); if (st) d.c[it.id] = st; else delete d.c[it.id]; }
const saveSrs = cid => Store.put('srs/' + cid, srsDoc(cid));
