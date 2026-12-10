/* ============ 学情：记录页的学情卡与学情页 ============ */
/* 数字全部来自本机的作答记录（027-attempts、028-mastery）；AI 分析只能引用这些数字（097-diagnose） */
function insightRow() {
  const cs = shownCourses().map(courseInsight).filter(x => x.rows.length || x.n);
  if (!cs.length) return '';
  const weak = cs.reduce((n, x) => n + x.weak.length, 0);
  return `<button class="rowi" id="rv-ins"><span class="tico" style="--c:var(--mm)">${tileIco('insight')}</span><span class="grow"><div class="t">学情</div></span>${weak ? `<span class="pill bad">${ico('alert')}${weak}</span>` : ''}${ico('chev', 'chev')}</button>`;
}
/* 练某个薄弱点：知识点 → 先看知识点卡，再做关联的题；小节 → 先做错过的题 */
function weakItems(x) {
  if (x.it) { const qs = kpQuestions(x.it).all; return [x.it, ...(qs.length ? orderPracticeQs(qs) : secQs(SECS.get(x.it.sec)))]; }
  const qs = secQs(x.sec), w = qs.filter(q => getSt(q)?.lapses && !getSt(q).cl);
  return [...w, ...qs.filter(q => !w.includes(q))];
}
function practiceWeak(x, lab = '补弱') { const ids = weakItems(x).map(it => it.id); if (!ids.length) return toast('这里还没有题目'); go('session', { kind: 'items', ids, lab }); }
const weakTitle = x => x.it ? x.it.title || plain(x.it.q).slice(0, 18) : x.sec.title;
const mTag = st => `<span class="mtag"><i style="background:${st === 'none' ? 'var(--ink-3)' : M_COLOR[st]}"></i>${M_LABEL[st]}</span>`;
const INS_TABS = [['map', '概览', 'insight'], ['mem', '记忆', 'hourglass'], ['prog', '进步', 'chart']];
/** @param {{ course?: string, tab?: string, all?: boolean }} [o] */
function viewInsight({ course, tab = 'map', all = false } = {}) {
  const v = $('#view'), list = shownCourses().map(courseInsight).filter(x => x.rows.length || x.n || askStats(x.c.id).sec.size || forgetForecast(x.c, 0).n);
  if (!list.length) { v.innerHTML = appbar('学情') + `<div class="wrap wide"><div class="empty">${tileIco('insight')}<b>还没有作答记录</b></div></div>`; $('[data-back]', v).onclick = back; return; }
  if (!INS_TABS.some(t => t[0] === tab)) tab = 'map';
  const cur = list.find(x => x.c.id === course) || list[0], c = cur.c, top = Nav.stack[Nav.stack.length - 1]; top.params = { course: c.id, tab, all };
  const fix = fixList(c, cur), body = tab === 'mem' ? memTab(c) : tab === 'prog' ? progTab(c) : mapTab(c, cur, fix, all);
  v.innerHTML = appbar('') + `<div class="wrap wide"><div class="stack">
  <header style="padding:4px 4px 0"><div class="eyebrow" style="color:${c.color}">学情</div><h1 class="phead">${esc(c.title)}</h1></header>
  ${list.length > 1 ? `<div class="chips">${list.map(x => `<button class="chip" data-ic="${x.c.id}" aria-pressed="${x.c.id === c.id}"><i class="cdot" style="--c:${x.c.color}"></i>${esc(x.c.title)}</button>`).join('')}</div>` : ''}
  <div class="seg" id="in-tab">${INS_TABS.map(([k, l, i]) => `<button data-t="${k}" aria-pressed="${tab === k}">${ico(i)}${l}</button>`).join('')}</div>
  ${body}
  ${(n => n ? `<div class="group"><button class="rowi" id="in-asks"><span class="grow"><div class="t">${ico('chat')}提问记录</div></span><span class="r num">${n}</span>${ico('chev', 'chev')}</button></div>` : '')(askLive().filter(r => r.c === c.id).length)}
  </div></div>`;
  $('#in-asks', v)?.addEventListener('click', () => go('wrongbook', { tab: 'ask', course: c.id }));
  const set = (o, anim) => { top.params = { course: c.id, tab, all, ...o }; Nav.fx = null; refresh(); anim?.(); };
  $('[data-back]', v).onclick = back;
  $$('[data-ic]', v).forEach(b => b.onclick = () => set({ course: b.dataset.ic, all: false }, () => { const st = $('#view .stack'); if (st) { st.classList.add('sub-anim'); Motion.rise([...st.children].slice(2), { y: 8, d: 280, step: 30 }); } }));
  $$('#in-tab button', v).forEach(b => b.onclick = () => {
    const dir = Math.sign(INS_TABS.findIndex(t => t[0] === b.dataset.t) - INS_TABS.findIndex(t => t[0] === tab)) || 1;
    set({ tab: b.dataset.t }, () => { const tb = $('#in-tab'); if (!tb) return; const els = []; for (let n = tb.nextElementSibling; n; n = n.nextElementSibling) els.push(n); tb.parentElement.classList.add('sub-anim'); Motion.swap(els, dir); });
  });
  $$('[data-fx]', v).forEach(b => b.onclick = () => practiceWeak(fix[+b.dataset.fx], '补弱'));
  $$('[data-fo]', v).forEach(b => b.onclick = () => secSheet(fixSec(fix[+b.dataset.fo])));
  $('#in-all')?.addEventListener('click', () => set({ all: !all }));
  $$('[data-is]', v).forEach(b => b.onclick = () => go('section', { id: b.dataset.is }));
  $$('[data-km]', v).forEach(b => b.onclick = () => secSheet(SECS.get(b.dataset.km)));
  $$('[data-rv]', v).forEach(b => b.onclick = () => reviewSec(SECS.get(b.dataset.rv)));
  bindReport($('#in-report', v), c);
  bindCharts(v);
}
/* 要补的：薄弱的点，加上问过 AI 两次以上、还没掌握的小节（合成一个列表，不再分两块） */
const fixSec = x => x.it ? SECS.get(x.it.sec) : x.sec;
function fixList(c, cur) {
  const out = [...cur.weak], has = new Set(out.map(x => fixSec(x).id)), ak = askStats(c.id).sec;
  for (const x of askedRows(c)) if (x.n >= 2 && x.m.st !== 'good' && !has.has(x.sec.id)) { out.push({ sec: x.sec, ...x.m, asked: true }); has.add(x.sec.id); }
  return out.map(x => ({ ...x, asks: ak.get(fixSec(x).id)?.n || 0 }));
}
function fixRow(x, i) {
  const sec = fixSec(x), why = x.asked ? `${ico('chat')}提问 <span class="num">${x.asks}</span> 次` : `${ico('x')}<span class="num">${x.raw - x.ok}/${x.raw}</span> 答错${x.asks ? ` · ${ico('chat')}<span class="num">${x.asks}</span>` : ''}`;
  return `<div class="rowi wrow"><button class="grow wr-t" data-fo="${i}"><div class="t">${esc(weakTitle(x))}</div><div class="m">${x.it ? `<span class="ell">${esc(sec.title)}</span> · ` : ''}${why}</div></button><button class="play sm" data-fx="${i}" aria-label="练这里">${ico('play', '', 'fill')}</button></div>`;
}
/* ---- 概览：知识地图 → 要补的 → AI 分析 ---- */
function mapTab(c, cur, fix, all) {
  const shown = all ? fix : fix.slice(0, 4);
  return `${knowledgeMap(c, cur)}
  <div class="gh"><b>待加强</b>${fix.length > 4 ? `<button class="link" id="in-all">${all ? '收起' : `全部 <span class="num">${fix.length}</span>`}</button>` : ''}</div>
  ${fix.length ? `<div class="group">${shown.map(fixRow).join('')}</div>` : `<div class="card empty-s">${ico('check')}${cur.cnt.none === cur.rows.length ? '数据不足' : '暂无'}</div>`}
  <div class="gh"><b>AI 分析</b></div><div id="in-report">${reportBlock(c)}</div>`;
}
/* 知识地图：按章分组，每节一个色块。颜色表示掌握状态（另有 ✓ / ! 图标），数据不足为斜线纹理，未学为空框；右上角是问过 AI 的次数 */
function knowledgeMap(c, cur) {
  const byId = new Map(cur.rows.map(x => [x.sec.id, x])), ak = askStats(c.id).sec;
  let ki = 0;
  return `<div class="card kmap">${c.chapters.map(ch => `<div class="km-ch"><div class="km-h"><b>${esc(chapShort(ch))}</b><span>${esc(ch.title.replace(/^第\s*\d+\s*章\s*/, ''))}</span></div><div class="km-g">${ch.sections.map(s => {
    const x = byId.get(s.id), st = S().sec[s.id] === 'skip' ? 'skip' : x ? x.st : 'new', a = ak.get(s.id), no = (s.title.match(/^\s*(\d+(?:\.\d+)*)/) || [])[1] || '', name = s.title.replace(/^\s*\d+(?:\.\d+)*\s*/, '');
    const lab = { new: '未学', skip: '暂不学' }[st] || M_LABEL[st];
    return `<button class="km-t km-${st}" data-km="${s.id}" style="--i:${ki++}" aria-label="${esc(s.title)}：${lab}${x && x.st !== 'none' ? '，掌握度约 ' + Math.round(x.p * 100) + '%' : ''}${a ? '，提问 ' + a.n + ' 次' : ''}">${a ? `<span class="km-a">${ico('chat')}${a.n}</span>` : ''}<b>${st === 'good' ? ico('check', 'km-i') : st === 'weak' ? ico('alert', 'km-i') : ''}${esc(no)}</b><span>${esc(name || s.title)}</span></button>`;
  }).join('')}</div></div>`).join('')}<div class="km-leg">${['good', 'mid', 'weak', 'none'].filter(k => cur.cnt[k]).map(k => `<span><i class="km-sw km-${k}"></i>${M_LABEL[k]} <b class="num">${cur.cnt[k]}</b></span>`).join('')}<span><i class="km-sw km-new"></i>未学</span>${ak.size ? `<span>${ico('chat')}有提问</span>` : ''}</div></div>`;
}
/* 点地图上的一节：掌握度、记忆、提问，以及可以直接做的事 */
function secSheet(sec) {
  if (!sec) return; const m = secMastery(sec), a = askStats(sec.course).sec.get(sec.id), pc = v => v == null ? '—' : Math.round(v * 100) + '%';
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px">
    <div class="kp3 ss3"><div><b>${m.st === 'none' ? '—' : pc(m.p)}</b><span>${mTag(m.st)}</span></div><div><b class="num">${m.raw ? m.ok + '/' + m.raw : '—'}</b><span>${ico('check')}答对</span></div><div><b>${pc(m.mem)}</b><span>${ico('hourglass')}记忆</span></div></div>
    ${m.st === 'none' ? `<div class="small" style="margin:0">${ico('clock')}数据不足，暂无法判断</div>` : ''}
    ${a ? `<div class="small" style="margin:0">${ico('chat')}向 AI 提问 ${a.n} 次${a.confs.length ? '：' + esc(a.confs.slice(-2).join('；')) : ''}</div>` : ''}
    <div class="acts"><button class="btn pri" id="ss-p">${ico('play', '', 'fill')}练习本节</button><button class="btn" id="ss-o">${ico('list')}打开小节</button></div></div>`);
  const s = sheet(sec.title, body);
  $('#ss-p', body).onclick = () => { s.close(); practiceWeak({ sec }); };
  $('#ss-o', body).onclick = () => { s.close(); go('section', { id: sec.id }); };
}
/* ---- 记忆：遗忘预测 + 最先忘的小节 + 预测准确度 + 个性化 ---- */
function memTab(c) {
  const F = forgetForecast(c), pc = v => Math.round(v * 100) + '%';
  if (!F.n) return `<div class="card empty-s">${ico('clock')}还没有学过的卡片</div>`;
  const at = d => F.days[Math.min(Math.max(0, d), F.D)], band = F.n >= 5;
  // 纵轴：从数据最低处往下取整到 20% 的整数倍（最多从 0 开始），每 20% 一条细网格线
  const minY = Math.min(...F.days.map(p => band ? p.lo : p.mean), F.target), y0 = Math.max(0, Math.floor((minY - .04) * 5) / 5);
  const yTicks = []; for (let y = y0; y <= 1.0001; y += .2) yTicks.push([+y.toFixed(2), pc(y)]);
  const d7 = F.exam != null && F.exam > 0 && F.exam < 7 ? F.exam : 7, xt = [[0, '今天'], ...[7, 14].filter(d => d < F.D - 3).map(d => [d, d + '天']), [F.D, F.D + '天']];
  const end = F.days[F.D], cross = F.days.find(p => p.d > 0 && p.mean < F.target), C = 'var(--mm)';
  const chart = chartLine({ label: `未复习情况下，未来 ${F.D} 天的预计记忆保持率`, x0: 0, x1: F.D, y0, y1: 1, yTicks, xTicks: xt, padR: 40,
    bands: band ? [{ pts: F.days.map(p => [p.d, p.lo, p.hi]), color: C }] : [], areas: band ? [] : [{ pts: F.days.map(p => [p.d, p.mean]), color: C }],
    lines: [{ pts: F.days.map(p => [p.d, p.mean]), color: C }],
    dots: [{ x: 0, y: F.days[0].mean, color: C }, ...(cross && F.days[0].mean >= F.target ? [{ x: cross.d, y: cross.mean, color: C, hollow: true }] : []), { x: F.D, y: end.mean, color: C }],
    notes: [{ x: F.D, y: end.mean, text: pc(end.mean), dx: 8, dy: 4, strong: true }, ...(cross && F.days[0].mean >= F.target ? [{ x: cross.d, y: y0, text: `第 ${cross.d} 天低于目标`, dx: 6, dy: -7 }] : [])],
    hrefs: [{ y: F.target, label: '目标 ' + pc(F.target) }], vrefs: F.exam != null && F.exam > 0 ? [{ x: F.exam, label: '考试' }] : [],
    guides: cross && F.days[0].mean >= F.target ? [{ x: cross.d, y: cross.mean }] : [],
    snap: F.days.map(p => p.d), tip: d => { const p = at(d); return [[pc(p.mean), `${d ? d + ' 天后' : '今天'}预计保持率`], [String(p.below), '张低于目标']]; } });
  return `<div class="card mem-head"><b class="num">${at(d7).below}</b><span>${F.exam != null && d7 === F.exam ? '考试当天' : '7 天后'}低于目标记忆率的卡片<small>按未复习估算 · 共 ${F.n} 张</small></span></div>
  <div class="card card-in">${chart}</div>
  ${F.soon.length ? `<div class="gh"><b>即将遗忘</b></div><div class="group">${F.soon.slice(0, 3).map(x => `<div class="rowi wrow"><button class="grow wr-t" data-is="${x.sec.id}"><div class="t">${esc(x.sec.title)}</div><div class="m">${ico('clock')}${x.day === 0 ? '已低于目标' : `<span class="num">${x.day}</span> 天后低于目标`}</div></button><button class="play sm" data-rv="${x.sec.id}" aria-label="复习这节">${ico('play', '', 'fill')}</button></div>`).join('')}</div>` : ''}`;
}
/* 复习一节：按当前回忆概率从低到高 */
function reviewSec(sec) {
  const now = Date.now(), its = secItems(sec).filter(getSt).map(it => [retr(Math.max(0, (now - getSt(it).last) / DAY), getSt(it).s || 1), it]).sort((a, b) => a[0] - b[0]).map(x => x[1].id);
  if (!its.length) return toast('这节还没有学过的卡片'); go('session', { kind: 'items', ids: its, lab: '复习' });
}
/* ---- 进步：之前 vs 现在的掌握度 + 每周正确率 ---- */
function progTab(c) {
  const rows = progressRows(c, 28).filter(r => r.d != null).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 8), wk = weeklyAcc(c.id), hasWk = wk.some(w => w.n), lastWk = wk.at(-1);
  return `<div class="gh"><b>掌握度变化</b><span>4 周前 → 现在</span></div>
  ${rows.length ? `<div class="card card-in">${dumbbellRows(rows.map(r => ({ label: r.sec.title, a: r.a.p, b: r.b.p, st: r.b.st, attr: `data-is="${r.sec.id}"` })), { aLabel: '4 周前', bLabel: '现在', color: r => M_COLOR[r.st] || 'var(--mm)' })}</div>` : `<div class="card empty-s">${ico('clock')}数据不足（需积累 4 周的作答）</div>`}
  ${hasWk ? `<div class="gh"><b>每周正确率</b>${lastWk?.n ? `<span>本周 ${lastWk.ok}/${lastWk.n} 题</span>` : ''}</div><div class="card card-in"><div class="wk">${wk.map((w, i) => `<div class="c ${w.n ? '' : 'z'}" title="${dayKey(w.from)}：${w.ok}/${w.n}"><b>${w.n ? Math.round(w.ok / w.n * 100) + '%' : ''}</b><i style="height:${w.n ? Math.max(6, Math.round(w.ok / w.n * 64)) : 3}px"></i><span>${i === wk.length - 1 ? '本周' : (wk.length - 1 - i) + '周前'}</span></div>`).join('')}</div></div>` : ''}`;
}
/* ---- 卡片的记忆曲线（卡片菜单里打开） ---- */
function memorySheet(it) {
  const T = memoryTrace(it), target = plan().retention || .9, pc = v => Math.round(v * 100) + '%';
  if (!T.segs.length) return toast('这张卡还没有记忆记录');
  const x0 = T.from, D = (T.to - x0) / DAY, X = t => (t - x0) / DAY, past = [], fut = [];
  const rAt = t => { const s = [...T.segs].reverse().find(g => t >= g.t0 && t <= g.t1); return s ? retr(Math.max(0, (t - s.t0) / DAY), s.s) : null; };
  T.segs.forEach((g, k) => {
    const N = 32, prev = T.segs[k - 1];
    if (prev && Math.abs(prev.t1 - g.t0) > 1e3) past.push(null); // 和上一段接不上（中间缺记录）时断开；接得上时画出复习那一刻跳回 100% 的竖线
    for (let i = 0; i <= N; i++) { const t = g.t0 + (g.t1 - g.t0) * i / N, p = [X(t), retr(Math.max(0, (t - g.t0) / DAY), g.s)]; if (g.future && t > g.future) { if (!fut.length) fut.push([X(g.future), rAt(g.future)]); fut.push(p); } else past.push(p); }
  });
  const dots = [...T.pts.filter(p => p.r == null && p.t >= x0 - 1e3).map(p => ({ x: X(p.t), y: 1, color: 'var(--mm)', hollow: true })), ...T.pts.filter(p => p.r != null && p.t >= x0).map(p => ({ x: X(p.t), y: p.r, color: p.ok ? 'var(--mg)' : 'var(--mw)' }))];
  const snap = [...new Set([...T.pts.filter(p => p.t >= x0).map(p => X(p.t)), X(T.now), ...Array.from({ length: Math.ceil(D) + 1 }, (_, i) => i).filter(d => d % Math.max(1, Math.round(D / 24)) === 0)])].sort((a, b) => a - b);
  const md = t => { const d = new Date(t - CUT); return `${d.getMonth() + 1}/${d.getDate()}`; };
  // 纵轴从曲线最低处往下取整到 20% 的整数倍开始，每 20% 一条细网格线；预测曲线的终点写出数值
  const ys = [...past, ...fut].filter(Boolean).map(p => p[1]).concat(dots.map(d => d.y), target), y0 = Math.max(0, Math.floor((Math.min(...ys) - .04) * 5) / 5);
  const yTicks = []; for (let y = y0; y <= 1.0001; y += .2) yTicks.push([+y.toFixed(2), pc(y)]);
  const last = (fut.length ? fut : past.filter(Boolean)).at(-1);
  const chart = chartLine({ label: '这张卡的记忆曲线', x0: 0, x1: D, y0, y1: 1, yTicks, padR: 40,
    notes: last ? [{ x: last[0], y: last[1], text: pc(last[1]), dx: 8, dy: 4, strong: true }] : [], xTicks: /** @type {[number, string][]} */ ([[0, md(x0)], [X(T.now), '今天'], [D, md(T.to)]]).filter(([x], i, a) => i === 1 || Math.abs(x - a[1][0]) > D * .2),
    lines: [{ pts: past, color: 'var(--mm)' }, { pts: fut, color: 'var(--mm)', op: .4 }], dots, hrefs: [{ y: target, label: '目标 ' + pc(target) }], vrefs: [{ x: X(T.now), label: '' }],
    snap, tip: x => { const t = x0 + x * DAY, p = T.pts.find(q => Math.abs(X(q.t) - x) < 1e-6), r = rAt(t); return [[r == null ? '—' : pc(r), `${md(t)}${t > T.now ? '（预测）' : ''} 回忆概率`], ...(p ? [[p.ok ? '答对' : '答错', p.r != null ? `复习前约 ${pc(p.r)}` : '首次学习']] : [])]; } });
  const st = T.st, body = h(`<div style="display:flex;flex-direction:column;gap:12px"><div class="small" style="margin:0"><b>${esc(plain(it.title || it.q).slice(0, 40))}</b></div>${chart}
    <div class="kp3 ss3"><div><b class="num">${st?.reps || 0}</b><span>${ico('review')}作答</span></div><div><b class="num">${st?.lapses || 0}</b><span>${ico('x')}忘记</span></div><div><b>${st?.s ? pc(retr(Math.max(0, (T.now - st.last) / DAY), st.s)) : '—'}</b><span>${ico('hourglass')}现在</span></div></div>
    <p class="ch-cap">${T.pts.some(p => p.r != null && p.ok) ? '<i class="dotk" style="background:var(--mg)"></i> 答对　' : ''}${T.pts.some(p => p.r != null && !p.ok) ? '<i class="dotk" style="background:var(--mw)"></i> 答错　' : ''}${T.pts.some(p => p.r == null) ? '<i class="dotk hol"></i> 首次学习　' : ''}每次复习后回到 100%，浅色是预测${T.partial ? ' · 只显示有作答记录以来的部分' : ''}</p>
    ${st ? `<div class="small" style="margin:0">${ico('clock')}${dueText(st)}</div>` : ''}</div>`);
  sheet('记忆曲线', body); bindCharts(body);
}
/* 按你的记录拟合的模型：都用留出数据检验，更准才启用 */
function modelCard(fit, cid) {
  const f = fit.fsrs || {}, p = fit.pfa?.[cid], pc = (a, b) => Math.round((1 - b / a) * 100);
  const fs = !f.n || f.n < (f.need || 0) ? `<span class="m">${ico('clock')}还需 <span class="num">${Math.max(0, (f.need || MODEL_MIN.fsrs) - (f.n || 0))}</span> 次</span>`
    : plan().fsrsW ? `<span class="pill good">${ico('check')}误差 −${pc(f.ll0, f.ll1)}%</span>` : plan().fsrsOff && f.ok ? `<span class="pill">默认</span>` : `<span class="pill">默认更准</span>`;
  const ps = !p || p.n < (p.need || 0) ? `<span class="m">${ico('clock')}还需 <span class="num">${Math.max(0, MODEL_MIN.pfa - (p?.n || 0))}</span> 次</span>` : p.ok ? `<span class="pill good">${ico('check')}误差 −${pc(p.ll0, p.ll1)}%</span>` : `<span class="pill">掌握度更准</span>`;
  return `<div class="gh"><b>个性化</b><button class="link" id="in-refit" aria-label="重新计算">${ico('sync')}</button></div><div class="group"><div class="rowi"><span class="grow"><div class="t">复习间隔</div><div class="m">按你的复习记录调整，检验更准才启用</div></span>${fs}${f.ok ? `<button class="toggle" role="switch" id="in-fsrs" aria-checked="${!plan().fsrsOff}" aria-label="按你的记录调整复习间隔"></button>` : ''}</div><div class="rowi"><span class="grow"><div class="t">答对预测</div><div class="m">预测下一题答对的可能，用来给薄弱点排序</div></span>${ps}</div></div>`;
}
/* 预测准确度：FSRS 预测的回忆概率 vs 实际记得的比例 */
function calibrationCard(cal) {
  const good = cal.ll < cal.base;
  return `<div class="gh"><b>预测准确度</b><span class="num">${cal.n}</span></div><div class="card calib"><div class="cb-bars">${cal.bins.map(b => `<div class="c ${b.n ? '' : 'z'}" title="预测 ${b.pred == null ? '—' : Math.round(b.pred * 100) + '%'}，实际 ${b.act == null ? '—' : Math.round(b.act * 100) + '%'}（${b.n} 次）"><i class="p" style="height:${(b.pred || 0) * 64}px"></i><i class="a" style="height:${(b.act || 0) * 64}px"></i><span>${Math.round(b.lo * 100)}</span></div>`).join('')}</div><div class="cb-leg"><span><i class="p"></i>预测</span><span><i class="a"></i>实际</span><span class="pill ${good ? 'good' : 'warn'}">${ico(good ? 'check' : 'alert')}${good ? '优于平均' : '待校准'}</span></div></div>`;
}
/* 距离到期还有多久（按到期时间，不按间隔） */
const dueText = st => !st?.due ? '' : st.due <= Date.now() ? '已到期，可以复习' : fmtIvl(st.due - Date.now()) + '后复习';
/* 设置里的「学情分析」：开关、按你的记录调整的模型、预测准确度（偏技术的内容都放在这里） */
function insightSettingsSheet() {
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px"></div>`), p = P(); let open = false;
  const draw = () => {
    const fit = fitNow(), cs = shownCourses().filter(c => calibration(c.id).n >= 200);
    body.innerHTML = `<div class="group"><div class="rowi"><span class="grow"><div class="t">记录向 AI 的提问</div></span><button class="toggle" role="switch" id="s-ask" aria-checked="${p.askLog !== false}" aria-label="记录向 AI 的提问"></button></div><div class="rowi"><span class="grow"><div class="t">答错后由 AI 分析错因</div></span><button class="toggle" role="switch" id="s-diag" aria-checked="${!!p.autoDiag}" aria-label="答错后由 AI 分析错因"></button></div></div>
    <details class="adv" id="in-adv"${open ? ' open' : ''}><summary>高级：个性化复习参数与预测准确度</summary><div class="adv-b">${modelCard(fit, shownCourses()[0]?.id)}
    ${cs.map(c => calibrationCard(calibration(c.id)).replace('<b>预测准确度</b>', `<b>预测准确度 · ${esc(c.title)}</b>`)).join('')}</div></details>`;
    $('#in-adv', body).ontoggle = e => { open = e.target.open; };
    $('#s-ask', body).onclick = () => { p.askLog = p.askLog === false; savePrefs(); draw(); };
    $('#s-diag', body).onclick = () => { if (!p.autoDiag && !AI.A) return AI.require(); p.autoDiag = !p.autoDiag; savePrefs(); draw(); };
    $('#in-fsrs', body)?.addEventListener('click', () => { const pl = plan(); pl.fsrsOff = !pl.fsrsOff; refreshModels(true); draw(); toast(pl.fsrsOff ? '已恢复默认复习参数' : '已按你的记录调整'); });
    $('#in-refit', body)?.addEventListener('click', () => { refreshModels(true); draw(); });
  };
  sheet('学情分析', body); draw();
}
/* 个性化模型：先显示上次的结果，需要重新计算时放到页面显示之后再算，算完刷新（数据多时也不卡住切换） */
function fitNow() {
  const fit = plan().fit;
  if (!fit?.at) return refreshModels();
  setTimeout(() => { const at = plan().fit?.at; refreshModels(); const top = Nav.stack[Nav.stack.length - 1]; if (plan().fit?.at !== at && top?.view === 'insight' && top.params?.tab === 'mem') refresh(); }, 400);
  return fit;
}
