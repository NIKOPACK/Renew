/* ============ 学情：记录页的学情卡与学情页 ============ */
/* 数字全部来自本机的作答记录（027-attempts、028-mastery）；AI 分析只能引用这些数字（097-diagnose） */
function insightCard() {
  const rows = shownCourses().map(courseInsight).filter(x => x.rows.length || askStats(x.c.id).sec.size);
  if (!rows.length) return '';
  const n = rows.reduce((s, x) => s + x.n, 0);
  return `<div class="gh"><b>学情</b><span>${ico('pen')}<span class="num">${n}</span> 次作答</span></div><div class="group icons">${rows.map(x => `<button class="rowi" data-ins="${x.c.id}">${courseMark(x.c)}<span class="grow"><div class="t">${esc(x.c.title)}</div>${mStack(x.cnt)}</span>${(() => { const n = [...askStats(x.c.id).sec.values()].reduce((s, o) => s + o.n, 0); return n ? `<span class="pill acc" title="问过 ${n} 次">${ico('chat')}${n}</span>` : ''; })()}${x.weak.length ? `<span class="pill bad">${ico('alert')}${x.weak.length}</span>` : ''}${ico('chev', 'chev')}</button>`).join('')}</div>`;
}
/* 练某个薄弱点：知识点 → 先看知识点卡，再做关联的题；小节 → 先做错过的题 */
function weakItems(x) {
  if (x.it) return [x.it, ...secQs(SECS.get(x.it.sec)).filter(q => kpsOf(q).includes(x.it.id))];
  const qs = secQs(x.sec), w = qs.filter(q => getSt(q)?.lapses && !getSt(q).cl);
  return [...w, ...qs.filter(q => !w.includes(q))];
}
function practiceWeak(x, lab = '补弱') { const ids = weakItems(x).map(it => it.id); if (!ids.length) return toast('这里还没有题目'); go('session', { kind: 'items', ids, lab }); }
const weakTitle = x => x.it ? x.it.title || plain(x.it.q).slice(0, 18) : x.sec.title;
function weakRow(x, i) {
  const sub = x.it ? SECS.get(x.it.sec).title : CHAPS.get(x.sec.chap)?.title || '';
  return `<div class="rowi wrow"><button class="grow wr-t" data-wo="${i}"><div class="t">${esc(weakTitle(x))}</div><div class="m">${x.it ? ico('bulb') : ico('list')}<span class="ell">${esc(sub)}</span> · <span class="num">${x.ok}/${x.raw}</span>${(() => { const a = askStats(SECS.get(x.it ? x.it.sec : x.sec.id).course).sec.get(x.it ? x.it.sec : x.sec.id); return a ? ` · ${ico('chat')}<span class="num">${a.n}</span>` : ''; })()}</div></button>${mBar(x)}<button class="play sm" data-wp="${i}" aria-label="练这里">${ico('play', '', 'fill')}</button></div>`;
}
const mTag = st => `<span class="mtag"><i style="background:${st === 'none' ? 'var(--ink-3)' : M_COLOR[st]}"></i>${M_LABEL[st]}</span>`;
const INS_TABS = [['map', '概览', 'insight'], ['mem', '记忆', 'hourglass'], ['prog', '进步', 'chart'], ['cause', '错因', 'alert']];
function viewInsight({ course, tab = 'map', span = 28 } = {}) {
  const v = $('#view'), list = shownCourses().map(courseInsight).filter(x => x.rows.length || x.n || askStats(x.c.id).sec.size || forgetForecast(x.c, 0).n);
  if (!list.length) { v.innerHTML = appbar('学情') + `<div class="wrap"><div class="empty">${tileIco('insight')}<b>还没有作答记录</b></div></div>`; $('[data-back]', v).onclick = back; return; }
  const cur = list.find(x => x.c.id === course) || list[0], c = cur.c, top = Nav.stack[Nav.stack.length - 1]; top.params = { course: c.id, tab, span };
  const body = tab === 'mem' ? memTab(c) : tab === 'prog' ? progTab(c, span) : tab === 'cause' ? causeTab(c, cur) : mapTab(c, cur);
  v.innerHTML = appbar('', AI.ok || Platform.aiConfigurable ? `<button class="ibtn" id="in-ai" aria-label="AI 分析">${ico('spark')}</button>` : '') + `<div class="wrap"><div class="stack">
  <header style="padding:4px 4px 0"><div class="eyebrow" style="color:${c.color}">学情</div><h1 class="phead">${esc(c.title)}</h1></header>
  ${list.length > 1 ? `<div class="chips">${list.map(x => `<button class="chip" data-ic="${x.c.id}" aria-pressed="${x.c.id === c.id}"><i class="cdot" style="--c:${x.c.color}"></i>${esc(x.c.title)}${x.weak.length ? `<span class="n">${x.weak.length}</span>` : ''}</button>`).join('')}</div>` : ''}
  <div class="seg" id="in-tab">${INS_TABS.map(([k, l, i]) => `<button data-t="${k}" aria-pressed="${tab === k}">${ico(i)}${l}</button>`).join('')}</div>
  ${body}
  </div></div>`;
  const set = o => { top.params = { course: c.id, tab, span, ...o }; Nav.fx = null; refresh(); };
  $('[data-back]', v).onclick = back;
  $$('[data-ic]', v).forEach(b => b.onclick = () => set({ course: b.dataset.ic }));
  $$('#in-tab button', v).forEach(b => b.onclick = () => set({ tab: b.dataset.t }));
  $$('[data-span]', v).forEach(b => b.onclick = () => set({ span: +b.dataset.span }));
  $$('[data-wp]', v).forEach(b => b.onclick = () => practiceWeak(cur.weak[+b.dataset.wp]));
  $$('[data-wo]', v).forEach(b => b.onclick = () => { const x = cur.weak[+b.dataset.wo]; go('section', { id: x.it ? x.it.sec : x.sec.id }); });
  $$('[data-cause]', v).forEach(b => b.onclick = () => go('wrongbook', { course: c.id, cause: b.dataset.cause }));
  $$('[data-is]', v).forEach(b => b.onclick = () => go('section', { id: b.dataset.is }));
  $$('[data-km]', v).forEach(b => b.onclick = () => secSheet(SECS.get(b.dataset.km)));
  $$('[data-aq]', v).forEach(b => b.onclick = () => practiceWeak({ sec: SECS.get(b.dataset.aq) }, '常问'));
  $$('[data-rv]', v).forEach(b => b.onclick = () => reviewSec(SECS.get(b.dataset.rv)));
  $('#in-asks')?.addEventListener('click', () => go('wrongbook', { course: c.id, tab: 'ask' }));
  $('#in-ai')?.addEventListener('click', () => { if (tab !== 'map') set({ tab: 'map' }); setTimeout(() => { $('#in-report')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); runReport(c); }, 50); });
  $('#in-wb')?.addEventListener('click', () => go('wrongbook', { course: c.id }));
  bindReport($('#in-report', v), c);
  $('#in-fsrs')?.addEventListener('click', () => { const pl = plan(); pl.fsrsOff = !pl.fsrsOff; refreshModels(true); refresh(); toast(pl.fsrsOff ? '已恢复默认复习参数' : '已按你的记录调整'); });
  $('#in-refit')?.addEventListener('click', () => { refreshModels(true); refresh(); });
  bindCharts(v);
}
/* ---- 概览：堆叠条 + 知识地图 + 薄弱 + 常问 + AI 分析 ---- */
function mapTab(c, cur) {
  const cnt = cur.cnt;
  return `<div class="card ins-hero">${mStack(cnt)}<div class="ins-leg">${['good', 'mid', 'weak', 'none'].map(k => `<span><i style="background:${M_COLOR[k]}"></i>${M_LABEL[k]}<b class="num">${cnt[k]}</b></span>`).join('')}</div><div class="ins-n">${ico('pen')}<span class="num">${cur.n}</span> 次作答 · ${ico('list')}<span class="num">${cur.rows.length}</span> 节</div></div>
  <div class="gh"><b>知识地图</b><span class="num">${courseSecs(c).length}</span></div>${knowledgeMap(c, cur)}
  ${cur.rows.length ? `<details class="card km-list"><summary>${ico('list')}列表</summary>${cur.rows.map(x => `<button class="rowi" data-is="${x.sec.id}"><span class="grow"><div class="t">${esc(x.sec.title)}</div><div class="m">${mTag(x.st)}${x.raw ? ` · <span class="num">${x.ok}/${x.raw}</span>` : ''}${x.st !== 'none' ? ` · <span class="num">${Math.round(x.p * 100)}%（${Math.round(x.lo * 100)}–${Math.round(x.hi * 100)}%）</span>` : ''}</div></span>${mBar(x)}${ico('chev', 'chev')}</button>`).join('')}</details>` : ''}
  <div class="gh"><b>薄弱</b><span class="num">${cur.weak.length}</span></div>
  ${cur.weak.length ? `<div class="group">${cur.weak.slice(0, 12).map(weakRow).join('')}</div>` : `<div class="card empty-s">${ico('check')}${cnt.none === cur.rows.length ? '数据还不够' : '没有薄弱点'}</div>`}
  ${askBlock(c)}
  <div class="gh"><b>AI 分析</b></div><div id="in-report">${reportBlock(c)}</div>`;
}
/* 知识地图：按章分组，每节一个色块。颜色表示掌握状态（另有 ✓ / ! 图标），数据不足为斜线纹理，未学为空框；右上角是问过 AI 的次数 */
function knowledgeMap(c, cur) {
  const byId = new Map(cur.rows.map(x => [x.sec.id, x])), ak = askStats(c.id).sec;
  return `<div class="card kmap">${c.chapters.map(ch => `<div class="km-ch"><div class="km-h"><b>${esc(chapShort(ch))}</b><span>${esc(ch.title.replace(/^第\s*\d+\s*章\s*/, ''))}</span></div><div class="km-g">${ch.sections.map(s => {
    const x = byId.get(s.id), st = S().sec[s.id] === 'skip' ? 'skip' : x ? x.st : 'new', a = ak.get(s.id), no = (s.title.match(/^\s*(\d+(?:\.\d+)*)/) || [])[1] || '', name = s.title.replace(/^\s*\d+(?:\.\d+)*\s*/, '');
    const lab = { new: '未学', skip: '暂不学' }[st] || M_LABEL[st];
    return `<button class="km-t km-${st}" data-km="${s.id}" aria-label="${esc(s.title)}：${lab}${x && x.st !== 'none' ? '，掌握度约 ' + Math.round(x.p * 100) + '%' : ''}${a ? '，问过 ' + a.n + ' 次' : ''}">${st === 'good' ? ico('check', 'km-i') : st === 'weak' ? ico('alert', 'km-i') : ''}${a ? `<span class="km-a">${ico('chat')}${a.n}</span>` : ''}${no ? `<b>${esc(no)}</b>` : ''}<span>${esc(name || s.title)}</span></button>`;
  }).join('')}</div></div>`).join('')}<div class="km-leg">${['good', 'mid', 'weak', 'none'].map(k => `<span><i class="km-sw km-${k}"></i>${M_LABEL[k]}</span>`).join('')}<span><i class="km-sw km-new"></i>未学</span><span>${ico('chat')}问过</span></div></div>`;
}
/* 点地图上的一节：掌握度、记忆、提问，以及可以直接做的事 */
function secSheet(sec) {
  if (!sec) return; const m = secMastery(sec), a = askStats(sec.course).sec.get(sec.id), pc = v => v == null ? '—' : Math.round(v * 100) + '%';
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px">
    <div class="kp3 ss3"><div><b>${m.st === 'none' ? '—' : pc(m.p)}</b><span>${mTag(m.st)}</span></div><div><b class="num">${m.raw ? m.ok + '/' + m.raw : '—'}</b><span>${ico('check')}答对</span></div><div><b>${pc(m.mem)}</b><span>${ico('hourglass')}记忆</span></div></div>
    ${m.st !== 'none' ? `<div class="small" style="margin:0">${ico('gauge')}有 80% 的把握，掌握度在 ${pc(m.lo)}–${pc(m.hi)} 之间（最近的作答权重更高）</div>` : `<div class="small" style="margin:0">${ico('clock')}再做几道题才能判断</div>`}
    ${a ? `<div class="small" style="margin:0">${ico('chat')}问过 AI ${a.n} 次${a.confs.length ? '：' + esc(a.confs.slice(-2).join('；')) : ''}</div>` : ''}
    <div class="acts"><button class="btn pri" id="ss-p">${ico('play', '', 'fill')}练这节</button><button class="btn" id="ss-o">${ico('list')}打开小节</button></div></div>`);
  const s = sheet(sec.title, body);
  $('#ss-p', body).onclick = () => { s.close(); practiceWeak({ sec }); };
  $('#ss-o', body).onclick = () => { s.close(); go('section', { id: sec.id }); };
}
/* ---- 记忆：遗忘预测 + 最先忘的小节 + 预测准确度 + 个性化 ---- */
function memTab(c) {
  const F = forgetForecast(c), pc = v => Math.round(v * 100) + '%';
  if (!F.n) return `<div class="card empty-s">${ico('clock')}还没有学过的卡片</div>${modelCard(fitNow(), c.id)}`;
  const at = d => F.days[Math.min(Math.max(0, d), F.D)], minLo = Math.min(...F.days.map(p => p.lo)), y0 = Math.max(0, Math.min(F.target - .1, Math.floor(minLo * 10) / 10));
  const xt = [[0, '今天'], ...[7, 14].filter(d => d < F.D - 3).map(d => [d, d + '天']), [F.D, F.D + '天']];
  const chart = chartLine({ label: `不复习的话，接下来 ${F.D} 天预计还记得的比例`, x0: 0, x1: F.D, y0, y1: 1,
    yTicks: [[y0, pc(y0)], [(y0 + 1) / 2, pc((y0 + 1) / 2)], [1, '100%']], xTicks: xt,
    bands: F.n >= 5 ? [{ pts: F.days.map(p => [p.d, p.lo, p.hi]), color: 'var(--mm)' }] : [], lines: [{ pts: F.days.map(p => [p.d, p.mean]), color: 'var(--mm)' }],
    dots: [{ x: 0, y: F.days[0].mean, color: 'var(--mm)' }], hrefs: [{ y: F.target, label: '目标 ' + pc(F.target) }], vrefs: F.exam != null && F.exam > 0 ? [{ x: F.exam, label: '考试' }] : [],
    snap: F.days.map(p => p.d), tip: d => { const p = at(d); return [[pc(p.mean), `${d ? d + ' 天后' : '今天'}预计记得${F.n >= 5 ? ` · 范围 ${pc(p.lo)}–${pc(p.hi)}` : ''}`], [String(p.below), '张低于目标']]; } });
  const tiles = [[0, '今天'], [7, '7 天后'], [F.exam != null && F.exam > 7 ? F.exam : Math.min(30, F.D), F.exam != null && F.exam > 7 ? '考试那天' : '30 天后']];
  return `<div class="gh"><b>遗忘预测</b><span>不复习的话 · ${ico('layers')}<span class="num">${F.n}</span></span></div>
  <div class="kpi">${tiles.map(([d, l]) => `<div class="card"><span>${l}</span><b class="num">${at(d).below}</b><small>张低于目标</small></div>`).join('')}</div>
  <div class="card card-in">${chart}<p class="ch-cap">${ico('hourglass')}预计还记得的比例；${F.n >= 5 ? '浅色带是 80% 的可能范围' : '卡片少于 5 张，暂不显示可能范围'}。拖动查看每一天</p></div>
  ${F.soon.length ? `<div class="gh"><b>最先忘</b><span class="num">${F.soon.length}</span></div><div class="group">${F.soon.slice(0, 6).map(x => `<div class="rowi wrow"><button class="grow wr-t" data-is="${x.sec.id}"><div class="t">${esc(x.sec.title)}</div><div class="m">${ico('clock')}${x.day === 0 ? '已低于目标' : `<span class="num">${x.day}</span> 天后低于目标`} · ${ico('layers')}<span class="num">${x.n}</span></div></button><button class="play sm" data-rv="${x.sec.id}" aria-label="复习这节">${ico('play', '', 'fill')}</button></div>`).join('')}</div>` : ''}
  ${calibration(c.id).n >= 200 ? calibrationCard(calibration(c.id)) : ''}
  ${modelCard(fitNow(), c.id)}`;
}
/* 复习一节：按当前回忆概率从低到高 */
function reviewSec(sec) {
  const now = Date.now(), its = secItems(sec).filter(getSt).map(it => [retr(Math.max(0, (now - getSt(it).last) / DAY), getSt(it).s || 1), it]).sort((a, b) => a[0] - b[0]).map(x => x[1].id);
  if (!its.length) return toast('这节还没有学过的卡片'); go('session', { kind: 'items', ids: its, lab: '复习' });
}
/* ---- 进步：之前 vs 现在的掌握度 + 每周正确率 ---- */
function progTab(c, span) {
  const rows = progressRows(c, span), wk = weeklyAcc(c.id), up = rows.filter(r => r.d != null && r.d >= .03).length, down = rows.filter(r => r.d != null && r.d <= -.03).length;
  const spanL = { 7: '1 周前', 28: '4 周前', 84: '12 周前' }[span] || span + ' 天前';
  return `<div class="chips">${[[7, '1 周'], [28, '4 周'], [84, '12 周']].map(([d, l]) => `<button class="chip" data-span="${d}" aria-pressed="${span === d}">${l}</button>`).join('')}</div>
  ${rows.length && !rows.some(r => r.d != null) ? `<p class="ch-cap">${ico('clock')}${spanL}还没有作答，暂时只能看到现在的掌握度</p>` : ''}
  ${rows.some(r => r.d != null) ? `<div class="kpi kpi2"><div class="card"><span>${ico('chart')}进步</span><b class="num">${up}</b><small>节</small></div><div class="card"><span>${ico('alert')}退步</span><b class="num">${down}</b><small>节</small></div></div>` : ''}
  ${rows.length ? `<div class="gh"><b>掌握度变化</b><span>${spanL} → 现在</span></div><div class="card card-in">${dumbbellRows(rows.map(r => ({ label: r.sec.title, a: r.a.st === 'none' ? null : r.a.p, b: r.b.st === 'none' ? null : r.b.p, st: r.b.st, attr: `data-is="${r.sec.id}"` })), { aLabel: spanL, bLabel: '现在', color: r => M_COLOR[r.st] || 'var(--mm)' })}</div>` : `<div class="card empty-s">${ico('clock')}数据还不够</div>`}
  ${wk.some(w => w.n) ? `<div class="gh"><b>正确率</b><span>近 8 周</span></div><div class="card card-in"><div class="wk">${wk.map((w, i) => `<div class="c ${w.n ? '' : 'z'}" title="${dayKey(w.from)}：${w.ok}/${w.n}"><b>${w.n ? Math.round(w.ok / w.n * 100) : ''}</b><i style="height:${w.n ? w.ok / w.n * 64 : 0}px"></i><span>${i === wk.length - 1 ? '本周' : (wk.length - 1 - i) + '周前'}</span></div>`).join('')}</div></div>` : ''}`;
}
/* ---- 错因 ---- */
function causeTab(c, cur) {
  const causes = cur.causes, ctot = CAUSES.reduce((s, [k]) => s + causes[k].all, 0), cmax = Math.max(1, ...CAUSES.map(([k]) => causes[k].all));
  const unl = wrongItems().filter(it => it.course === c.id && !lastWrong(it.id)?.cause).length;
  return `${ctot ? `<div class="gh"><b>错因</b><span class="num">${ctot}</span></div><div class="card cz-grid">${CAUSES.map(([k, l, i]) => `<button data-cause="${k}" ${causes[k].all ? '' : 'disabled'}><span class="cz-i">${ico(i)}</span><b class="num">${causes[k].all}</b><span>${l}</span><i class="cz-b" style="height:${causes[k].all / cmax * 100}%"></i></button>`).join('')}</div>
  <div class="small cz-note">${ico('check')}你确认的 <span class="num">${CAUSES.reduce((s, [k]) => s + causes[k].me, 0)}</span> · ${ico('gauge')}规则推荐 <span class="num">${ctot - CAUSES.reduce((s, [k]) => s + causes[k].me, 0)}</span></div>` : `<div class="card empty-s">${ico('check')}还没有标错因的错题</div>`}
  <button class="btn soft block" id="in-wb">${ico('alert')}错题本${unl ? ` · 未标 <span class="num">${unl}</span>` : ''}</button>`;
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
  const chart = chartLine({ label: '这张卡的记忆曲线', x0: 0, x1: D, y0: 0, y1: 1, yTicks: [[0, '0'], [.5, '50%'], [1, '100%']], xTicks: [[0, md(x0)], [X(T.now), '今天'], [D, md(T.to)]].filter(([x], i, a) => i === 1 || Math.abs(x - a[1][0]) > D * .2),
    lines: [{ pts: past, color: 'var(--mm)' }, { pts: fut, color: 'var(--mm)', op: .4 }], dots, hrefs: [{ y: target, label: '目标 ' + pc(target) }], vrefs: [{ x: X(T.now), label: '' }],
    snap, tip: x => { const t = x0 + x * DAY, p = T.pts.find(q => Math.abs(X(q.t) - x) < 1e-6), r = rAt(t); return [[r == null ? '—' : pc(r), `${md(t)}${t > T.now ? '（预测）' : ''} 回忆概率`], ...(p ? [[p.ok ? '答对' : '答错', p.r != null ? `复习前约 ${pc(p.r)}` : '第一次学']] : [])]; } });
  const st = T.st, body = h(`<div style="display:flex;flex-direction:column;gap:12px"><div class="small" style="margin:0"><b>${esc(plain(it.title || it.q).slice(0, 40))}</b></div>${chart}
    <div class="kp3 ss3"><div><b class="num">${st?.reps || 0}</b><span>${ico('review')}作答</span></div><div><b class="num">${st?.lapses || 0}</b><span>${ico('x')}忘记</span></div><div><b>${st?.s ? pc(retr(Math.max(0, (T.now - st.last) / DAY), st.s)) : '—'}</b><span>${ico('hourglass')}现在</span></div></div>
    <p class="ch-cap">${T.pts.some(p => p.r != null && p.ok) ? '<i class="dotk" style="background:var(--mg)"></i> 答对　' : ''}${T.pts.some(p => p.r != null && !p.ok) ? '<i class="dotk" style="background:var(--mw)"></i> 答错　' : ''}${T.pts.some(p => p.r == null) ? '<i class="dotk hol"></i> 第一次学　' : ''}每次复习后回到 100%，浅色是预测${T.partial ? ' · 只显示有作答记录以来的部分' : ''}</p>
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
/* 常问：近 60 天问过 AI 的小节，旁边是掌握度——问了还不会的排前面 */
function askBlock(c) {
  const rows = askedRows(c); if (!rows.length) return '';
  const rank = { weak: 0, none: 1, mid: 2, good: 3 }; rows.sort((a, b) => rank[a.m.st] - rank[b.m.st] || b.w - a.w);
  return `<div class="gh"><b>常问</b><span>近 60 天</span><button class="link" id="in-asks">全部${ico('chev', 'chev')}</button></div><div class="group">${rows.slice(0, 8).map(x => `<div class="rowi wrow"><span class="grow wr-t"><div class="t">${esc(x.sec.title)}</div><div class="m">${ico('chat')}<span class="num">${x.n}</span>${Object.keys(x.kinds).slice(0, 3).map(k => ico(ASK_KIND[k]?.[1] || 'bulb')).join('')}${x.confs.length ? ` · ${esc(x.confs.at(-1))}` : ''}</div></span>${mTag(x.m.st)}<button class="play sm" data-aq="${x.sec.id}" aria-label="练这里">${ico('play', '', 'fill')}</button></div>`).join('')}</div>`;
}
/* 距离到期还有多久（按到期时间，不按间隔） */
const dueText = st => !st?.due ? '' : st.due <= Date.now() ? '已到期，可以复习' : fmtIvl(st.due - Date.now()) + '后复习';
/* 个性化模型：先显示上次的结果，需要重新计算时放到页面显示之后再算，算完刷新（数据多时也不卡住切换） */
function fitNow() {
  const fit = plan().fit;
  if (!fit?.at) return refreshModels();
  setTimeout(() => { const at = plan().fit?.at; refreshModels(); const top = Nav.stack[Nav.stack.length - 1]; if (plan().fit?.at !== at && top?.view === 'insight' && top.params?.tab === 'mem') refresh(); }, 400);
  return fit;
}
