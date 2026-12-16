/* ============ 学情模型视图与掌握分析 ============ */
/* 数字全部来自本机的作答记录（027-attempts、028-mastery）；AI 分析只能引用这些数字（097-diagnose） */
/* 练某个薄弱点：知识点 → 先看知识点卡，再做关联的题；小节 → 先做错过的题 */
function weakItems(x) {
  if (x.it) { const qs = kpQuestions(x.it).all; return [x.it, ...(qs.length ? orderPracticeQs(qs) : secQs(SECS.get(x.it.sec)))]; }
  const qs = secQs(x.sec), w = qs.filter(q => getSt(q)?.lapses && !getSt(q).cl);
  return [...w, ...qs.filter(q => !w.includes(q))];
}
function practiceWeak(x, lab = '补弱') { const ids = weakItems(x).map(it => it.id); if (!ids.length) return toast('这里还没有题目'); go('session', { kind: 'items', ids, lab }); }
const weakTitle = x => x.it ? x.it.title || plain(x.it.q).slice(0, 18) : x.sec.title;
const mTag = st => `<span class="mtag"><i style="background:${st === 'none' ? 'var(--ink-3)' : M_COLOR[st]}"></i>${M_LABEL[st]}</span>`;
const INS_TABS = [['map', '概览', 'insight'], ['rec', '推荐', 'aim'], ['prog', '进步', 'chart']];
/** @param {{ course?: string, tab?: string, all?: boolean }} [o] */
function viewInsight({ course, tab = 'map', all = false } = {}) {
  const v = $('#view'), list = shownCourses().map(courseInsight);
  if (!list.length) { v.innerHTML = appbar('学情') + `<div class="wrap wide"><div class="empty">${tileIco('insight')}<b>还没有课程</b></div></div>`; $('[data-back]', v).onclick = back; return; }
  if (tab === 'mem') tab = 'rec';
  if (!INS_TABS.some(t => t[0] === tab)) tab = 'map';
  const cur = list.find(x => x.c.id === course) || list[0], c = cur.c, top = Nav.stack[Nav.stack.length - 1]; if (top) top.params = { course: c.id, tab, all };
  const fix = fixList(c, cur), body = tab === 'rec' ? recTab(c) : tab === 'prog' ? progTab(c) : mapTab(c, cur, fix, all);
  v.innerHTML = appbar('') + `<div class="wrap wide"><div class="stack">
  <header style="padding:4px 4px 0"><div class="eyebrow" style="color:${safeColor(c.color)}">学情</div><h1 class="phead">${esc(c.title)}</h1></header>
  ${list.length > 1 ? `<div class="chips">${list.map(x => `<button class="chip" data-ic="${x.c.id}" aria-pressed="${x.c.id === c.id}"><i class="cdot" style="--c:${safeColor(x.c.color)}"></i>${esc(x.c.title)}</button>`).join('')}</div>` : ''}
  <div class="seg" id="in-tab">${INS_TABS.map(([k, l, i]) => `<button data-t="${k}" aria-pressed="${tab === k}">${ico(i)}${l}</button>`).join('')}</div>
  ${body}
  ${(n => n ? `<div class="group"><button class="rowi" id="in-asks"><span class="grow"><div class="t">${ico('chat')}提问记录</div></span><span class="r num">${n}</span>${ico('chev', 'chev')}</button></div>` : '')(askLive().filter(r => r.c === c.id).length)}
  </div></div>`;
  $('#in-asks', v)?.addEventListener('click', () => go('wrongbook', { tab: 'ask', course: c.id }));
  const set = (o, anim) => { if (top) top.params = { course: c.id, tab, all, ...o }; Nav.fx = null; refresh(); anim?.(); };
  $('[data-back]', v).onclick = back;
  $$('[data-ic]', v).forEach(b => b.onclick = () => set({ course: b.dataset.ic, all: false }, () => { const st = $('#view .stack'); if (st) { st.classList.add('sub-anim'); Motion.rise([...st.children].slice(2), { y: 8, d: 280, step: 30 }); } }));
  $$('#in-tab button', v).forEach(b => b.onclick = () => {
    const dir = Math.sign(INS_TABS.findIndex(t => t[0] === b.dataset.t) - INS_TABS.findIndex(t => t[0] === tab)) || 1;
    set({ tab: b.dataset.t }, () => { const tb = $('#in-tab'); if (!tb) return; const els = []; for (let n = tb.nextElementSibling; n; n = n.nextElementSibling) els.push(n); tb.parentElement.classList.add('sub-anim'); Motion.swap(els, dir); });
  });
  $$('[data-fx]', v).forEach(b => b.onclick = () => practiceWeak(fix[+b.dataset.fx], '补弱'));
  $$('[data-fo]', v).forEach(b => b.onclick = () => secSheet(fixSec(fix[+b.dataset.fo])));
  $('#in-all')?.addEventListener('click', () => set({ all: !all }));
  $('#in-kps')?.addEventListener('click', () => go('review', { tab: 'status', course: c.id }, { tab: true }));
  $('#in-rv-go')?.addEventListener('click', () => openReview('review', { course: c.id }));
  $('#in-rv-free')?.addEventListener('click', () => openReview('free-review', { course: c.id, freeMode: 'smart', lab: '自由复习' }));
  $$('[data-rk]', v).forEach(b => b.onclick = () => { const kp = ITEMS.get(b.dataset.rk); if (kp) kpRecordSheet(kp); });
  $$('[data-rp]', v).forEach(b => b.onclick = () => { const kp = ITEMS.get(b.dataset.rp); if (kp) practiceKp(kp, { isReview: true }); });
  $$('[data-is]', v).forEach(b => b.onclick = () => go('section', { id: b.dataset.is }));
  $$('[data-km]', v).forEach(b => b.onclick = () => secSheet(SECS.get(b.dataset.km)));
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
/* ---- 概览：知识点掌握概览 → 知识地图 → 待加强 → AI 分析 ---- */
function mapTab(c, cur, fix, all) {
  const shown = all ? fix : fix.slice(0, 4), cov = courseKpCoverage(c);
  return `${cov.total ? `<div class="group"><button class="rowi" id="in-kps"><span class="tico" style="--c:${safeColor(c.color)}">${tileIco('bulb')}</span><span class="grow"><div class="t">掌握概览</div><div class="m">${cov.total} 个知识点</div></span><span class="r num">${cov.pct}%</span>${ico('chev', 'chev')}</button></div>` : ''}
  ${knowledgeMap(c, cur)}
  <div class="gh"><b>待加强</b>${fix.length > 4 ? `<button class="link" id="in-all">${all ? '收起' : `全部 <span class="num">${fix.length}</span>`}</button>` : ''}</div>
  ${fix.length ? `<div class="group">${shown.map(fixRow).join('')}</div>` : `<div class="card empty-s">${ico('check')}${!cur.rows.length ? '暂无薄弱项' : cur.cnt.none === cur.rows.length ? '数据积累中，暂无明显薄弱项' : '暂无薄弱项'}</div>`}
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
/* 点地图上的一节：掌握度、答对、推荐巩固数，以及可以直接做的事 */
function secSheet(sec) {
  if (!sec) return;
  const m = secMastery(sec), a = askStats(sec.course).sec.get(sec.id), pc = v => v == null ? '—' : Math.round(v * 100) + '%';
  const recN = recommendReviewKps({ course: sec.course, sec: sec.id }).length;
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px">
    <div class="kp3 ss3"><div><b>${m.st === 'none' ? '—' : pc(m.p)}</b><span>${mTag(m.st)}</span></div><div><b class="num">${m.raw ? m.ok + '/' + m.raw : '—'}</b><span>${ico('check')}答对</span></div><div><b class="num">${recN}</b><span>${ico('aim')}建议巩固</span></div></div>
    ${m.st === 'none' ? `<div class="small" style="margin:0">${ico('clock')}数据不足，暂无法判断</div>` : ''}
    ${a ? `<div class="small" style="margin:0">${ico('chat')}向 AI 提问 ${a.n} 次${a.confs.length ? '：' + esc(a.confs.slice(-2).join('；')) : ''}</div>` : ''}
    <div class="acts"><button class="btn pri" id="ss-p">${ico('play', '', 'fill')}练习本节</button><button class="btn" id="ss-o">${ico('list')}打开小节</button></div></div>`);
  const s = sheet(sec.title, body);
  $('#ss-p', body).onclick = () => { s.close(); practiceWeak({ sec }); };
  $('#ss-o', body).onclick = () => { s.close(); go('section', { id: sec.id }); };
}
/* ---- 推荐：多维智能推荐巩固列表 + 本课错因统计 ---- */
function recTab(c) {
  const recs = recommendReviewKps({ course: c.id, limit: 24 });
  const urgentN = recs.filter(x => x.profile.level === 'urgent').length;
  const causeCounts = new Map();
  let wrongTotal = 0;
  for (const r of attAll()) {
    if (r.c !== c.id || r.ok !== false) continue;
    wrongTotal++;
    if (r.cause && CAUSE[r.cause]) causeCounts.set(r.cause, (causeCounts.get(r.cause) || 0) + 1);
  }
  const causeRows = [...causeCounts.entries()].sort((a, b) => b[1] - a[1]);
  return `<div class="card mem-head"><b class="num">${recs.length}</b><span class="grow">个知识点建议优先巩固${urgentN ? `（重点巩固 ${urgentN} 个）` : ''}<small>综合正确率、错题错因、作答耗时与提问记录评估</small></span>${recs.length ? `<button class="btn pri sm" id="in-rv-go">${ico('play', '', 'fill')}开始复习</button>` : `<button class="btn soft sm" id="in-rv-free">${ico('review')}自由复习</button>`}</div>
  ${recs.length ? `<div class="gh"><b>推荐巩固顺序</b><span>点击查看记录</span></div><div class="group">${recs.slice(0, 12).map(({ kp, profile }) => {
    const sec = SECS.get(kp.sec);
    const badge = profile.level === 'urgent' ? '<span class="rv-lvl urg">重点</span>' : '<span class="rv-lvl rec">建议</span>';
    return `<div class="rowi wrow"><button class="grow wr-t" data-rk="${esc(kp.id)}"><div class="t">${badge}${esc(kp.title || plain(kp.q).slice(0, 22) || '知识点')}</div><div class="m"><span class="ell">${esc(sec?.title || '')}</span>${profile.reasons.length ? ' · ' + profile.reasons.map(esc).join(' · ') : ''}</div></button><button class="play sm" data-rp="${esc(kp.id)}" aria-label="练习此知识点">${ico('play', '', 'fill')}</button></div>`;
  }).join('')}</div>` : `<div class="card empty-s">${ico('check')}当前已学内容掌握稳定，也可以随时按章节自由复习</div>`}
  ${causeRows.length ? `<div class="gh"><b>错因分布</b><span>共记录 ${wrongTotal} 次失误</span></div><div class="card card-in"><div class="rv-causes">${causeRows.map(([k, n]) => {
    const z = CAUSE[k], w = Math.max(8, Math.round(n / Math.max(1, causeRows[0][1]) * 100));
    return `<div class="rv-cz-row"><span class="rv-cz-l">${ico(z.i)}${esc(z.l)}</span><div class="rv-cz-bar"><i style="width:${w}%"></i></div><b class="num">${n}</b></div>`;
  }).join('')}</div></div>` : ''}`;
}
/* ---- 进步：之前 vs 现在的掌握度 + 每周正确率走势 ---- */
function progTab(c) {
  const rows = progressRows(c, 28).filter(r => r.d != null).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 8), wk = weeklyAcc(c.id), hasWk = wk.some(w => w.n), lastWk = wk.at(-1);
  const wkPts = wk.map((w, i) => w.n ? [i, w.ok / w.n] : null);
  const activeWks = wkPts.filter(Boolean);
  const wkChart = activeWks.length >= 2 ? chartLine({
    label: '近几周练习正确率趋势',
    x0: 0,
    x1: Math.max(1, wk.length - 1),
    y0: 0,
    y1: 1,
    yTicks: [[0, '0%'], [0.5, '50%'], [1, '100%']],
    xTicks: [[0, `${wk.length - 1}周前`], [wk.length - 1, '本周']],
    areas: [{ pts: activeWks, color: 'var(--mm)' }],
    lines: [{ pts: wkPts, color: 'var(--mm)' }],
    dots: activeWks.map(([x, y]) => ({ x, y, color: 'var(--mm)' })),
    snap: activeWks.map(([x]) => x),
    tip: i => { const w = wk[i]; return w && w.n ? [[Math.round(w.ok / w.n * 100) + '%', `${i === wk.length - 1 ? '本周' : (wk.length - 1 - i) + '周前'}（${w.ok}/${w.n} 题）`]] : []; },
  }) : '';
  return `<div class="gh"><b>掌握度变化</b><span>4 周前 → 现在</span></div>
  ${rows.length ? `<div class="card card-in">${dumbbellRows(rows.map(r => ({ label: r.sec.title, a: r.a.p, b: r.b.p, st: r.b.st, attr: `data-is="${r.sec.id}"` })), { aLabel: '4 周前', bLabel: '现在', color: r => M_COLOR[r.st] || 'var(--mm)' })}</div>` : `<div class="card empty-s">${ico('clock')}数据不足（需积累 4 周的作答）</div>`}
  ${hasWk ? `<div class="gh"><b>每周正确率</b>${lastWk?.n ? `<span>本周 ${lastWk.ok}/${lastWk.n} 题</span>` : ''}</div><div class="card card-in">${wkChart}<div class="wk">${wk.map((w, i) => `<div class="c ${w.n ? '' : 'z'}" title="${dayKey(w.from)}：${w.ok}/${w.n}"><b>${w.n ? Math.round(w.ok / w.n * 100) + '%' : ''}</b><i style="height:${w.n ? Math.max(6, Math.round(w.ok / w.n * 64)) : 3}px"></i><span>${i === wk.length - 1 ? '本周' : (wk.length - 1 - i) + '周前'}</span></div>`).join('')}</div></div>` : ''}`;
}
/* ---- 单卡/题目的掌握分析（替代原记忆曲线弹层） ---- */
function itemDiagSheet(it) {
  if (!it) return;
  if (it.t === 'kp') return kpRecordSheet(it);
  const qs = questionStats(it), st = getSt(it);
  const atts = attOf(it.id).filter(r => r.ok !== undefined || r.g != null);
  if (!atts.length && !st) return toast('这道题还没有作答记录');
  const kps = questionKps(it).all;
  const avgSec = atts.some(r => r.ms > 0)
    ? Math.max(1, Math.round(atts.filter(r => r.ms > 0).reduce((s, r) => s + r.ms, 0) / atts.filter(r => r.ms > 0).length / 1000)) + 's'
    : '—';
  let cumOk = 0;
  const pts = atts.map((r, i) => {
    const ok = r.ok !== undefined ? !!r.ok : r.g >= 3;
    if (ok) cumOk++;
    return [i + 1, cumOk / (i + 1), ok];
  });
  const chart = pts.length >= 2 ? chartLine({
    label: '历次作答累计正确率',
    x0: 1,
    x1: pts.length,
    y0: 0,
    y1: 1,
    yTicks: [[0, '0%'], [0.5, '50%'], [1, '100%']],
    xTicks: [[1, '第1次'], [pts.length, `第${pts.length}次`]],
    lines: [{ pts: pts.map(p => [p[0], p[1]]), color: 'var(--mm)' }],
    dots: pts.map(p => ({ x: p[0], y: p[1], color: p[2] ? 'var(--mg)' : 'var(--mw)' })),
    snap: pts.map(p => p[0]),
    tip: x => { const p = pts[x - 1]; return p ? [[Math.round(p[1] * 100) + '%', `第 ${x} 次（${p[2] ? '答对' : '答错'}）`]] : []; },
  }) : '';
  const statusLab = st?.lapses && !st.cl ? '待攻克错题' : st?.won ? '已攻克' : qs.done ? '正常' : '未作答';
  const trace = memoryTrace(it);
  const stabTxt = trace.st?.s > 0 ? ` · 稳定度 ${Math.round(trace.st.s * 10) / 10} 天` : '';
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px">
    <div class="small" style="margin:0"><b>${esc(plain(it.title || it.q).slice(0, 48))}</b></div>
    <div class="kp3 ss3">
      <div><b class="num">${qs.total}</b><span>${ico('pen')}作答次数</span></div>
      <div><b class="num">${qs.done ? qs.acc + '%' : '—'}</b><span>${ico('check')}正确率</span></div>
      <div><b class="num">${avgSec}</b><span>${ico('clock')}平均用时</span></div>
    </div>
    <div class="small" style="margin:0;color:var(--ink-2)">当前状态：<b>${statusLab}</b>${qs.wrong ? ` · 累计答错 ${qs.wrong} 次` : ''}${stabTxt}</div>
    ${chart}
    ${kps.length ? `<div class="kptags" style="margin-top:2px">${kps.map(k => `<button class="kptag" data-dkp="${esc(k.id)}">${ico('bulb')}${esc(k.title || '知识点')} · ${kpProgressLabel(kpProgress(k))}</button>`).join('')}</div>` : ''}
    ${atts.length ? `<div class="kpr-list">${atts.slice().reverse().slice(0, 10).map(r => {
      const ok = r.ok !== undefined ? !!r.ok : r.g >= 3;
      const cz = !ok && r.cause && CAUSE[r.cause] ? ` · ${CAUSE[r.cause].l}` : '';
      const dur = r.ms > 0 ? ` · ${Math.max(1, Math.round(r.ms / 1000))}s` : '';
      return `<div class="kpr-ev"><span class="kpr-ev-dot ${ok ? 'ok' : 'no'}" aria-hidden="true"></span><div class="grow"><div class="kpr-ev-t"><b>${ok ? '答对' : '答错'}</b><span class="kpr-ev-res ${ok ? 'ok' : 'no'}">${esc(cz + dur)}</span></div></div><span class="kpr-ev-time num">${esc(fmtRecTime(r.t))}</span></div>`;
    }).join('')}</div>` : ''}
  </div>`);
  const s = sheet('掌握分析', body);
  bindCharts(body);
  $$('[data-dkp]', body).forEach(b => b.onclick = () => { const kp = ITEMS.get(b.dataset.dkp); if (kp) { s.close(); kpRecordSheet(kp); } });
}
/* 按你的记录拟合的答对预测模型：用留出数据检验，更准才启用 */
function modelCard(fit, cid) {
  const p = fit.pfa?.[cid], pc = (a, b) => Math.round((1 - b / a) * 100);
  const ps = !p || p.n < (p.need || 0) ? `<span class="m">${ico('clock')}还需 <span class="num">${Math.max(0, MODEL_MIN.pfa - (p?.n || 0))}</span> 次</span>` : p.ok ? `<span class="pill good">${ico('check')}误差 −${pc(p.ll0, p.ll1)}%</span>` : `<span class="pill">掌握度更准</span>`;
  return `<div class="gh"><b>推荐与预测模型</b><button class="link" id="in-refit" aria-label="重新计算">${ico('sync')}</button></div><div class="group"><div class="rowi"><span class="grow"><div class="t">多维复习推荐</div><div class="m">综合正确率、错题连错、错因、答题耗时与提问记录排序</div></span><span class="pill good">${ico('check')}已启用</span></div><div class="rowi"><span class="grow"><div class="t">答对率预测</div><div class="m">按作答历史预测下一题答对概率，辅助识别薄弱点</div></span>${ps}</div></div>`;
}
/* 预测准确度校准图 */
function calibrationCard(cal) {
  const good = cal.ll < cal.base;
  return `<div class="gh"><b>预测准确度</b><span class="num">${cal.n}</span></div><div class="card calib"><div class="cb-bars">${cal.bins.map(b => `<div class="c ${b.n ? '' : 'z'}" title="预测 ${b.pred == null ? '—' : Math.round(b.pred * 100) + '%'}，实际 ${b.act == null ? '—' : Math.round(b.act * 100) + '%'}（${b.n} 次）"><i class="p" style="height:${(b.pred || 0) * 64}px"></i><i class="a" style="height:${(b.act || 0) * 64}px"></i><span>${Math.round(b.lo * 100)}</span></div>`).join('')}</div><div class="cb-leg"><span><i class="p"></i>预测</span><span><i class="a"></i>实际</span><span class="pill ${good ? 'good' : 'warn'}">${ico(good ? 'check' : 'alert')}${good ? '优于平均' : '待校准'}</span></div></div>`;
}
/* 设置里的「学情分析」：开关、推荐与答对预测模型 */
function insightSettingsSheet() {
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px"></div>`), p = P(); let open = false;
  const draw = () => {
    const fit = fitNow(), cs = shownCourses().filter(c => calibration(c.id).n >= 200);
    body.innerHTML = `<div class="group"><div class="rowi"><span class="grow"><div class="t">记录向 AI 的提问</div></span><button class="toggle" role="switch" id="s-ask" aria-checked="${p.askLog !== false}" aria-label="记录向 AI 的提问"></button></div><div class="rowi"><span class="grow"><div class="t">答错后由 AI 分析错因</div></span><button class="toggle" role="switch" id="s-diag" aria-checked="${!!p.autoDiag}" aria-label="答错后由 AI 分析错因"></button></div></div>
    <details class="adv" id="in-adv"${open ? ' open' : ''}><summary>高级：推荐模型与预测校准</summary><div class="adv-b">${modelCard(fit, shownCourses()[0]?.id)}
    ${cs.map(c => calibrationCard(calibration(c.id)).replace('<b>预测准确度</b>', `<b>预测准确度 · ${esc(c.title)}</b>`)).join('')}</div></details>`;
    $('#in-adv', body).ontoggle = e => { open = e.target.open; };
    $('#s-ask', body).onclick = () => { p.askLog = p.askLog === false; savePrefs(); draw(); };
    $('#s-diag', body).onclick = () => { if (!p.autoDiag && !AI.A) return AI.require(); p.autoDiag = !p.autoDiag; savePrefs(); draw(); };
    $('#in-refit', body)?.addEventListener('click', () => { refreshModels(true); draw(); });
  };
  sheet('学情分析', body); draw();
}
/* 个性化模型：先显示上次的结果，需要重新计算时放到页面显示之后再算，算完刷新（数据多时也不卡住切换） */
function fitNow() {
  const fit = plan().fit;
  if (!fit?.at) return refreshModels();
  setTimeout(() => { const at = plan().fit?.at; refreshModels(); const top = Nav.stack[Nav.stack.length - 1]; if (plan().fit?.at !== at && top?.view === 'insight' && top.params?.tab === 'rec') refresh(); }, 400);
  return fit;
}
