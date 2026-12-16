/* ============ 界面（v4：iOS 风格） ============ */
/* 课程封面：按课程名、分类中的关键词选学科图标（课程可用 icon 字段指定），书封使用线框版 */
/** @type {[RegExp, string][]} */
const TOPIC_ICONS = [
  [/数据结构|算法|algorithm|data struct|leetcode/i, 'tree'], [/组成原理|计算机组成|体系结构|硬件|芯片|cpu|电路|单片机/i, 'cpu'],
  [/操作系统|linux|unix|shell|命令行|\bos\b/i, 'terminal'], [/计算机网络|网络|tcp|http|通信/i, 'network'],
  [/编程|代码|程序|python|java|c\+\+|前端|后端|javascript|golang|rust|软件/i, 'code'], [/学习|记忆|心理|认知|脑/i, 'bulb'],
  [/统计|概率/i, 'sigma'], [/数学|高数|微积分|线代|线性代数|离散|函数|math|calculus/i, 'fn'],
  [/英语|日语|韩语|法语|德语|单词|词汇|口语|语法|english|vocab|language/i, 'translate'], [/物理|physics|力学|量子/i, 'atom'],
  [/化学|chemistry/i, 'flask'], [/生物|医学|生理|解剖|药|biology|medic/i, 'dna'], [/历史|history|古代/i, 'scroll'],
  [/法律|法学|政治|宪法|law/i, 'scales'], [/经济|金融|会计|财务|投资|管理|econom|financ/i, 'chart'], [/地理|geograph/i, 'globe'],
  [/音乐|music|乐理/i, 'music'], [/美术|设计|绘画|艺术|design|art/i, 'palette'], [/语文|文学|古诗|写作|阅读|作文/i, 'nib'],
  [/考研|考试|备考|exam/i, 'student']
];
const courseIcon = c => c.icon && IC[c.icon] ? c.icon : (TOPIC_ICONS.find(([re]) => re.test(`${c.title} ${c.cat || ''}`)) || ['', 'bookopen'])[1];
const courseMark = (c, cls = 'tico') => `<span class="${cls}" style="--c:${safeColor(c.color)}">${tileIco(courseIcon(c))}</span>`;
const coverTitleHTML = t => {
  const m = String(t || '').match(/^(.+?)([（(][^（）()]{1,14}[）)])$/);
  return m ? `${esc(m[1])}<span class="book-sub">${esc(m[2])}</span>` : esc(t);
};
const memoryCurve = `<svg viewBox="0 0 140 98" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
  <path d="M4 90H137M6 3V90" stroke-width=".7"/>
  <path d="M6 6Q10 64 35 71T132 82" stroke-dasharray="2 3"/>
  <path d="M6 6Q10 57 23 62V6Q30 46 60 55V6Q82 41 132 42"/>
  <path d="M23 62V90M60 55V90" stroke-width=".7" stroke-dasharray="2 3"/>
  <g fill="currentColor"><circle cx="6" cy="6" r="2.5"/><circle cx="23" cy="6" r="2.5"/><circle cx="60" cy="6" r="2.5"/></g>
</svg>`;
function coverHTML(c, done = false) {
  const sample = c.builtin && c.id === 'learn';
  return `<div class="cover${c.cover ? ' has-cov' : ''}" style="--c:${safeColor(c.color)}">
    ${c.cover ? `<img class="cov-img" data-cover-c="${esc(c.id)}" alt="" decoding="async">` : ''}
    <span class="cat">${sample ? '记忆与学习' : esc(c.cat)}</span>
    <b>${coverTitleHTML(c.title)}</b>
    <span class="art">${sample ? memoryCurve : ico(courseIcon(c))}</span>
    ${done ? `<span class="done">${ico('check')}</span>` : ''}
  </div>`;
}
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;

/* ---- 课程书架 ---- */
let libCat = '全部';
function studyEmpty(icon, title, hint) {
  return `<div class="empty">${tileIco(icon)}<b>${esc(title)}</b><span>${esc(hint)}</span></div>`;
}
function courseProgress(c, s) {
  const p = pct(s.learned, s.items);
  const label = !s.items ? (s.secs ? '待生成' : '空课程') : s.learned ? `已学 ${s.learned}/${s.items} 张` : '未开始';
  return { label, bar: `<div class="pbar"><i style="width:${p}%;background:${safeColor(c.color)}"></i></div>` };
}
function viewLibrary() {
  const v = $('#view'), all = shownCourses(), cats = ['全部', ...new Set(all.map(c => c.cat))];
  if (!cats.includes(libCat)) libCat = '全部';
  const groups = Object.create(null); all.filter(c => libCat === '全部' || c.cat === libCat).forEach(c => (groups[c.cat] ||= []).push(c));
  const tile = c => {
    const s = courseStats(c), progress = courseProgress(c, s);
    return `<button class="tile press" data-course="${esc(c.id)}">${coverHTML(c, s.learned > 0 && !s.remain)}<div class="tm"><b>${progress.label}</b><span>${s.secs} 节</span></div>${progress.bar}</button>`;
  };
  v.innerHTML = `<div class="wrap wide"><header class="lt"><div class="t"><h1>课程</h1></div><button class="ibtn page-action" id="newc">${ico('plus')}新建课程</button></header>
  <div class="stack"><button class="search-field" data-go="search">${ico('search')}搜索知识点、题目</button>
  ${cats.length > 2 ? `<div class="chips">${cats.map(c => `<button class="chip" data-cat="${esc(c)}" aria-pressed="${c === libCat}">${esc(c)}</button>`).join('')}</div>` : ''}
  ${!all.length ? studyEmpty('book', '书架还是空的', '新建课程或导入已有教材') : Object.entries(groups).map(([cat, cs]) => `${cat ? `<div class="gh"><b>${esc(cat)}</b><span>${cs.length} 门</span></div>` : ''}<div class="shelf">${cs.map(tile).join('')}</div>`).join('')}
  ${MATS.size ? `<div class="group icons"><button class="rowi" data-go="materials"><span class="tico" style="--c:#6e7582">${tileIco('folder')}</span><span class="grow"><div class="t">全部资料</div><div class="m">${MATS.size} 份${(n => n ? ` · ${n} 份未归类` : '')([...MATS.values()].filter(m => !m.course || !COURSES.has(m.course)).length)}</div></span>${ico('chev', 'chev')}</button></div>` : ''}
  </div></div>`;
  $$('[data-cat]', v).forEach(b => b.onclick = () => { libCat = b.dataset.cat; refresh(); Motion.rise($$('#view .shelf .tile'), { y: 8, scale: .97, d: 210, step: 16, max: 150 }); });
  $$('[data-course]', v).forEach(b => b.onclick = () => go('course', { id: b.dataset.course }));
  $('#newc').onclick = newCourseSheet;
}

/* ---- 课程详情 ---- */
/* 小节状态圆点的读屏文字；「标记已学」「暂不学」「待生成」右边已经写着，圆点不再重复 */
const STI_LABEL = { done: '已学完', learning: '学习中', todo: '未开始' };
function viewCourse({ id }) {
  const c = COURSES.get(id), v = $('#view'); if (!c) return back();
  const s = courseStats(c), progress = courseProgress(c, s), cp = coursePlan(id), next = nextSection(c);
  const secRow = sec => { const st = secStatus(sec), p = secProg(sec), all = p.kp + p.q, d = p.kpd + p.qd;
    const right = next && next.id === sec.id ? '<span class="pill acc">下一节</span>' : st === 'empty' ? '<span class="pill">待生成</span>' : st === 'external' ? '<span class="pill warn">标记已学</span>' : st === 'skip' ? '<span class="pill">暂不学</span>' : st === 'learning' ? `<span class="r num">${d}/${all}</span>` : st === 'done' ? '' : `<span class="r num">${all}</span>`;
    return `<button class="rowi" data-sec="${sec.id}"><span class="sti" data-s="${st}" style="--p:${pct(d, all)}%" ${STI_LABEL[st] ? `role="img" aria-label="${STI_LABEL[st]}"` : 'aria-hidden="true"'}>${st === 'done' ? ico('check') : st === 'external' ? ico('sync') : ''}</span><span class="grow"><div class="t">${esc(sec.title)}</div></span>${secMastery(sec).st === 'weak' ? '<span class="wdot" title="薄弱" role="img" aria-label="薄弱"></span>' : ''}${right}${ico('chev', 'chev')}</button>`; };
  v.innerHTML = appbar('', `<button class="ibtn" id="cmore" aria-label="更多">${ico('more')}</button>`) + `<div class="wrap wide"><div class="stack">
  <div class="chead">${coverHTML(c)}<div class="grow"><h1>${esc(c.title)}</h1><div class="m cmeta"><span>${ico('list')}${s.secs} 节</span>${s.due ? `<span class="due">${ico('review')}${s.due}</span>` : ''}<span class="pc">${progress.label}</span>${(() => { const w = courseInsight(c).weak.length; return w ? `<button class="cm-weak" id="cins" aria-label="薄弱知识点 ${w} 个">${ico('alert')}${w}</button>` : ''; })()}</div>${progress.bar}</div></div>
  ${c.desc || c.author || c.source ? `<p class="cdesc">${[c.desc, c.source ? `来源：${c.source}` : '', c.author ? `整理：${c.author}` : ''].filter(Boolean).map(esc).join(' · ')}</p>` : ''}
  ${next ? `<button class="btn pri block" id="cont">${ico('play', '', 'fill')}${secStatus(next) === 'learning' ? '继续' : '开始'}：${esc(next.title)}</button>` : `<button class="btn soft block" data-review-course="${esc(c.id)}">${ico('review')}复习这门课</button>`}
  <div class="qa4"><button id="cnotes"><span class="ib">${tileIco('doc')}</span>讲义</button><button id="cmat"><span class="ib">${tileIco('folder')}</span>资料</button><button id="cprac"><span class="ib">${tileIco('pen')}</span>练习</button>${next ? `<button id="crev"><span class="ib">${tileIco('review')}</span>复习</button>` : ''}<button id="cinsb"><span class="ib">${tileIco('insight')}</span>学习情况</button></div>
  ${s.emptySecs ? `<div class="group"><button class="rowi" id="cgen"><span class="grow"><div class="t" style="color:var(--accent)">AI 生成 ${s.emptySecs} 个空小节</div></span>${ico('chev', 'chev')}</button></div>` : ''}
  ${c.chapters.map(ch => { const done = ch.sections.filter(x => ['done', 'external'].includes(secStatus(x))).length; return `<div class="gh" id="ch-${esc(ch.id)}"><b>${esc(ch.title)}</b><span class="num">${done}/${ch.sections.length}</span></div><div class="group" style="--sepl:50px">${ch.sections.map(secRow).join('')}</div>`; }).join('')}
  </div></div>`;
  $('[data-back]', v).onclick = back;
  $('#cont')?.addEventListener('click', () => startSection(next.id));
  $('[data-review-course]', v)?.addEventListener('click', () => openReview('review', { course: c.id }));
  $$('[data-sec]', v).forEach(b => b.onclick = () => go('section', { id: b.dataset.sec }));
  $('#cprac').onclick = () => practiceCourse(c);
  $('#crev')?.addEventListener('click', () => openReview('review', { course: c.id })); $('#cinsb').onclick = () => go('review', { tab: 'status', course: c.id }, { tab: true });
  $('#cgen')?.addEventListener('click', () => batchGenSheet(c));
  $('#cnotes').onclick = () => go('notes', { course: c.id });
  $('#cmat').onclick = () => go('cmats', { id: c.id });
  $('#cins')?.addEventListener('click', () => go('review', { tab: 'status', course: c.id, sort: 'pct' }, { tab: true }));
  if (!c.builtin) {
    const cov = $('.chead .cover', v);
    if (cov) { cov.style.cursor = 'pointer'; cov.title = '设置封面'; cov.onclick = () => courseCoverSheet(c); }
  }
  $('#cmore').onclick = () => menuSheet(c.title, [
    { icon: 'network', label: '知识关系图', run: () => coursePathSheet(c) },
    { icon: 'list', label: '课程质量检查', run: () => courseAuditSheet(c) },
    { icon: 'download', label: '导出', run: () => exportSheet(c) },
    !c.builtin && c.remote?.url && { icon: 'web', label: '从网络更新', run: () => updateRemoteCourse(c) },
    { icon: 'target', label: cp.on ? '移出今日任务' : '加入今日任务', run: () => { cp.on = !cp.on; saveState(); refresh(); } },
    { icon: 'sync', label: '同步进度', run: () => syncSheet(c) },
    { icon: 'scan', label: '录题', run: () => captureSheet({ course: c.id }) },
    !c.builtin && { icon: 'image', label: '设置封面', run: () => courseCoverSheet(c) },
    !c.builtin && { icon: 'edit', label: '编辑目录', run: () => editOutlineSheet(c) },
    c.builtin ? { icon: 'eyeoff', label: '从书架隐藏', run: () => { S().hiddenCourses[c.id] = 1; cp.on = false; saveState(); go('library', {}, { tab: true }); } }
      : { icon: 'trash', label: '删除课程', cls: 'danger', run: () => deleteCourse(c) }
  ]);
  if (next && !Nav.stack[Nav.stack.length - 1].y) { const el = $('#ch-' + next.chap); if (el && next.chap !== c.chapters[0].id) requestAnimationFrame(() => scrollTo(0, el.getBoundingClientRect().top + scrollY - 120)); }
}

