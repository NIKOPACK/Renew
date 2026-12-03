/* ============ 首页学习流：推哪几类内容、每门课的学习范围（都在「学习计划」里调） ============ */
/* 首页推荐什么 = 学习计划里打开的课程（coursePlan(id).on）、每门课的学习范围（哪几章），以及推哪几类内容。
   配置存在学习数据 app/state 的 home 字段里（随备份一起保存）：
   { learn 新内容, review 到期复习, wrong 每天穿插的错题数（0 = 不穿插）, star 每天穿插的收藏数, note 每天回顾一篇笔记,
     range: { 课程id: [章id…] } 只从这些章推荐（没有 = 全部章） }
   旧版本的首页卡片（文字、倒计时、AI 每日）已去掉：倒计时迁移成所属课程的目标日期，其余丢弃。 */
const HOME_DEFAULT = { learn: true, review: true, wrong: 0, star: 0, note: false };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/* 读配置：缺的字段补默认值，来自备份或云端的数据按类型校正 */
/** @returns {HomeCfg} */
function homeCfg() {
  const s = S(); if (!isPlainObj(s.home)) s.home = /** @type {HomeCfg} */ ({});
  const H = s.home;
  for (const k in HOME_DEFAULT) if (typeof H[k] !== typeof HOME_DEFAULT[k]) H[k] = HOME_DEFAULT[k];
  H.wrong = Math.max(0, Math.min(30, Math.round(H.wrong) || 0)); H.star = Math.max(0, Math.min(30, Math.round(H.star) || 0));
  if (!isPlainObj(H.range)) H.range = {};
  for (const k in H.range) { const r = Array.isArray(H.range[k]) ? H.range[k].map(String).filter(x => x !== '@cards') : []; if (r.length) H.range[k] = r; else delete H.range[k]; }
  if ('cards' in H && COURSES.size) { migrateHomeCards(H.cards); delete H.cards; saveState(); }
  return H;
}
/* 旧的首页卡片：还没到的倒计时变成所属课程的目标日期（已有目标日期的不覆盖） */
function migrateHomeCards(cards) {
  for (const c of Array.isArray(cards) ? cards : []) {
    if (!isPlainObj(c) || c.type !== 'count' || !DATE_RE.test(c.date) || c.date < dayKey() || !COURSES.has(c.course)) continue;
    const cp = coursePlan(c.course); if (!cp.target) cp.target = c.date;
  }
}

/* ---- 学习范围 ---- */
const homeRange = cid => homeCfg().range[cid] || null;
const secInRange = sec => { const r = homeRange(sec.course); return !r || r.includes(sec.chap); };
const inHomeRange = it => { const sec = SECS.get(it.sec); return !!sec && secInRange(sec); };
const homeDue = () => dueItems().filter(inHomeRange);
/* 某门课在学习范围内的下一节 */
function homeNextSec(c) {
  const nx = nextSection(c); if (!homeRange(c.id) || nx && secInRange(nx)) return nx;
  return courseSecs(c).find(s => secInRange(s) && ['learning', 'todo', 'empty'].includes(secStatus(s))) || null;
}
const courseBranches = c => c.chapters.map(ch => ({ id: ch.id, title: ch.title, short: chapShort(ch), n: ch.sections.length }));
function rangeLabel(c) {
  const r = homeRange(c.id); if (!r) return '全部章节';
  const brs = courseBranches(c).filter(b => r.includes(b.id)); if (!brs.length) return '全部章节';
  return brs.length === 1 ? brs[0].short : `${brs[0].short} 等 ${brs.length} 章`;
}
/* 按日期打散：同一天顺序固定，换一天换一批 */
const dayHash = s => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return x >>> 0; };
const dayShuffle = list => { const d = dayKey(); return list.map(x => [dayHash(d + (x.id || '')), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]); };
/* 错题、收藏：今天还没刷过的，穿插进学习流 */
function homeBonus(seen) {
  const H = homeCfg(), t0 = dayStart(), out = [];
  const ok = it => !seen.has(it.id) && !S().hiddenCourses[it.course] && inHomeRange(it) && (getSt(it)?.last || 0) < t0;
  if (H.wrong) out.push(...wrongItems().filter(ok).slice(0, H.wrong));
  if (H.star) { const have = new Set(out.map(it => it.id)); out.push(...dayShuffle(starItems().filter(it => ok(it) && !have.has(it.id))).slice(0, H.star)); }
  return out;
}
function noteOfDay() {
  const ns = Notes.all().filter(n => !Notes.empty(n) && (!n.course || !S().hiddenCourses[n.course])); if (!ns.length) return null;
  const old = ns.filter(n => n.updated < dayStart()), pool = old.length ? old : ns;
  return dayShuffle(pool)[0];
}