/* ---- 小节 ---- */
function viewSection({ id }) {
  const sec = SECS.get(id), v = $('#view'); if (!sec) return back();
  const c = COURSES.get(sec.course), ch = CHAPS.get(sec.chap), st = secStatus(sec), p = secProg(sec), kps = secKps(sec), qs = secQs(sec);
  const learnDone = p.l && p.ld === p.l, pracDone = !p.p || p.pd === p.p, allDone = learnDone && pracDone;
  const step = (cls, n, t, m) => `<div class="s ${cls}"><span class="c">${cls === 'done' ? ico('check') : n}</span><b>${t}</b><span>${m}</span></div>`;
  v.innerHTML = appbar('', `<button class="ibtn" id="smore" aria-label="更多">${ico('more')}</button>`) + `<div class="wrap"><div class="stack">
  <header style="padding:4px 4px 0"><div class="eyebrow" style="color:${c.color}">${esc(ch.title)}</div><h1 class="phead">${esc(sec.title)}</h1><button class="small" id="sst" style="color:var(--ink-2)"><span class="sst-c" data-s="${st}">${SEC_LABEL[st]}</span><span class="sst-n">${ico('bulb')}${p.kp}</span><span class="sst-n">${ico('pen')}${p.q}</span>${ico('chev', 'chev')}</button></header>
  ${st === 'empty' ? `<div class="card card-in" style="display:flex;flex-direction:column;gap:12px;align-items:center;text-align:center;padding:28px 18px"><span class="round acc" style="width:56px;height:56px">${ico('wand', '', 'duo')}</span><b style="font-size:18px">这一节还没有内容</b>${sec.points.length ? `<span class="small">${sec.points.map(esc).join(' · ')}</span>` : ''}<button class="btn pri block" id="egen">${ico('wand')}生成本节内容</button><div class="row" style="justify-content:center;gap:4px"><button class="btn ghost" id="enew">${ico('pen')}手动新建</button><button class="btn ghost" id="eimp">导入卡片文本</button></div></div>`
    : `<div class="card"><div class="steps3">${step(learnDone ? 'done' : 'cur', 1, '学习', `${p.ld}/${p.l}`)}<span class="ln"></span>${step(learnDone && p.p && !pracDone ? 'cur' : p.p && pracDone ? 'done' : '', 2, '练习', `${p.pd}/${p.p}`)}<span class="ln"></span>${step(allDone ? 'done' : '', 3, '小结', allDone ? '完成' : '—')}</div>
    <div style="padding:10px 16px 16px;display:flex;flex-direction:column;gap:6px"><button class="btn pri block" id="start">${ico('play', '', 'fill')}${st === 'todo' ? '开始学习' : st === 'done' ? '重新学习' : learnDone ? '继续练习' : '继续学习'}</button>
    <div class="row" style="justify-content:center;gap:4px">${p.p ? `<button class="btn ghost sm" id="prac">${ico('pen')}练习</button>` : ''}<button class="btn ghost sm" id="snotes">${ico('doc')}讲义</button><button class="btn ghost sm" id="sgen">${ico('wand')}补充</button></div></div></div>`}
  ${st !== 'empty' ? `<div class="gh"><b>知识点</b><span>${p.kpd}/${p.kp}</span><button class="link" data-new="kp">${ico('plus')}新建</button></div>` : ''}${kps.length ? `<div class="group" style="--sepl:36px">${kps.map(it => { const kn = kpQuestions(it).all.length; return `<div><button class="rowi" data-kp="${esc(it.id)}"><span class="dotst ${kpDot(it)}"></span><span class="grow"><div class="t">${esc(it.title || '知识点')}${it.imp >= 2 ? '<span class="badge-hot" title="高频"></span>' : ''}${kn ? `<span class="kp-qcnt">${kn} 题</span>` : ''}</div><div class="kprev">${previewHTML(it.q, 80)}</div></span>${ico('chev', 'chev')}</button></div>`; }).join('')}</div>` : ''}
  ${st !== 'empty' ? `<div class="gh"><b>练习</b><span>${p.qd}/${p.q}</span><button class="link" data-new="choice">${ico('plus')}新建</button></div>` : ''}${qs.length ? `<div class="group" style="--sepl:36px">${qs.map(it => { const s = getSt(it), qs0 = questionStats(it), lw = s?.lapses && !s.cl ? lastWrong(it.id) : null, k1 = kpsOf(it).map(kid => ITEMS.get(kid)?.title).find(Boolean); const qStatTxt = qs0.done ? `做过 ${qs0.total} 次 · ${qs0.acc}%` : '新题'; return `<div class="qrow"><button class="rowi" data-q="${it.id}"><span class="dotst ${!s ? '' : s.lr === 1 ? 'n' : 'y'}"></span><span class="grow"><div class="m" style="margin:0 0 2px;color:var(--warn);font-weight:600">${TYPE_LABEL[it.t]}<span class="qstat ${qs0.status} num">${qStatTxt}</span>${k1 ? `<span class="qcause">${ico('bulb')}${esc(k1.slice(0, 12))}</span>` : ''}${lw?.cause && CAUSE[lw.cause] ? `<span class="qcause" title="${CAUSE[lw.cause].l}">${ico(CAUSE[lw.cause].i)}${CAUSE[lw.cause].l}</span>` : ''}${it.src === 'variant' ? `<span class="qcause src">${ico('repeat')}变式</span>` : ''}</div><div class="t" style="font-size:15px">${previewHTML(it.title || it.q, 70)}</div></span></button><button class="ibtn qed" data-edit="${it.id}" aria-label="编辑">${ico('pen')}</button></div>`; }).join('')}</div>` : ''}
  </div></div>`;
  $('[data-back]', v).onclick = back;
  $('#start')?.addEventListener('click', () => startSection(id));
  $('#prac')?.addEventListener('click', () => { S().cur[c.id] = id; saveState(); go('session', { kind: 'section', sid: id, step: 'practice' }); });
  $('#sgen')?.addEventListener('click', () => genSheet({ sid: id }));
  $('#snotes')?.addEventListener('click', () => go('notes', { course: c.id, sec: id }));
  $('#egen')?.addEventListener('click', () => genSheet({ sid: id }));
  $('#eimp')?.addEventListener('click', () => importSheet(id));
  $('#enew')?.addEventListener('click', () => itemEditSheet({ sid: id, type: 'kp' }));
  $$('[data-new]', v).forEach(b => b.onclick = () => itemEditSheet({ sid: id, type: b.dataset.new }));
  $('.stack', v).addEventListener('click', e => {
    const b = e.target.closest('[data-edit]'); if (b && ITEMS.has(b.dataset.edit)) { e.stopPropagation(); itemEditSheet({ it: ITEMS.get(b.dataset.edit) }); return; }
    const st = e.target.closest('[data-kp-study]'); if (st && ITEMS.has(st.dataset.kpStudy)) { e.stopPropagation(); Detail.open({ it: ITEMS.get(st.dataset.kpStudy) }, 'd'); return; }
    const kp = e.target.closest('[data-kp-prac]'); if (kp && ITEMS.has(kp.dataset.kpPrac)) { e.stopPropagation(); practiceKp(ITEMS.get(kp.dataset.kpPrac)); }
  });
  $('#sst').onclick = () => statusSheet(id);
  $$('[data-kp]', v).forEach(b => b.onclick = () => {
    const w = b.parentElement, ex = $('.kopen', w), chev = $('.chev', b);
    chev.style.transition = 'transform .3s var(--e-ios)';
    if (ex) { chev.style.transform = ''; Motion.collapse(ex, () => ex.remove()); return; }
    const it = ITEMS.get(b.dataset.kp); chev.style.transform = 'rotate(90deg)';
    const kn = kpQuestions(it).all.length;
    const kx = w.appendChild(h(`<div class="kopen" data-cid="${esc(c.id)}"><div class="md">${md(it.q)}</div>${it.d ? `<div class="panel open"><div class="ph2">${ico('bookopen')}详细学习</div><div class="pb md">${md(it.d)}</div></div>` : ''}<div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap">${it.d || kn ? `<button class="btn pri sm" data-kp-study="${esc(it.id)}">${ico('bookopen', '', 'fill')}详细学习</button>` : ''}<button class="btn soft sm" data-edit="${it.id}">${ico('pen')}编辑</button></div></div>`)); hydrateCourseImgs(kx, c.id); Motion.expand(kx);
  });
  $$('[data-q]', v).forEach(b => b.onclick = () => go('session', { kind: 'section', sid: id, step: 'practice', only: b.dataset.q }));
  $('#smore').onclick = () => menuSheet(sec.title, [
    { icon: 'review', label: '复习本节', run: () => openReview('section-review', { sid: id }) },
    AI.A && kps.length > 1 && qs.length && { icon: 'link', label: 'AI 关联知识点与题目', run: async () => { toast('正在匹配关联…'); try { const n = await tagSection(sec); saveState(); refresh(); toast(n ? `已关联 ${n} 道题` : '本节题目已有明确关联'); } catch (e) { toast(AI.err(e)); } } },
    { icon: 'edit', label: '写本节笔记', run: () => newNote({ course: c.id, sec: id, ai: true }) },
    { icon: 'list', label: '调整顺序', run: () => secOrderSheet(id) },
    { icon: 'upload', label: '导入卡片文本', run: () => importSheet(id) },
    { icon: 'download', label: '导出本节', run: () => exportSheet(c, sec) }
  ]);
}