/* ---- 学习流里穿插的「笔记回顾」 ---- */
const HW_FIRST = 2, HW_EVERY = 6; // 学习流里第 3 个内容之后放第一张，之后每隔 6 个放一张
function homeSlots() {
  const n = homeCfg().note && noteOfDay();
  return { top: [], feed: n ? [{ key: 'note-' + n.id, note: n }] : [] };
}
const srcHTML = (cid, label) => { const c = COURSES.get(cid); return c ? `<i class="cdot" style="--c:${c.color}" title="${esc(c.title)}"></i><span>${esc(label || c.title)}</span>` : ''; };
function homeWidgetEl(w) { const el = h(`<article class="post hcard" data-hw="${esc(w.key)}"></article>`); el.innerHTML = homeWidgetHTML(w); return el; }
function homeWidgetHTML(w) {
  const n = w.note, sec = n.sec && SECS.get(n.sec);
  return `<div class="pin"><div class="ph"><span class="ptype hc">${ico('notebook')}笔记回顾</span><span class="src">${srcHTML(n.course, sec?.title)}</span></div>
    <h3 class="pt">${esc(n.title.trim() || '无标题笔记')}</h3>${noteSnippet(n) ? `<p class="hc-snip">${esc(noteSnippet(n))}</p>` : ''}<button class="btn soft sm hc-gen" data-hw-note="${esc(n.id)}">${ico('edit')}打开</button></div>`;
}
/* 学习流里第 i 个内容之后要不要放 */
function homeSlotAfter(feed, i) {
  const w = Daily.wfeed, j = (i - HW_FIRST) / HW_EVERY;
  if (w && i >= HW_FIRST && Number.isInteger(j) && w[j] && !$(`[data-hw="${CSS.escape(w[j].key)}"]`, feed)) feed.append(homeWidgetEl(w[j]));
}
/* 学习流到底了：还没放进去的放在结束卡片之前 */
function homeSlotRest(feed) { for (const w of Daily.wfeed || []) if (!$(`[data-hw="${CSS.escape(w.key)}"]`, feed)) feed.append(homeWidgetEl(w)); }
function bindHomeWidgets(root) {
  root.addEventListener('click', e => { const b = e.target.closest('[data-hw-note]'); if (b) go('note', { id: b.dataset.hwNote }); });
}

/* ---- 学习计划里的「首页推送」：推哪几类内容 ---- */
const HOME_PUSH = [['learn', 'layers', '新内容'], ['review', 'review', '到期复习'], ['wrong', 'alert', '错题'], ['star', 'star', '收藏'], ['note', 'notebook', '笔记回顾']];
function homePushHTML() {
  const H = homeCfg();
  return HOME_PUSH.map(([k, icon, label]) => `<div class="rowi"><span class="hico">${ico(icon)}</span><span class="grow t">${label}${k === 'wrong' && H.wrong ? `<small class="m"> · 每天 ${H.wrong} 道</small>` : k === 'star' && H.star ? `<small class="m"> · 每天 ${H.star} 张</small>` : ''}</span><button class="toggle" role="switch" aria-checked="${!!H[k]}" data-hk="${k}" aria-label="${label}"></button></div>`).join('');
}
function toggleHomePush(k) { const H = homeCfg(); H[k] = typeof HOME_DEFAULT[k] === 'number' ? (H[k] ? 0 : k === 'wrong' ? 5 : 3) : !H[k]; Motion.haptic?.(); saveState(); }
/* 某门课学哪几章 */
function rangeSheet(c, after) {
  if (!c) return;
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px"></div>`);
  const draw = () => {
    const r = homeRange(c.id), brs = courseBranches(c);
    body.innerHTML = `<div class="group"><button class="rowi" data-all><span class="chk ${r ? '' : 'on'}">${ico('check')}</span><span class="grow t">全部章节</span></button></div>
      <div class="group">${brs.map(b => `<button class="rowi" data-br="${esc(b.id)}"><span class="chk ${r && r.includes(b.id) ? 'on' : ''}">${ico('check')}</span><span class="grow"><div class="t">${esc(b.title)}</div><div class="m">${b.n} 节</div></span></button>`).join('')}</div>`;
  };
  body.onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const H = homeCfg();
    if (b.hasAttribute('data-all')) delete H.range[c.id];
    else if (b.dataset.br) {
      const set = new Set(H.range[c.id] || []); set.has(b.dataset.br) ? set.delete(b.dataset.br) : set.add(b.dataset.br);
      const all = courseBranches(c).map(x => x.id), ids = all.filter(id => set.has(id));
      if (!ids.length || ids.length === all.length) delete H.range[c.id]; else H.range[c.id] = ids;
    } else return;
    saveState(); draw();
  };
  draw(); const s = sheet(`${c.title} · 学习范围`, body); s.onclose = () => after?.();
}

/* ---- AI 助手调整首页推送：只改推哪几类内容 ---- */
const HOME_SCOPE_RULES = '首页推送（只写要改的项）：learn 是否推荐新内容（布尔），review 是否推荐到期复习（布尔），wrong 每天穿插几道错题（0~10，0 为不穿插），star 每天穿插几张收藏（0~10），note 是否每天回顾一篇用户自己的笔记（布尔）。';
function sanitizeHomeScope(sc) {
  const out = {}; if (!isPlainObj(sc)) return out;
  for (const k of ['learn', 'review', 'note']) if (typeof sc[k] === 'boolean') out[k] = sc[k];
  for (const k of ['wrong', 'star']) if (sc[k] != null && Number.isFinite(+sc[k])) out[k] = Math.max(0, Math.min(10, Math.round(+sc[k])));
  return out;
}
const SCOPE_TEXT = { learn: v => (v ? '推荐' : '不推荐') + '新内容', review: v => (v ? '推荐' : '不推荐') + '到期复习', wrong: v => v ? `每天穿插 ${v} 道错题` : '不穿插错题', star: v => v ? `每天穿插 ${v} 张收藏` : '不穿插收藏', note: v => (v ? '' : '不') + '回顾笔记' };
const describeHomeScope = sc => Object.entries(sc).map(([k, v]) => SCOPE_TEXT[k](v));
function applyHomeScope(sc) { Object.assign(homeCfg(), sc); saveState(); logEvent('调整首页推送'); }