/* ---- 学习会话 ---- */
function sessionBar(pr) {
  let crumb, steps = '', dot = '', sub = '';
  const done = [...Feed.posts.values()].filter(p => p.g != null).length, tot = Math.max(1, Feed.queue.length);
  const doneAll = Feed.queue.length > 0 && Feed.rendered >= Feed.queue.length && done >= Feed.queue.length;
  if (pr.kind === 'section') {
    const sec = SECS.get(pr.sid), c = COURSES.get(sec.course), p = secProg(sec);
    dot = `<i class="cdot" style="--c:${safeColor(c.color)}"></i>`;
    crumb = `${c.title} · ${sec.title}`;
    steps = `<div class="fpill ssteps">${[['learn', '学习', p.l && p.ld === p.l], ['practice', '练习', p.p && p.pd === p.p], ['summary', '小结', false]].map(([k, l, d]) => `<button data-step="${k}" aria-pressed="${pr.step === k}">${d && pr.step !== k ? ico('check') : ''}${l}</button>`).join('')}</div>`;
  } else if (pr.kpFlow && pr.kpId) {
    const kp = ITEMS.get(pr.kpId), sec = kp && SECS.get(kp.sec), c = kp && COURSES.get(kp.course);
    if (c) dot = `<i class="cdot" style="--c:${safeColor(c.color)}"></i>`;
    crumb = `${kp?.title || pr.lab || '练习'}${sec ? ' · ' + sec.title : ''}`;
    if (pr.skippedHighAcc > 0) sub = `智能抽题 · 已跳过 ${pr.skippedHighAcc} 道高正确率题`;
    steps = `<div class="kstep-bar" id="kpsteps" aria-label="学习步骤"><button type="button" class="ks done" data-kp-peek="${esc(pr.kpId)}"><b>${ico('check')}</b>学习</button><span class="ks-sep" aria-hidden="true"></span><span class="ks ${doneAll ? 'done' : 'on'}"><b>${doneAll ? ico('check') : '2'}</b>练习</span><span class="ks-sep" aria-hidden="true"></span><span class="ks ${doneAll ? 'on' : ''}"><b>3</b>完成</span></div>`;
  } else {
    const it0 = pr.kind === 'items' && ITEMS.get(pr.ids?.[0]);
    const c = it0 ? COURSES.get(it0.course) : pr.course ? COURSES.get(pr.course) : pr.sid ? COURSES.get(SECS.get(pr.sid)?.course) : null;
    if (c) dot = `<i class="cdot" style="--c:${safeColor(c.color)}"></i>`;
    crumb = (pr.lab || { review: '智能推荐复习', 'date-review': '按日期复习', 'free-review': '自由复习', wrong: '错题巩固', star: '收藏', 'section-review': '复习本节', items: '查看' }[pr.kind] || '复习') + ' · ' + (it0 ? SECS.get(it0.sec).title : pr.course ? COURSES.get(pr.course).title : pr.sid ? SECS.get(pr.sid).title : '全部课程');
    if (pr.skippedHighAcc > 0) sub = `智能抽题 · 已跳过 ${pr.skippedHighAcc} 道高正确率题`;
  }
  const pctW = pr.step === 'summary' ? 100 : done / tot * 100;
  return `<div class="readprog"><i id="sp" style="width:${pctW}%"></i></div>
    <div class="fbar sfbar"><div class="wrap"><button class="fbtn" data-close-s aria-label="退出">${ico('close')}</button><span class="grow"></span>${steps}<span class="grow"></span><div class="fpill">${pr.step === 'summary' ? '' : `<span class="scnt" id="sc">${done}/${Feed.queue.length}</span>`}<button class="ibtn" data-typo aria-label="阅读排版">${ico('aa')}</button></div></div></div><div class="fsp"></div>
    <div class="wrap"><div class="scrumb">${dot}<span>${esc(crumb)}</span>${sub ? `<span class="scrumb-sub">${esc(sub)}</span>` : ''}</div></div>`;
}
function postHTML(p) {
  const it = p.it, c = COURSES.get(it.course), sec = SECS.get(it.sec), showSrc = Feed.params?.kind !== 'section' && !!(c || sec);
  const reviewKp = p.reviewKpId ? ITEMS.get(p.reviewKpId) : null;
  const metaParts = [];
  if (reviewKp) metaParts.push(`复习 · ${reviewKp.title || '知识点'}`);
  else if (it.t === 'kp' && p.g != null) metaParts.push(p.g === 1 ? '待巩固' : (p.review ? '已复习' : '已学习'));
  else if (it.t === 'kp' && p.review) metaParts.push('复习');
  if (showSrc && !reviewKp && (sec?.title || c?.title)) metaParts.push(sec?.title || c?.title || '');
  const metaHTML = metaParts.length ? `<span class="ph-sep" aria-hidden="true">·</span><span class="ph-meta">${esc(metaParts.join(' · '))}</span>` : '';
  const head = `<div class="ph"><span class="ptype">${TYPE_LABEL[it.t]}</span>${metaHTML}<span class="ph-sp"></span>${it.img ? `<button class="orig" data-act="orig" aria-label="原图">${ico('image')}</button>` : ''}<button class="more" data-act="more" aria-label="更多：问 AI、笔记、收藏">${ico('more')}</button></div>`;
  let body = '', foot = '';
  const note = S().notes?.[it.id] ? panel('noteOpen', '我的笔记', 'edit', S().notes[it.id], p.noteOpen) : '';
  if (it.t === 'kp') {
    body = `<h3 class="pt">${esc(it.title || '知识点')}</h3>`;
    if (p.phase === 'front') {
      const n = String(it.q || '').split('\n').filter(l => /^\s*(?:[-*•]|\d+[.)、])\s+/.test(l)).length;
      body += `<div class="recall" data-act="reveal" role="button" tabindex="0" aria-label="显示要点"><div class="rc-bars">${Array.from({ length: Math.min(6, n || 3) }, (_, i) => `<i style="width:${[92, 76, 84, 64, 80, 70][i]}%"></i>`).join('')}</div><div class="rc-t">${ico('brain')}${n ? `回忆 ${n} 条要点` : '回忆要点'}</div></div>`;
      foot = `<button class="btn pri block" data-act="reveal">${ico('eye')}显示要点</button>`;
    } else {
      body += `<div class="keypts md">${md(it.q)}</div>`;
      if (p.g != null) {
        const prog = kpProgress(it);
        const isWeak = p.g === 1;
        const doneTxt = `${kpFeedback(p)} · ${kpProgressLabel(prog)}`;
        foot = `<div class="kp-foot done"><span class="kp-st ${isWeak ? 'rec' : 'ok'}">${ico(isWeak ? 'aim' : 'check')}${esc(doneTxt)}</span><button class="link sm" data-act="detail" data-k="d">详细学习</button></div>`;
      } else if (p.review) {
        foot = `<div class="kp-foot"><button class="btn soft" data-act="rate" data-g="1">还没记住</button><button class="btn pri" data-act="rate" data-g="3">记住了</button><button class="link sm" data-act="detail" data-k="d">详解</button></div>`;
      } else {
        foot = `<div class="kp-foot kp-new"><button class="link" data-act="detail" data-k="d">读详解${ico('chev')}</button><button class="link" data-act="rate" data-g="3">我已理解</button></div>`;
      }
    }
  } else if (it.t === 'choice' || it.t === 'multi') {
    const done = p.phase === 'back', ans = [].concat(it.a);
    body = (it.title ? `<h3 class="pt">${esc(it.title)}</h3>` : '') + `<div class="md qstem">${md(it.q)}</div><div class="opts">` + it.o.map((o, i) => {
      let cls = ''; if (done) { if (ans.includes(i)) cls = 'ok'; else if (p.picks.has(i)) cls = 'no'; } else if (p.picks.has(i)) cls = 'sel';
      return `<button class="opt ${cls}" data-act="opt" data-i="${i}" ${done ? 'disabled' : ''}><span class="k">${String.fromCharCode(65 + i)}</span><span class="md">${md(o, { inline: true })}</span></button>`;
    }).join('') + `</div>`;
    if (!done && it.t === 'multi') foot = `<button class="btn pri block" data-act="submit" ${p.picks.size ? '' : 'disabled'}>提交</button>`;
    if (done) body += qResultHTML(p);
  } else if (it.t === 'tf') {
    const done = p.phase === 'back';
    body = `<div class="md qstem">${md(it.q)}</div><div class="tf">` + [[true, '对'], [false, '错']].map(([val, l]) => { let cls = ''; if (done) { if (val === it.a) cls = 'ok'; else if (p.pick === val) cls = 'no'; } return `<button class="opt ${cls}" data-act="tf" data-v="${val}" ${done ? 'disabled' : ''}>${ico(val ? 'check' : 'x')}${l}</button>`; }).join('') + `</div>`;
    if (done) body += qResultHTML(p);
  } else if (it.t === 'cloze') {
    const n = clozeCount(it.q), all = p.phase === 'back' || p.rev.size >= n;
    body = (it.title ? `<h3 class="pt">${esc(it.title)}</h3>` : '') + `<div class="md qstem">${md(it.q, { cloze: true, revealAll: all, revealed: p.rev })}</div>`;
    if (all) { body += inlineSolHTML(p); foot = selfRateBar(p); } else foot = `<button class="btn soft block" data-act="reveal">显示全部答案</button>`;
  } else if (it.t === 'qa') {
    body = (it.title ? `<h3 class="pt">${esc(it.title)}</h3>` : '') + `<div class="md qstem">${md(it.q)}</div>`;
    if (p.phase === 'back') { body += `<div class="qans"><div class="qans-h">参考答案</div><div class="md">${md(it.a)}</div></div>` + inlineSolHTML(p); foot = selfRateBar(p); }
    else foot = `<button class="btn pri block" data-act="reveal">显示答案</button>`;
  } else if (it.t === 'think') {
    const st = it.st || [], shown = p.phase === 'back' ? st.length : p.step;
    body = (it.title ? `<h3 class="pt">${esc(it.title)}</h3>` : '') + `<div class="md qstem">${md(it.q)}</div>`;
    if (shown) body += `<div class="steps2">${st.slice(0, shown).map((s, i) => `<div class="s"><span class="n">${i + 1}</span><div class="md">${md(s)}</div></div>`).join('')}</div>`;
    if (p.phase === 'back') { if (it.a) body += `<div class="qans"><div class="qans-h">结论</div><div class="md">${md(it.a)}</div></div>`; body += inlineSolHTML(p); foot = selfRateBar(p); }
    else foot = `<div class="acts">${shown < st.length ? `<button class="btn" data-act="step">提示 ${shown + 1}/${st.length}</button>` : ''}<button class="btn pri" data-act="reveal">看结论</button></div>`;
  }
  if (it.unk) body += `<div class="unk">${ico('alert')}答案待确认</div>`;
  const isSelfDone = isQ(it) && p.auto == null && p.g != null;
  if (isSelfDone && p.g === 1) body += wrongActionsHTML(p);
  return `<div class="pin${it.t === 'kp' ? ' kp-pin' : ''}">${head}${body}${note}<div class="pf">${foot}</div></div>`;
}
function inlineSolHTML(p) {
  const x = p.it.x;
  if (!x) return '';
  const txt = plain(x);
  const compact = txt.length <= 240 && !/```|\n\s*\|/.test(x);
  if (compact) return `<div class="qexp md">${md(x)}</div>`;
  return `<div class="qexp"><div class="qexp-pv">${previewHTML(x, 120)}</div><button class="link sm" data-act="detail" data-k="x">查看完整解答</button></div>`;
}
function qResultHTML(p) {
  if (p.auto == null) return '';
  const it = p.it, ok = !!p.auto;
  const rep = p.att && !ok ? sameWrongCount(p.att) : 0;
  const primaryKp = p.reviewKpId ? ITEMS.get(p.reviewKpId) : (p.kpSync?.primary || questionKps(it).all[0] || null);
  let kpRight = '';
  if (ok && primaryKp) {
    const pctHint = ` · ${kpProgressLabel(kpProgress(primaryKp))}`;
    kpRight = `<button class="qkp-link" data-act="recall-kp" data-kid="${esc(primaryKp.id)}">${esc(primaryKp.title || '知识点')}${esc(pctHint)}</button>`;
  }
  const vHead = ok
    ? `<div class="verdict ok" role="status">${ico('check')}<span>正确</span>${kpRight}</div>`
    : `<div class="verdict no" role="status">${ico('x')}<span>答案：${ansText(it)}</span>${rep >= 2 ? `<span class="rep-txt">第 ${rep} 次选错</span>` : ''}</div>`;
  return `<div class="qres">${vHead}${inlineSolHTML(p)}${!ok ? wrongActionsHTML(p) : ''}</div>`;
}
function wrongActionsHTML(p) {
  const it = p.it, qk = questionKps(it), rel = relatedQuestions(it);
  const kps = p.reviewKpId && ITEMS.has(p.reviewKpId)
    ? [ITEMS.get(p.reviewKpId), ...qk.all.filter(k => k.id !== p.reviewKpId)]
    : qk.all;
  const links = [];
  if (kps.length) {
    links.push(...kps.slice(0, 2).map(k => `<button class="link sm" data-act="recall-kp" data-kid="${esc(k.id)}">回顾：${esc(k.title || '知识点')}</button>`));
  } else {
    links.push(`<button class="link sm" data-act="link-kp">关联知识点</button>`);
  }
  if (rel.items.length) links.push(`<button class="link sm" data-act="expand-kp">练一道同类题</button>`);
  const cz = p.att?.cause && CAUSE[p.att.cause] ? CAUSE[p.att.cause].l : '';
  links.push(`<button class="link sm muted" data-act="cause-tog">${cz ? `错因：${cz}` : '标记错因'}</button>`);
  return `<div class="qwrong-bar">${links.join('<span class="qw-sep" aria-hidden="true">·</span>')}</div>${p.causeOpen ? causeRow(p) : (p.att?.why ? `<div class="cz-why"><span>${esc(p.att.why)}</span></div>` : '')}`;
}
function panel(key, label, icon, content, open, cls = '') {
  return `<div class="panel ${cls} ${open ? 'open' : ''}"><button class="ph2" ${cls === 'ans' ? '' : `data-act="tog" data-k="${key}"`}>${ico(icon)}<span class="pl">${label}</span>${!open && key === 'open' ? `<span class="pv">${esc(plain(content).slice(0, 36))}</span>` : ''}${cls === 'ans' ? '' : ico('chev', 'chev')}</button>${open ? `<div class="pb md">${md(content)}</div>` : ''}</div>`;
}
function selfRateBar(p) {
  const rated = p.g != null;
  const kpName = p.kpSync?.primary?.title;
  const note = rated
    ? (p.g === 1 ? '已记入错题 · 知识点待巩固' : (kpName ? `已掌握 · 已同步「${kpName}」` : '已掌握'))
    : '';
  return `${note ? `<div class="rated">${esc(note)}</div>` : ''}<div class="q-self ${rated ? 'done' : ''}"><button class="btn soft ${p.g === 1 ? 'on no' : ''}" data-act="rate" data-g="1">没掌握</button><button class="btn ${p.g != null && p.g >= 3 ? 'pri on ok' : 'pri'}" data-act="rate" data-g="3">已掌握</button></div>`;
}
/* 答错后的错因：仅在用户点击「标记错因」时展开 */
function causeRow(p) {
  const r = p.att; if (!r || r.ok !== false) return '';
  const cls = k => r.cause !== k ? '' : r.by === 'rule' ? 'sug' : r.by === 'ai' ? 'sug ai' : 'on';
  return `<div class="causes" role="group" aria-label="错因">${CAUSES.map(([k, l, i]) => `<button class="cz-c ${cls(k)}" data-act="cause" data-c="${k}" aria-pressed="${r.cause === k && r.by === 'me'}">${ico(i)}<span>${l}</span></button>`).join('')}${AI.A ? `<button class="cz-ai ${p.diag ? 'busy' : ''}" data-act="cause-ai" aria-label="AI 判断错因" ${p.diag ? 'disabled' : ''}>${p.diag ? '<span class="spin"></span>' : ico('spark')}</button>` : ''}</div>${r.why ? `<div class="cz-why"><span>${esc(r.why)}</span></div>` : ''}`;
}
function endCard(pr) {
  if (pr.kind === 'daily') return dailyEndCard();
  const el = h(`<article class="post"><div class="endc"></div></article>`), box = $('.endc', el);
  if (pr.kpFlow && pr.kpId && ITEMS.has(pr.kpId)) {
    const kp = ITEMS.get(pr.kpId), sec = SECS.get(kp.sec), c = COURSES.get(kp.course);
    const qs = [...Feed.results.values()].filter(r => r.q);
    const right = qs.filter(r => r.ok).length;
    const prog = kpProgress(kp);
    const beforePct = typeof pr.beforePct === 'number' ? pr.beforePct : prog.pct;
    const gain = prog.pct - beforePct;
    const secKpsList = sec ? secKps(sec) : [];
    const nextKp = secKpsList.find(k => k.id !== kp.id && !getSt(k)) || secKpsList.find(k => k.id !== kp.id && kpProgress(k).tone === 'low') || null;
    const secAllDone = secKpsList.length > 0 && secKpsList.every(k => !!getSt(k));
    const nextSec = secAllDone && c ? (() => { const all = courseSecs(c), i = all.indexOf(sec); return all.slice(i + 1).find(s => ['todo', 'learning'].includes(secStatus(s))); })() : null;
    if (qs.length && right > 0) setTimeout(() => Motion.confetti(), 250);
    const title = secAllDone ? `完成本节：${sec.title}` : `完成练习：${kp.title || '知识点'}`;
    const sub = secAllDone
      ? `本节 ${secKpsList.length} 个知识点已全部完成`
      : nextKp ? `本节还有 ${secKpsList.filter(k => !getSt(k)).length || 1} 个知识点待巩固` : `知识点已巩固`;
    const primaryAct = nextKp
      ? `<button class="btn pri" data-kp-next="${esc(nextKp.id)}">${ico('play', '', 'fill')}下一个：${esc(nextKp.title || '知识点')}</button>`
      : nextSec
        ? `<button class="btn pri" data-sec-next="${esc(nextSec.id)}">${ico('play', '', 'fill')}下一节：${esc(nextSec.title)}</button>`
        : `<button class="btn pri" data-kp-finish>${ico('check')}完成本小节</button>`;
    const hasMorePool = (pr.poolSize || 0) > (pr.ids?.length || 0) || pr.ids?.length > 0;
    const ringColor = statusRingColor(prog.pct, prog.pct);
    box.innerHTML = `<div class="kpend-ring">
        ${ring(prog.pct / 100, 68, 5, ringColor)}
        <b class="num" data-gain-num>${beforePct}%</b>
      </div>
      <h3>${esc(title)}</h3>
      <p>${esc(sub)}</p>
      <div class="kpend-meta">
        <span>本次答对 <b class="num">${right}/${qs.length}</b></span>
        <span aria-hidden="true">·</span>
        <span>当前掌握 <b class="num">${prog.pct}%</b>${gain > 0 ? `<em class="kpend-gain num">+${gain}%</em>` : ''}</span>
      </div>
      <div class="acts">
        ${primaryAct}
        ${hasMorePool ? `<button class="btn soft" data-kp-again="${esc(kp.id)}">${ico('repeat')}再练一组新题</button>` : ''}
        ${nextKp || nextSec ? `<button class="btn ghost" data-kp-finish>返回</button>` : ''}
      </div>`;
    const numEl = $('[data-gain-num]', box);
    if (Motion.ok()) {
      Motion.anim($('.kpend-ring', box), [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 300, easing: Motion.SPRING, fill: 'backwards' });
      const gainEl = $('.kpend-gain', box);
      if (gainEl) Motion.anim(gainEl, [{ opacity: 0, transform: 'translateY(4px) scale(.86)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 220, easing: Motion.SPRING, fill: 'backwards' });
    }
    if (numEl) {
      if (gain > 0 && Motion.ok()) {
        const t0 = performance.now(), dur = 760;
        const step = now => {
          const k = Math.min(1, (now - t0) / dur);
          const eased = 1 - Math.pow(1 - k, 3);
          numEl.textContent = Math.round(beforePct + gain * eased) + '%';
          if (k < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      } else {
        numEl.textContent = prog.pct + '%';
      }
    }
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.kpNext) {
        const nxt = ITEMS.get(b.dataset.kpNext);
        back();
        if (nxt) setTimeout(() => Detail.open({ it: nxt }, 'd'), 60);
      } else if (b.dataset.secNext) {
        Nav.stack.pop();
        startSection(b.dataset.secNext);
      } else if (b.dataset.kpAgain) {
        const curKp = ITEMS.get(b.dataset.kpAgain);
        if (curKp) practiceKp(curKp, { isReview: true, exclude: pr.ids, replace: true });
      } else if (b.hasAttribute('data-kp-finish')) {
        back();
      }
    });
    return el;
  }
  if (pr.kind === 'section') {
    const p = secProg(SECS.get(pr.sid));
    if (pr.step === 'learn') box.innerHTML = `${heroBadge('learn')}<h3>学完了</h3><p>${p.p ? `接下来 ${p.p} 道练习` : '本节还没有练习'}</p><div class="acts">${p.p ? `<button class="btn pri" data-step-go="practice">开始练习</button>` : `<button class="btn pri" data-act="gen-q">${ico('wand')}AI 出练习</button><button class="btn ghost" data-step-go="summary">查看小结</button>`}</div>`;
    else box.innerHTML = `${heroBadge('check')}<h3>练习完成</h3><div class="acts"><button class="btn pri" data-step-go="summary">查看小结</button></div>`;
  } else { const t = todayStats(), doneAll = Feed.queue.length && Feed.posts.size >= Feed.queue.length && [...Feed.posts.values()].every(p => p.g != null) && [...Feed.results.values()].some(r => r.ok); if (doneAll) setTimeout(() => Motion.confetti(), 250); box.innerHTML = `${heroBadge('check')}<h3>${Feed.queue.length ? '完成' : '这里还没有内容'}</h3><p>今天新学 ${t.n} 个，复习 ${t.r} 个</p><div class="acts"><button class="btn pri" data-home>回到今日</button></div>`; }
  return el;
}
function summaryCard(pr) {
  const sec = SECS.get(pr.sid), c = COURSES.get(sec.course), p = secProg(sec), res = [...Feed.results.entries()].map(([id, r]) => ({ it: ITEMS.get(id), ...r })).filter(x => x.it);
  const qs = res.filter(x => x.q), right = qs.filter(x => x.ok).length, wrong = res.filter(x => !x.ok);
  const nxt = (() => { const all = courseSecs(c), i = all.indexOf(sec); return all.slice(i + 1).find(s => ['todo', 'learning', 'empty'].includes(secStatus(s))); })();
  const wrongQ = wrong.filter(x => x.q);
  const weakKps = [...new Map(wrongQ.flatMap(x => questionKps(x.it).all).map(k => [k.id, k])).values()];
  const wrongIds = new Set(wrongQ.map(x => x.it.id));
  const expandIds = [...new Set(weakKps.flatMap(k => kpQuestions(k).all).filter(q => !wrongIds.has(q.id)).map(q => q.id))].slice(0, 10);
  const el = h(`<article class="post"><div class="endc"></div></article>`);
  if (p.kpd === p.kp && p.qd === p.q && [...Feed.results.values()].some(r => r.ok)) setTimeout(() => Motion.confetti(), 350);
  $('.endc', el).innerHTML = `${heroBadge('flag')}<h3>${esc(sec.title)}</h3>
  <div class="kp3"><div><b data-count>${p.kpd}/${p.kp}</b><span>知识点</span></div><div><b>${qs.length ? right + '/' + qs.length : '—'}</b><span>本次答对</span></div><div><b>${wrong.length}</b><span>需加强</span></div></div>
  ${wrong.length ? `<div class="group menu">${wrong.slice(0, 6).map(x => `<button data-only="${x.it.id}"><span class="tico soft" style="--c:${x.q ? 'var(--warn)' : 'var(--accent)'}">${tileIco(x.q ? 'pen' : 'bulb')}</span><span class="grow">${esc(plain(x.it.title || x.it.q).slice(0, 36))}<small>${TYPE_LABEL[x.it.t]} · ${wrongItems().includes(x.it) ? '已加入错题本' : '需加强'}${(() => { const z = lastWrong(x.it.id)?.cause; return z && CAUSE[z] ? ` · ${ico(CAUSE[z].i)}${CAUSE[z].l}` : ''; })()}</small></span></button>`).join('')}</div>${weakKps.length ? `<div class="kptags" style="justify-content:center;margin-top:8px"><span class="small" style="margin:0">${ico('brain')}回想</span>${weakKps.slice(0, 4).map(k => `<button class="kptag" data-sum-kp="${esc(k.id)}">${esc(k.title || '知识点')}</button>`).join('')}</div>` : ''}${expandIds.length || (AI.ok && wrongQ.length) ? `<div class="row" style="gap:8px;justify-content:center;flex-wrap:wrap">${expandIds.length ? `<button class="btn pri sm" data-sum-exp>${ico('play', '', 'fill')}拓展练习 (${expandIds.length})</button>` : ''}${AI.ok && wrongQ.length ? `<button class="btn soft sm" data-var>${ico('repeat')}变式练习</button>` : ''}</div>` : ''}` : ''}
  <button class="btn soft block" data-reflect>${ico('edit')}写笔记</button>
  <div class="acts">${nxt ? `<button class="btn pri" data-next="${nxt.id}">下一节：${esc(nxt.title)}</button>` : ''}<button class="btn" data-home>回到今日</button><button class="btn ghost" data-course-go="${esc(c.id)}">课程目录</button></div>`;
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.next) { Nav.stack.pop(); startSection(b.dataset.next); }
    else if (b.dataset.only) go('session', { kind: 'section', sid: pr.sid, step: 'practice', only: b.dataset.only });
    else if (b.dataset.sumKp) { const kp = ITEMS.get(b.dataset.sumKp); if (kp) kpRecallSheet(kp); }
    else if (b.hasAttribute('data-sum-exp')) go('session', { kind: 'items', ids: expandIds, lab: '拓展：' + sec.title });
    else if (b.hasAttribute('data-var')) variantSheet(wrongQ.map(x => x.it.id).slice(0, 5));
    else if (b.dataset.courseGo != null) { Nav.stack = [{ view: 'library' }, { view: 'course', params: { id: b.dataset.courseGo } }]; Nav.tab = 'library'; render(true); }
    else if (b.hasAttribute('data-home')) go('today', {}, { tab: true });
    else if (b.hasAttribute('data-reflect')) newNote({ course: c.id, sec: sec.id, ai: true });
  });
  return el;
}

/* ---- 学习情况：按章查看知识点掌握度与学习记录 ---- */
function fmtRecTime(ts) {
  if (!ts) return '';
  const k = dayKey(ts), today = dayKey(), d = new Date(ts);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (k === today) return `今天 ${hm}`;
  if (k === addDays(today, -1)) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}
function statusRingColor(pct, covered = pct) {
  if (covered <= 0 && pct <= 0) return 'var(--ink-3)';
  if (pct >= 80) return 'var(--good)';
  if (pct >= 50) return 'var(--accent)';
  return 'var(--warn)';
}
function summarizeKpSheet(kpIt) {
  const prog = kpProgress(kpIt);
  const rec = kpRecords(kpIt), sec = SECS.get(kpIt.sec), c = COURSES.get(kpIt.course);
  const title = kpIt.title || plain(kpIt.q).slice(0, 30) || '知识点';
  const prof = kpReviewProfile(kpIt);
  const meta = rec.meta;
  const stateTone = !prog.assessed ? 'zero'
    : prog.tone === 'zero' || prof.level === 'urgent' ? 'low' : prog.tone;
  const stateLabel = { zero: '掌握度', low: '薄弱', mid: '基本掌握', high: '熟练' }[stateTone];

  const kickerParts = [];
  if (c?.title) kickerParts.push(c.title);
  if (sec?.title) kickerParts.push(sec.title);
  const kicker = kickerParts.join(' · ');
  const noteText = meta?.note || '';

  const events = rec.events.map(ev => {
    const causeTxt = ev.kind !== 'ask' && ev.kind !== 'meta' && !ev.ok && ev.cause && CAUSE[ev.cause] ? ` · ${CAUSE[ev.cause].l}` : '';
    let resText = '', tone = 'done';
    if (ev.kind === 'meta') {
      resText = ev.resLabel || '已评估';
      tone = ev.level === 'zero' || ev.level === 'low' || ev.ok === false ? 'no' : ev.level === 'high' ? 'ok' : ev.srcKind === 'ai' ? 'ask' : 'mid';
    } else if (ev.kind === 'ask') {
      resText = ev.askKind || '提问';
      tone = 'ask';
    } else if (ev.kind === 'kp') {
      resText = ev.g === 1 ? '需巩固' : '已学习';
      tone = ev.g === 1 ? 'no' : 'done';
    } else {
      resText = (ev.ok ? '答对' : '答错') + causeTxt;
      tone = ev.ok ? 'ok' : 'no';
    }
    return { ...ev, resText, tone };
  });

  return {
    title, kicker, pct: prog.pct, assessed: prog.assessed,
    stateLabel, stateTone,
    noteText,
    events,
  };
}
function kpRecordSheet(kpIt) {
  if (!kpIt) return;
  const renderEv = ev => `<div class="kpr-ev">
    <span class="kpr-ev-dot ${ev.tone}" aria-hidden="true"></span>
    <div class="grow">
      <div class="kpr-ev-t"><b>${esc(ev.label)}</b><span class="kpr-ev-res ${ev.tone}">${esc(ev.resText)}</span></div>
      ${ev.title ? `<div class="kpr-ev-q">${esc(ev.title)}</div>` : ''}
    </div>
    <span class="kpr-ev-time num">${esc(fmtRecTime(ev.t))}</span>
  </div>`;

  const sum = summarizeKpSheet(kpIt);
  const initEvs = sum.events.slice(0, 8), extraEvs = sum.events.slice(8, 24);
  const eventsBlock = `<div class="gh kpr-gh"><b>采集记录</b>${sum.events.length ? `<span class="num">${sum.events.length}</span>` : ''}</div>
    ${sum.events.length
      ? `<div class="kpr-list">${initEvs.map(renderEv).join('')}${extraEvs.length ? `<div class="kpr-ev-extra" hidden>${extraEvs.map(renderEv).join('')}</div><button type="button" class="kpr-more" data-kpr-more>展开其余 <span class="num">${extraEvs.length}</span> 条记录</button>` : ''}</div>`
      : `<div class="card empty-s kpr-empty">暂无采集记录</div>`}`;

  const html = `<div class="card kpr-card">
    ${sum.kicker ? `<div class="kpr-sec">${esc(sum.kicker)}</div>` : ''}
    <div class="kpr-status-row">
      <span class="kpr-state t-${sum.stateTone}">${esc(sum.stateLabel)}</span>
      ${sum.assessed ? `<b class="kpr-pct num t-${sum.stateTone}">${sum.pct}%</b>` : '<span class="kpr-state t-zero">未评估</span>'}
    </div>
    ${sum.assessed ? `<div class="pbar kpr-pbar t-${sum.stateTone}" role="progressbar" aria-valuenow="${sum.pct}" aria-label="掌握度"><i style="width:${sum.pct}%"></i></div>` : ''}
    ${sum.noteText ? `<div class="kpr-desc">${esc(sum.noteText)}</div>` : ''}
  </div>
  ${eventsBlock}`;

  const s = sheet(sum.title, `<div class="kpr-wrap" data-cid="${esc(kpIt.course)}">${html}</div>`);
  const wrap = $('.kpr-wrap', s.body);
  if (Motion.ok() && sum.events.length && wrap) {
    Motion.rise($$('.kpr-ev', wrap).slice(0, 5), { y: 4, d: 170, delay: 30, step: 16, max: 90 });
  }

  s.body.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-kpr-more')) {
      const box = $('.kpr-ev-extra', wrap);
      if (box) box.hidden = false;
      b.remove();
    }
  };
  return s;
}
function kpDirectoryRow(x) {
  const title = x.it.title || plain(x.it.q).slice(0, 28) || '知识点';
  const label = kpProgressLabel(x);
  return `<button type="button" class="mtile" data-kp-tile="${esc(x.it.id)}" aria-label="${esc(title)}，${label}，查看采集记录">
    <span class="mt-ring${x.assessed ? ' scored' : ''}" aria-hidden="true"${x.assessed ? ` style="--p:${x.pct}%"` : ''}></span>
    <span class="mt-t">${esc(title)}</span>
    ${x.assessed ? `<b class="mt-pct num">${x.pct}%</b>` : ''}
  </button>`;
}
function statusDirectoryHTML(covList, cur) {
  const c = cur.c, tot = cur.total;
  const assessed = cur.kps.filter(x => x.assessed).length;
  const courseTabs = covList.length > 1
    ? `<div class="chips" role="group" aria-label="切换课程">${covList.map(x => { const xc = x.c || x; return `<button class="chip" aria-pressed="${xc.id === c.id}" data-sc="${esc(xc.id)}"><i class="cdot" style="--c:${safeColor(xc.color)}"></i>${esc(xc.title)}</button>`; }).join('')}</div>`
    : '';
  const chaptersHTML = tot === 0
    ? studyEmpty('bulb', '当前范围内没有知识点', '仅统计未跳过小节中的可见知识点')
    : cur.chapters.map(ch => {
        const kps = ch.secs.flatMap(s => s.kps);
        if (!kps.length) return '';
        const score = kps.some(x => x.assessed) ? `${ch.pct}%` : '未评估';
        return `<section class="cov-chapter">
          <h2><span>${esc(ch.ch.title)}</span><span class="num">${score}</span></h2>
          <div class="mt-list">${kps.map(kpDirectoryRow).join('')}</div>
        </section>`;
      }).join('');
  return `${courseTabs}
  <div class="cov-hero">
    <div class="cov-hero-top">
      <div class="cov-cname">${esc(c.title)}</div>
      ${tot ? `<span class="cov-sub num">已评估 ${assessed} / ${tot} 个知识点</span>` : ''}
    </div>
    ${tot ? `<div class="cov-score-row">
      <span>全课掌握度</span>
      ${assessed ? `<b class="cov-pct num">${cur.pct}%</b>` : ''}
      ${assessed < tot ? '<span class="cov-key"><span class="mt-ring" aria-hidden="true"></span>未评估</span>' : ''}
    </div>
    ${assessed ? `<div class="pbar cov-pbar" role="progressbar" aria-valuenow="${cur.pct}" aria-label="全课掌握度"><i style="width:${cur.pct}%"></i></div>` : ''}
    <details class="cov-sub cov-rule"><summary>如何计算？</summary>全课和章节取各知识点掌握度的平均值，未评估按 0 计。已隐藏的知识点和跳过的小节不计入。</details>` : ''}
  </div>
  ${chaptersHTML}`;
}
function recordsHTML() {
  const today = dayKey();
  let recorded = 0, mastered = 0;
  for (const it of ITEMS.values()) {
    if (!visible(it) || S().hiddenCourses[it.course]) continue;
    if (it.t === 'kp') {
      const p = kpProgress(it);
      if (p.pct > 0) {
        recorded++;
        if (p.pct >= 80) mastered++;
      }
    } else {
      const s = getSt(it);
      if (!s) continue;
      recorded++;
      if (questionStats(it).done && questionStats(it).acc >= 80) mastered++;
    }
  }
  const days0 = Object.values(S().stats).filter(x => x && x.n + x.r > 0).length;
  const days = []; for (let i = 29; i >= 0; i--) { const k = addDays(today, -i), s = S().stats[k]; days.push({ k, n: s?.n || 0, r: s?.r || 0, sec: s?.sec || 0 }); }
  const mx = Math.max(1, ...days.map(d => d.n + d.r)), tot = days.reduce((a, d) => a + d.n + d.r, 0), act = days.filter(d => d.n + d.r).length, mins = Math.round(days.reduce((a, d) => a + d.sec, 0) / 60);
  return `<div class="rstats"><div><b class="num" data-count>${recorded}</b><span>已记录</span></div><div><b class="num" data-count>${mastered}</b><span>熟练</span></div><div><b class="num" data-count>${days0}</b><span>活跃天数</span></div></div>
  ${historyGroup()}
  <div class="gh trend-summary"><b>近 30 天</b><span>${act ? `${act} 天 · 学练 ${tot}${mins ? ` · ${mins} 分钟` : ''}` : '暂无记录'}</span></div>
  ${act >= 2 ? `<div class="trend${act < 4 ? ' sparse' : ''}">${days.map(d => `<div class="c ${d.n + d.r ? '' : 'z'}" title="${d.k}：新学 ${d.n}，复习 ${d.r}"><i class="n" style="height:${d.n / mx * 100}%"></i><i class="r" style="height:${d.r / mx * 100}%"></i></div>`).join('')}</div>` : ''}
  <div class="gh"><b>学习日历</b><span>点选日期可复习当天内容 · 打卡 ${Object.keys(S().checkins).length} 天</span></div>
  <div class="card card-in cal" id="cal">${monthCal(calYM)}</div>`;
}
/** @param {{ tab?: string, course?: string }} [o] */
function viewReview({ tab = 'status', course } = {}) {
  const v = $('#view'), top = Nav.stack[Nav.stack.length - 1];
  if (tab !== 'status' && tab !== 'records') tab = 'status';
  const courses = shownCourses();
  const covList = courses.map(courseKpCoverage);
  const cur = covList.find(x => x.c.id === course) || covList[0] || null;
  if (top) top.params = cur ? { tab, course: cur.c.id } : { tab };
  const body = tab === 'records'
    ? recordsHTML()
    : !cur
      ? `<div class="empty">${tileIco('insight')}<b>还没有课程</b><button class="btn pri" data-go-lib style="margin-top:8px">去课程书架</button></div>`
      : statusDirectoryHTML(covList, cur);
  const headAct = tab === 'status' && cur
    ? `<button class="link cov-ins-link" data-go-insight="${esc(cur.c.id)}">学情分析${ico('chev', 'chev')}</button>`
    : '';
  v.innerHTML = `<div class="wrap wide"><header class="lt"><div class="t"><h1>学习情况</h1></div>${headAct}</header><div class="stack">
  <div class="seg" id="rv-seg"><button data-rt="status" aria-pressed="${tab === 'status'}">掌握概览</button><button data-rt="records" aria-pressed="${tab === 'records'}">学习记录</button></div>
  ${body}
  </div></div>`;
  const set = (o, anim) => {
    const next = { tab, course: cur?.c.id, ...o };
    if (!next.course) delete next.course;
    if (top) top.params = next;
    Nav.fx = null;
    refresh();
    anim?.();
  };
  $$('#rv-seg button', v).forEach(b => b.onclick = () => {
    const nextTab = b.dataset.rt;
    if (nextTab === tab) return;
    Motion.haptic();
    const dir = nextTab === 'records' ? 1 : -1;
    set({ tab: nextTab }, () => {
      const nv = $('#view'), seg = $('#rv-seg', nv);
      Motion.count?.(nv);
      if (seg && Motion.ok()) {
        const els = [];
        for (let n = seg.nextElementSibling; n; n = n.nextElementSibling) els.push(n);
        Motion.swap(els, dir);
      }
    });
  });
  if (tab === 'status') {
    if (Motion.ok()) {
      Motion.rise($$('.cov-hero, .cov-chapter', v).slice(0, 6), { y: 6, scale: .98, d: 190, step: 14, max: 120 });
    }
    $$('[data-sc]', v).forEach(b => b.onclick = () => {
      if (b.dataset.sc !== cur?.c.id) {
        Motion.haptic();
        set({ course: b.dataset.sc }, () => {
          const nv = $('#view');
          Motion.count?.(nv);
        });
      }
    });
    $$('[data-kp-tile]', v).forEach(b => b.onclick = () => {
      const it = ITEMS.get(b.dataset.kpTile);
      if (it) kpRecordSheet(it);
    });
    $('[data-go-insight]', v)?.addEventListener('click', e => {
      const cid = e.currentTarget.dataset.goInsight;
      if (cid) go('insight', { course: cid });
    });
    $('[data-go-lib]', v)?.addEventListener('click', () => go('library', {}, { tab: true }));
  } else {
    if (Motion.ok()) Motion.rise($$('.stack > .rstats, .stack > .card, .stack > .group', v), { y: 6, d: 190, step: 22, max: 110 });
    bindCal($('#cal'));
    $('#hist-more')?.addEventListener('click', e => { const g = e.currentTarget.parentElement; g.classList.add('all'); e.currentTarget.remove(); Motion.rise($$('.rowi', g).slice(5), { y: 6, d: 210, step: 18, max: 130 }); });
  }
}

/* ---- 资料 ---- */
const MAT_COLOR = { pdf: '#c43d3d', images: '#1f8a4c', text: '#1d5bd6' };
const matBadge = (m, lg) => docBadge(m.kind === 'pdf' ? 'PDF' : m.kind === 'images' ? 'IMG' : (m.ext || 'TXT').toUpperCase().slice(0, 4), MAT_COLOR[m.kind] || '#6e7582', lg);
function jobCard(j) {
  const p = jobProg(j), running = Runner.job?.id === j.id, c = COURSES.get(j.course), cur = j.steps.find(x => x.st === 'run');
  const drafts = j.steps.filter(x => x.st === 'draft').length, error = j.steps.find(x => x.st === 'err');
  const status = running && cur ? `正在整理 ${SECS.get(cur.sec)?.title || ''}${cur.total ? ' · 已生成 ' + (cur.parts?.length || 0) + '/' + cur.total + ' 批' : ''}`
    : j.status === 'done' ? '已完成' : j.status === 'review' ? '待核对' : '已暂停';
  return `<div class="rowi" style="flex-wrap:wrap;align-items:center"><span style="position:relative;width:40px;height:40px;flex:none">${ring(p.t ? p.d / p.t : 0, 40, 4, running ? 'var(--accent)' : j.status === 'done' ? 'var(--good)' : 'var(--warn)')}</span><span class="grow" style="min-width:120px;overflow-wrap:anywhere"><div class="t">${esc(j.title)}</div><div class="m">${esc(status)} · 已入库 ${p.d}/${p.t} 节 · ${p.items} 个内容${p.err ? ` · ${p.err} 节失败` : ''}</div>
  ${error ? `<div class="m" style="color:var(--bad)">${esc(SECS.get(error.sec)?.title || '')} · ${esc(error.msg)}</div>` : ''}</span>
  ${!running && drafts ? `<button class="btn sm soft" data-jpreview="${j.id}">核对 ${drafts} 节</button>` : ''}
  ${running ? `<button class="btn sm" data-jpause>暂停</button>` : j.status === 'review' ? '' : j.status !== 'done' ? `<button class="btn sm soft" data-jrun="${j.id}">${p.d || p.err || drafts ? '继续' : '开始'}</button>` : c ? `<button class="btn sm soft" data-jcourse="${esc(c.id)}">查看</button>` : ''}
  ${!running ? `<button class="ibtn" data-jdel="${j.id}" aria-label="删除任务" style="color:var(--ink-3)">${ico('trash')}</button>` : ''}</div>`;
}
/* ---- 课程资料：只列出与这门课关联的资料（整理进这门课的资料及其整理任务） ---- */
function viewCourseMats({ id }) {
  const c = COURSES.get(id), v = $('#view'); if (!c) return back();
  const js = jobs().filter(j => j.course === id), linked = new Set(js.map(j => j.mat));
  const list = [...MATS.values()].filter(m => m.course === id || linked.has(m.id)).sort((a, b) => b.createdAt - a.createdAt);
  const loose = [...MATS.values()].filter(m => !m.course || !COURSES.has(m.course));
  v.innerHTML = appbar('', (loose.length ? `<button class="ibtn" id="cm-add" aria-label="从未归类资料添加">${ico('plus')}</button>` : '')) + `<div class="wrap wide"><div class="stack">
  <header style="padding:4px 4px 0"><div class="eyebrow" style="color:${c.color}">${esc(c.title)}</div><h1 class="phead">资料</h1></header>
  ${importBox(id)}
  ${js.length ? `<div class="gh"><b>整理任务</b></div><div class="group">${js.map(jobCard).join('')}</div>` : ''}
  ${list.length ? `<div class="gh"><b>本课程资料</b><span>${list.length}</span></div><div class="group" style="--sepl:64px">${list.map(matRow).join('')}</div>`
    : `<div class="empty">${tileIco('folder')}<b>还没有资料</b></div>`}
  </div></div>`;
  $('[data-back]', v).onclick = back;
  bindImportBox(v, id);
  $$('[data-mat]', v).forEach(b => b.onclick = () => go('material', { id: b.dataset.mat }));
  bindJobButtons(v);
  $('#cm-add')?.addEventListener('click', () => menuSheet('从未归类资料添加', loose.map(m => ({ icon: matIcon(m), label: m.name, sub: matMeta(m), run: () => { m.course = id; saveMat(m); refresh(); toast('已归到「' + c.title + '」'); } }))));
}
/* 资料的导入入口（文件、拍照、粘贴），course 为空时导入后再选课程 */
function importBox(course) {
  return `<div class="dropzone" data-drop><div class="imp3"><button data-imp="file"><span class="ib" style="--c:var(--accent)">${tileIco('folder')}</span>文件</button><button data-imp="cam"><span class="ib" style="--c:var(--good)">${tileIco('camera')}</span>拍照</button><button data-imp="paste"><span class="ib" style="--c:var(--warn)">${tileIco('list')}</span>粘贴</button></div>
    <input type="file" hidden multiple data-f accept=".zip,.renew,.pdf,.docx,.txt,.md,.json,.csv,.tsv,image/*"><input type="file" hidden data-c accept="image/*" capture="environment" multiple></div>`;
}
function bindImportBox(v, course) {
  const dz = $('[data-drop]', v); if (!dz) return;
  const fi = $('[data-f]', dz), cam = $('[data-c]', dz), opt = course ? { course } : {};
  $('[data-imp="file"]', dz).onclick = () => fi.click(); $('[data-imp="cam"]', dz).onclick = () => cam.click(); $('[data-imp="paste"]', dz).onclick = () => pasteSheet(course);
  fi.onchange = () => { importFiles([...fi.files], opt); fi.value = ''; }; cam.onchange = () => { importFiles([...cam.files], opt); cam.value = ''; };
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); }; dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); importFiles([...e.dataTransfer.files], opt); };
}
const matRow = m => `<button class="rowi" data-mat="${m.id}">${matBadge(m)}<span class="grow"><div class="t">${esc(m.name)}</div><div class="m">${esc(matMeta(m))}</div></span>${m.scanned ? '<span class="pill warn">扫描版</span>' : ''}${ico('chev', 'chev')}</button>`;
/* 全部资料：按课程分组，未归类的放最后 */
function viewMaterials() {
  const v = $('#view'), list = [...MATS.values()].sort((a, b) => b.createdAt - a.createdAt), js = jobs();
  const by = new Map(); for (const m of list) { const k = m.course && COURSES.has(m.course) ? m.course : ''; (by.get(k) || by.set(k, []).get(k)).push(m); }
  const groups = [...shownCourses().filter(c => by.has(c.id)).map(c => [c, by.get(c.id)]), ...(by.has('') ? [[null, by.get('')]] : [])];
  v.innerHTML = appbar('全部资料') + `<div class="wrap wide"><div class="stack">
  ${importBox('')}
  ${js.length ? `<div class="gh"><b>整理任务</b></div><div class="group">${js.map(jobCard).join('')}</div>` : ''}
  ${groups.length ? groups.map(([c, ms]) => `<div class="gh">${c ? `<b>${esc(c.title)}</b><button class="link" data-cm="${esc(c.id)}">课程资料</button>` : `<b>未归类</b><span>导入后选择所属课程</span>`}</div><div class="group" style="--sepl:64px">${ms.map(matRow).join('')}</div>`).join('')
    : `<div class="empty">${tileIco('folder')}<b>还没有资料</b></div>`}
  </div></div>`;
  $('[data-back]', v).onclick = back;
  bindImportBox(v, '');
  $$('[data-mat]', v).forEach(b => b.onclick = () => go('material', { id: b.dataset.mat }));
  $$('[data-cm]', v).forEach(b => b.onclick = () => go('cmats', { id: b.dataset.cm }));
  bindJobButtons(v);
}
function viewMaterial({ id }) {
  const m = MATS.get(id), v = $('#view'); if (!m) return back();
  const js = jobs().filter(j => j.mat === id), c = m.course && COURSES.get(m.course);
  v.innerHTML = appbar('', `<button class="ibtn" id="mm-more" aria-label="更多">${ico('more')}</button>`) + `<div class="wrap"><div class="stack">
  <div class="chead" style="align-items:center">${matBadge(m, true)}<div class="grow"><h1 style="font-size:22px">${esc(m.name)}</h1><div class="m">${esc(matMeta(m))}</div></div></div>
  ${m.scanned ? `<div class="gf" style="margin:0 4px;color:var(--warn)">扫描版：建议先识别文字</div>` : ''}
  ${c ? `<button class="btn pri block" id="mm-in">${ico('wand')}AI 整理进「${esc(c.title)}」</button>` : `<div class="card card-in" style="display:flex;gap:12px;align-items:center"><span class="grow small" style="color:var(--ink);display:flex;align-items:center;gap:6px">${ico('folder')}未归类</span><button class="btn sm soft" id="mm-set">选择课程</button></div><button class="btn pri block" id="mm-org">${ico('wand')}AI 整理成新课程</button>`}
  <div class="qa4"><button id="mm-fill"><span class="ib">${tileIco('plus')}</span>补充到课程</button>${m.kind !== 'text' ? `<button id="mm-ocr"><span class="ib">${tileIco('spark')}</span>识别文字</button>` : ''}${m.file || m.imgs ? `<button id="mm-open"><span class="ib">${tileIco('file')}</span>原文件</button>` : ''}<button id="mm-exp"><span class="ib">${tileIco('download')}</span>导出文字</button></div>
  ${c ? `<div class="group icons"><button class="rowi" data-jcourse="${esc(c.id)}">${courseMark(c)}<span class="grow"><div class="t">${esc(c.title)}</div><div class="m">所属课程 · ${courseStats(c).items} 个内容</div></span>${ico('chev', 'chev')}</button></div>` : ''}
  ${js.length ? `<div class="gh"><b>整理任务</b></div><div class="group">${js.map(jobCard).join('')}</div>` : ''}
  <div class="gh"><b>内容</b><span>${m.pages} ${m.kind === 'text' ? '段' : '页'}</span></div>
  <div class="group" id="mm-pages" style="--sepl:58px"><div class="empty"><span class="spin"></span></div></div>
  </div></div>`;
  $('[data-back]', v).onclick = back;
  const setCourse = () => menuSheet('所属课程', shownCourses().map(x => ({ icon: x.id === m.course ? 'check' : 'book', label: x.title, sub: x.cat, run: () => { m.course = x.id; saveMat(m); refresh(); toast('已归到「' + x.title + '」'); } })));
  $('#mm-org')?.addEventListener('click', () => organizeSheet(m));
  $('#mm-in')?.addEventListener('click', () => organizeSheet(m, { course: c.id }));
  $('#mm-set')?.addEventListener('click', setCourse);
  $('#mm-fill').onclick = () => organizeSheet(m, { course: m.course || shownCourses()[0]?.id });
  $('#mm-ocr')?.addEventListener('click', () => ocrSheet(m));
  $('#mm-open')?.addEventListener('click', () => openOriginal(m));
  $('#mm-exp').onclick = async () => Files.save(m.name + '.md', (await matPages(m)).map((t, i) => `<!-- 第 ${i + 1} 页 -->\n${t}`).join('\n\n'), 'text/markdown');
  bindJobButtons(v);
  $('#mm-more').onclick = () => menuSheet(m.name, [
    { icon: 'book', label: '更改所属课程', run: setCourse },
    c && { icon: 'wand', label: 'AI 整理成新课程', run: () => organizeSheet(m) },
    { icon: 'edit', label: '重命名', run: () => { const s = sheet('重命名', `<input class="inp" id="rn" value="${esc(m.name)}"><button class="btn pri" id="rn-ok">保存</button>`); $('#rn-ok', s.body).onclick = () => { m.name = $('#rn', s.body).value.trim() || m.name; saveMat(m); s.close(); refresh(); }; } },
    m.kind === 'pdf' && { icon: 'upload', label: '重新选择原文件', run: () => { const i = h('<input type="file" accept="application/pdf" hidden>'); document.body.append(i); i.onchange = async () => { const f = i.files[0]; i.remove(); if (!f) return; await ensurePdfJs(); matPdf.set(m.id, await pdfDoc(await f.arrayBuffer())); m.file = await Files.put(f, 'application/pdf'); saveMat(m); toast('已重新关联原文件'); refresh(); }; i.click(); } },
    { icon: 'trash', label: '删除资料', cls: 'danger', run: async () => { if (!await confirmBox('删除资料', `删除「${m.name}」及其文件？`, '删除', true)) return; for (const r of [m.file, m.text, ...(m.imgs || [])]) if (r) Files.del(r); Store.drop('mat/' + m.id); MATS.delete(m.id); back(); } }
  ]);
  matPageFrom = 0; drawPages(m);
}
async function drawPages(m) {
  const box = $('#mm-pages'); if (!box) return;
  let pages; try { pages = await matPages(m); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const to = Math.min(pages.length, matPageFrom + 30);
  box.innerHTML = pages.slice(0, to).map((t, i) => `<button class="rowi" data-pg="${i}"><span class="pgno">${i + 1}</span><span class="grow"><div class="kprev" style="-webkit-line-clamp:2;color:var(--ink)">${t.trim() ? esc(t.slice(0, 160)) : '<span class="muted">没有文字</span>'}</div></span>${ico('chev', 'chev')}</button>`).join('') + (to < pages.length ? `<button class="rowi" id="mm-more-p" style="justify-content:center;color:var(--accent)">再显示 30 ${m.kind === 'text' ? '段' : '页'}</button>` : '');
  $('#mm-more-p', box)?.addEventListener('click', () => { matPageFrom = to; drawPages(m); });
  $$('[data-pg]', box).forEach(b => b.onclick = () => pageSheet(m, +b.dataset.pg));
}

/* ---- AI ---- */

/* ---- 设置 ---- */
function viewSettings() {
  const v = $('#view'), p = P(), hiddenN = Object.keys(S().hidden).length, hc = Object.keys(S().hiddenCourses);
  const segRow = (id, label, opts, cur) => `<div class="rowi" style="flex-direction:column;align-items:stretch;gap:8px"><div class="m" style="margin:0">${label}</div><div class="seg" id="${id}">${opts.map(([k, l]) => `<button data-v="${k}" aria-pressed="${cur == k}">${l}</button>`).join('')}</div></div>`;
  v.innerHTML = appbar('设置') + `<div class="wrap"><div class="stack">
  ${Platform.aiConfigurable ? aiSettingsGroup() : ''}${Platform.notify ? reminderGroup() : ''}
  <div class="gh"><b>外观</b></div>
  <div class="group">${segRow('s-theme', '主题', [['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色'], ['eye', '护眼']], p.theme)}<button class="rowi" id="s-typo"><span class="grow"><div class="t">阅读排版</div></span><span class="r">${esc(typoSummary())}</span>${ico('chev', 'chev')}</button>${segRow('s-feed', '学习时的滚动', [['flow', '连续滚动'], ['snap', '一屏一张']], p.feed === 'snap' ? 'snap' : 'flow')}<div class="rowi"><span class="grow"><div class="t">评分后翻到下一张</div></span><button class="toggle" role="switch" id="s-auto" aria-checked="${p.autoNext !== false}" aria-label="评分后翻到下一张"></button></div><button class="rowi" id="s-ins"><span class="grow"><div class="t">学情分析</div></span>${ico('chev', 'chev')}</button><div class="rowi"><span class="grow"><div class="t">界面动效</div></span><button class="toggle" role="switch" id="s-motion" aria-checked="${p.motion !== false}" aria-label="界面动效"></button></div><div class="rowi"><span class="grow"><div class="t">触感反馈</div></span><button class="toggle" role="switch" id="s-hap" aria-checked="${p.haptic !== false}" aria-label="触感反馈"></button></div></div>
  <div class="group icons"><button class="rowi" id="s-plan"><span class="tico">${tileIco('target')}</span><span class="grow"><div class="t">学习计划</div><div class="m">每天学多少、学哪几章、首页推什么</div></span>${ico('chev', 'chev')}</button></div>
  <div class="gh"><b>复习</b></div>
  <div class="group"><div class="rowi"><span class="grow"><div class="t">主动回忆</div><div class="m">复习知识点时先遮住要点，想一想再看</div></span><button class="toggle" role="switch" id="s-recall" aria-checked="${p.recall === true}" aria-label="主动回忆"></button></div></div>
  <div class="gh"><b>数据</b></div>
  <div class="group icons">
    <div class="rowi"><span class="tico" style="--c:${Store.mode === 'cloud' ? 'var(--good)' : 'var(--warn)'}">${tileIco(Store.mode === 'cloud' ? 'sync' : 'alert')}</span><span class="grow"><div class="t">${Store.mode === 'cloud' ? Platform.cloudLabel : '只保存在这台设备'}</div><div class="m">${Store.mode === 'cloud' ? Platform.cloudSub : '建议定期导出备份'}</div></span></div>
    <button class="rowi" id="s-export"><span class="tico">${tileIco('download')}</span><span class="grow"><div class="t">导出完整备份</div></span>${ico('chev', 'chev')}</button>
    <button class="rowi" id="s-import"><span class="tico">${tileIco('upload')}</span><span class="grow"><div class="t">导入备份</div></span>${ico('chev', 'chev')}</button>
    ${hiddenN ? `<button class="rowi" id="s-unhide"><span class="tico" style="--c:#6e7582">${tileIco('eyeoff')}</span><span class="grow"><div class="t">恢复 ${hiddenN} 张隐藏的卡片</div></span></button>` : ''}
    ${hc.length ? `<button class="rowi" id="s-unhidec"><span class="tico" style="--c:#6e7582">${tileIco('book')}</span><span class="grow"><div class="t">恢复隐藏的课程</div></span></button>` : ''}
    <button class="rowi" id="s-reset"><span class="tico" style="--c:var(--bad)">${tileIco('trash')}</span><span class="grow"><div class="t" style="color:var(--bad)">清空学习记录</div></span></button>
  </div>
  <div class="gh"><b>关于</b></div>
  <div class="group"><button class="rowi" data-legal="terms"><span class="grow"><div class="t">用户协议</div></span>${ico('chev', 'chev')}</button><button class="rowi" data-legal="privacy"><span class="grow"><div class="t">隐私政策</div></span>${ico('chev', 'chev')}</button></div>
  <div class="gf">温新 ${APP_VERSION} · 开源软件（MIT）· github.com/NIKOPACK/Renew</div>
  </div></div>`;
  $('[data-back]', v).onclick = back; $('#s-plan', v).onclick = planSheet;
  $('#s-typo', v).onclick = () => { const s = typoSheet(true), prev = s.onclose; s.onclose = () => { prev?.(); const r = $('#s-typo .r', v); if (r) r.textContent = typoSummary(); }; };
  if (Platform.aiConfigurable) bindAiSettingsGroup(v);
  if (Platform.notify) bindReminderGroup(v);
  const setSeg = (id, cur) => $$('#' + id + ' button', v).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v == cur)));
  $$('#s-theme button', v).forEach(b => b.onclick = () => { if (p.theme === b.dataset.v) return; p.theme = b.dataset.v; applyPrefs(); savePrefs(); setSeg('s-theme', p.theme); });
  $$('#s-feed button', v).forEach(b => b.onclick = () => { if (p.feed === b.dataset.v) return; p.feed = b.dataset.v; applyPrefs(); savePrefs(); setSeg('s-feed', p.feed); });
  $('#s-auto', v).onclick = e => { p.autoNext = p.autoNext === false; savePrefs(); e.currentTarget.setAttribute('aria-checked', String(p.autoNext !== false)); };
  $('#s-recall', v).onclick = e => { p.recall = p.recall !== true; savePrefs(); e.currentTarget.setAttribute('aria-checked', String(p.recall === true)); };
  $('#s-ins', v).onclick = insightSettingsSheet;
  $('#s-motion', v).onclick = e => { p.motion = p.motion === false; savePrefs(); applyPrefs(); e.currentTarget.setAttribute('aria-checked', String(p.motion !== false)); };
  $('#s-hap', v).onclick = e => { p.haptic = p.haptic === false; savePrefs(); e.currentTarget.setAttribute('aria-checked', String(p.haptic !== false)); Motion.haptic('ok'); };
  $('#s-export').onclick = exportData; $('#s-import').onclick = () => importData();
  $('#s-unhide')?.addEventListener('click', () => { S().hidden = {}; saveState(); refresh(); toast('已恢复'); });
  $('#s-unhidec')?.addEventListener('click', () => { S().hiddenCourses = {}; saveState(); refresh(); toast('已恢复'); });
  $('#s-reset').onclick = async () => {
    if (!await confirmBox('清空学习记录', '会删除所有复习记录、作答和提问记录、小节状态、打卡和统计。建议先导出备份。', '清空', true)) return;
    clearLearningRecords(); logEvent('清空学习记录'); saveState(); toast('已清空'); refresh();
  };
}
