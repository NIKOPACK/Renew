/* ============ 错题本页 ============ */
/* 待巩固：答错过且还没攻克；已攻克：原题和变式题在不同的两天答对（没有变式题时原题在两天答对），或手动移出 */
function conqueredItems() {
  const out = [];
  for (const it of ITEMS.values()) { if (!isQ(it) || !visible(it) || S().hiddenCourses[it.course]) continue; const s = getSt(it); if (s && s.lapses && s.cl && s.won) out.push(it); } // 手动移出的不算攻克
  return out.sort((a, b) => (getSt(b).won || getSt(b).last) - (getSt(a).won || getSt(a).last));
}
const variantsOf = id => [...ITEMS.values()].filter(x => x.of === id && visible(x));
/* 答对后检查是否攻克：只看最近一次答错之后的作答 */
function checkConquer(it) {
  const st = getSt(it); if (!st?.lapses || st.cl) return false;
  const orig = attOf(it.id), lw = lastFail(it.id); if (!lw) return false; // 最近一次答错，或答对了却选了「忘了」
  const oDays = new Set(orig.filter(r => r.t > lw.t && r.ok).map(r => dayKey(r.t)));
  const vDays = new Set(variantsOf(it.id).flatMap(v => attOf(v.id).filter(r => r.ok && r.t > lw.t)).map(r => dayKey(r.t)));
  const ok = vDays.size ? oDays.size >= 1 && new Set([...oDays, ...vDays]).size >= 2 : oDays.size >= 2;
  if (ok) { st.cl = 1; st.won = Date.now(); saveSrs(it.course); }
  return ok;
}
function viewWrongbook({ course = '', cause = '', tab = 'todo' } = {}) {
  if (tab === 'ask') return viewAsked({ course });
  const v = $('#view'), top = Nav.stack[Nav.stack.length - 1], all = tab === 'won' ? conqueredItems() : wrongItems();
  const courses = [...new Set([...wrongItems(), ...conqueredItems()].map(it => it.course))].map(id => COURSES.get(id)).filter(Boolean);
  const causeOf = it => lastWrong(it.id)?.cause || '';
  const list = all.filter(it => (!course || it.course === course) && (!cause || (cause === 'none' ? !causeOf(it) : causeOf(it) === cause)));
  const byCause = k => all.filter(it => (!course || it.course === course) && (k === 'none' ? !causeOf(it) : causeOf(it) === k)).length;
  const shown = list.slice(0, top.more ? 400 : 60);
  v.innerHTML = appbar('', `<button class="ibtn" id="wb-cap" aria-label="录题">${ico('scan')}</button><button class="ibtn" id="wb-more2" aria-label="更多">${ico('more')}</button>`) + `<div class="wrap wide"><div class="stack">
  <header style="padding:4px 4px 0"><h1 class="phead">错题本</h1></header>
  ${wbTabs(tab)}
  ${(() => { const cc = courses.length > 1 ? [['', '全部'], ...courses.map(c => [c.id, c.title])].map(([id, t]) => `<button class="chip" data-wc="${id}" aria-pressed="${course === id}">${id ? `<i class="cdot" style="--c:${COURSES.get(id).color}"></i>` : ''}${esc(t)}</button>`) : [];
    const zz = tab !== 'won' ? [...CAUSES, ['none', '未标', 'alert']].map(([k, l, i]) => { const n = byCause(k); return n || cause === k ? `<button class="chip" data-wz="${k}" aria-pressed="${cause === k}">${ico(i)}${l}<span class="n">${n}</span></button>` : ''; }).filter(Boolean) : [];
    return cc.length + zz.length > 1 ? `<div class="chips">${cc.join('')}${cc.length && zz.length ? '<i class="chip-sep"></i>' : ''}${zz.join('')}</div>` : ''; })()}
  ${tab !== 'won' && list.length ? `<button class="btn pri block" id="wb-go">${ico('play', '', 'fill')}练习 <span class="num">${list.length}</span> 道</button>` : ''}
  ${list.length ? `<div class="group" style="--sepl:52px">${shown.map(it => { const s = getSt(it), lw = lastWrong(it.id), z = lw?.cause && CAUSE[lw.cause], vs = variantsOf(it.id).length, k1 = kpsOf(it).map(kid => ITEMS.get(kid)?.title).find(Boolean);
    return `<div class="rowi aqr wbr"><span class="tico soft" style="--c:${z ? (lw.by === 'rule' ? 'var(--ink-3)' : 'var(--warn)') : 'var(--bad)'}">${tileIco(z ? z.i : tab === 'won' ? 'trophy' : 'alert')}</span><button class="grow wr-t" data-wi="${it.id}"><div class="t wb-t">${esc(plain(it.title || it.q).slice(0, 40))}</div><div class="m">${esc(SECS.get(it.sec).title)}${k1 ? ` · ${ico('bulb')}${esc(k1.slice(0, 12))}` : ''} · ${ico('x')}<span class="num">${s.lapses}</span>${vs ? ` · ${ico('repeat')}<span class="num">${vs}</span>` : ''}${it.src === 'import' ? ` · ${ico('scan')}` : ''}${lw ? ` · ${dayKey(lw.t).slice(5)}` : ''}</div></button><button class="ibtn" data-wm="${it.id}" aria-label="更多">${ico('more')}</button></div>`; }).join('')}${list.length > shown.length ? `<button class="rowi more" id="wb-more"><span class="grow t" style="color:var(--accent)">${list.length - shown.length}</span></button>` : ''}</div>`
    : `<div class="empty">${tileIco(tab === 'won' ? 'trophy' : 'check')}<b>${tab === 'won' ? '暂无已攻克的题' : '没有错题'}</b></div>`}
  </div></div>`;
  const set = (o, anim) => { top.params = { course, cause, tab, ...o }; refresh(); anim?.(); };
  $('[data-back]', v).onclick = back;
  $('#wb-go')?.addEventListener('click', () => go('session', { kind: 'items', ids: list.map(it => it.id), lab: '错题巩固' }));
  $$('#wb-tab button', v).forEach(b => b.onclick = () => { const dir = Math.sign(WB_TABS.indexOf(b.dataset.t) - WB_TABS.indexOf(tab)) || 1; set({ tab: b.dataset.t, cause: '' }, () => wbSwap(dir)); });
  $$('[data-wc]', v).forEach(b => b.onclick = () => set({ course: b.dataset.wc }, wbRise));
  $$('[data-wz]', v).forEach(b => b.onclick = () => set({ cause: cause === b.dataset.wz ? '' : b.dataset.wz }, wbRise));
  $$('[data-wi]', v).forEach(b => b.onclick = () => go('session', { kind: 'items', ids: [b.dataset.wi], lab: tab === 'won' ? '已攻克' : '错题巩固' }));
  $$('[data-wm]', v).forEach(b => b.onclick = () => wrongMenu(ITEMS.get(b.dataset.wm), tab));
  $('#wb-more')?.addEventListener('click', () => { top.more = 1; refresh(); });
  $('#wb-cap').onclick = () => captureSheet({ course: course || courses[0]?.id });
  $('#wb-more2').onclick = () => { const items = [tab !== 'won' && list.length && AI.A && { icon: 'repeat', label: `变式练习（前 ${Math.min(5, list.length)} 道）`, run: () => variantSheet(list.slice(0, 5).map(it => it.id)) }, list.length && { icon: 'printer', label: '导出', run: () => exportWrong(list) }].filter(Boolean); if (!items.length) return toast('没有错题'); menuSheet('错题本', items); };
}
/* 错题整理成 Markdown：题目、我的作答、答案、错因、解答 */
function exportWrong(list) {
  if (!list.length) return toast('没有错题');
  const L = [`# 错题本（${dayKey()}）`, ''];
  list.forEach((it, i) => {
    const lw = lastWrong(it.id), z = lw?.cause && CAUSE[lw.cause];
    L.push(itemMD(it, i + 1).replace(/^#### 练习 /, '## '));
    if (lw && lw.ans !== undefined) L.push(`**我的作答**：${ansShow(it, lw.ans)}`, '');
    if (z) L.push(`**错因**：${z.l}${lw.why ? '（' + lw.why + '）' : ''}`, '');
    L.push(`> ${COURSES.get(it.course).title} · ${SECS.get(it.sec).title} · 错 ${getSt(it)?.lapses || 0} 次`, '');
  });
  Files.save(`错题本-${dayKey()}.md`, L.join('\n'), 'text/markdown');
}
const WB_TABS = ['todo', 'won'];
const wbSwap = dir => { const tb = $('#wb-tab'); if (!tb) return; const els = []; for (let n = tb.nextElementSibling; n; n = n.nextElementSibling) els.push(n); Motion.swap(els, dir); };
const wbRise = () => Motion.rise($$('#view .group .rowi, #view .empty').slice(0, 12), { y: 6, d: 240, step: 20 });
const wbTabs = tab => `<div class="seg" id="wb-tab"><button data-t="todo" aria-pressed="${tab === 'todo'}">${ico('alert')}待巩固</button><button data-t="won" aria-pressed="${tab === 'won'}">${ico('trophy')}已攻克</button></div>`;
/* 问过的题：卡片上问 AI 和 AI 对话里的学习提问 */
function viewAsked({ course = '' } = {}) {
  const v = $('#view'), top = Nav.stack[Nav.stack.length - 1], all = askLive().filter(r => !S().hiddenCourses[r.c]).sort((a, b) => b.t - a.t);
  const courses = [...new Set(all.map(r => r.c).filter(id => COURSES.has(id)))].map(id => COURSES.get(id));
  const list = all.filter(r => !course || r.c === course), shown = list.slice(0, top.more ? 500 : 80);
  v.innerHTML = appbar('', askOn() ? '' : `<span class="pill warn">${ico('eyeoff')}未开启</span>`) + `<div class="wrap wide"><div class="stack">
  <header style="padding:4px 4px 0"><div class="eyebrow">学情</div><h1 class="phead">提问记录</h1></header>
  ${courses.length > 1 ? `<div class="chips">${[['', '全部'], ...courses.map(c => [c.id, c.title])].map(([id, t]) => `<button class="chip" data-wc="${id}" aria-pressed="${course === id}">${id ? `<i class="cdot" style="--c:${COURSES.get(id).color}"></i>` : ''}${esc(t)}</button>`).join('')}</div>` : ''}
  ${list.length ? `<div class="group" style="--sepl:52px">${shown.map(r => { const k = ASK_KIND[r.kind] || ASK_KIND.concept, sec = SECS.get(r.s);
    return `<div class="rowi aqr"><span class="tico soft" style="--c:var(--accent)">${tileIco(k[1])}</span><button class="grow wr-t" data-ao="${r.id}"><div class="t wb-t">${esc(r.q || r.topic || '（图片）')}</div><div class="m">${esc(sec ? sec.title : '未归类')} · ${r.src === 'card' ? ico('layers') : ico('chat')} · ${dayKey(r.t).slice(5)}${r.conf ? ' · ' + esc(r.conf) : ''}</div></button>${r.prob && !r.item ? `<button class="btn soft sm" data-ap="${r.id}">${ico('plus')}练习</button>` : ''}<button class="ibtn" data-am="${r.id}" aria-label="更多">${ico('more')}</button></div>`; }).join('')}${list.length > shown.length ? `<button class="rowi more" id="wb-more"><span class="grow t" style="color:var(--accent)">${list.length - shown.length}</span></button>` : ''}</div>`
    : `<div class="empty">${tileIco('chat')}<b>暂无提问记录</b></div>`}
  </div></div>`;
  $('[data-back]', v).onclick = back;
  $$('[data-wc]', v).forEach(b => b.onclick = () => { top.params = { course: b.dataset.wc, tab: 'ask' }; refresh(); wbRise(); });
  $('#wb-more')?.addEventListener('click', () => { top.more = 1; refresh(); });
  $$('[data-am]', v).forEach(b => b.onclick = () => askMenu(b.dataset.am, refresh));
  $$('[data-ap]', v).forEach(b => b.onclick = async () => { b.disabled = true; await askToCard(askById(b.dataset.ap)); refresh(); });
  $$('[data-ao]', v).forEach(b => b.onclick = () => { const r = askById(b.dataset.ao); if (r.item && ITEMS.has(r.item)) return go('session', { kind: 'items', ids: [r.item], lab: '提问' }); if (r.card && ITEMS.has(r.card)) return go('session', { kind: 'items', ids: [r.card], lab: '提问' }); if (r.cid && Chat.list.some(x => x.id === r.cid)) { Chat.cur = r.cid; return go('ai', {}, { tab: true }); } if (r.s) go('section', { id: r.s }); });
}
/* 错题本里每道题的菜单：不用先进刷题就能移出、放回、出变式题、看记忆曲线 */
function wrongMenu(it, tab) {
  if (!it) return; const st = getSt(it), qk = questionKps(it), rel = relatedQuestions(it);
  menuSheet(plain(it.title || it.q).slice(0, 24), [
    { icon: 'play', label: '练习本题', run: () => go('session', { kind: 'items', ids: [it.id], lab: tab === 'won' ? '已攻克' : '错题巩固' }) },
    qk.all.length && { icon: 'brain', label: `知识回想：${(qk.all[0].title || '知识点').slice(0, 14)}`, run: () => kpRecallSheet(qk.all[0], it) },
    rel.items.length && { icon: 'play', label: `同知识点拓展（${rel.items.length} 题）`, run: () => expandFromQuestion(it) },
    tab !== 'won' && AI.A && { icon: 'repeat', label: 'AI 变式练习', run: () => variantSheet([it.id]) },
    { icon: 'link', label: '关联知识点', run: () => linkKpSheet(it) },
    st && { icon: 'chart', label: '掌握分析', run: () => itemDiagSheet(it) },
    { icon: 'list', label: '打开所在小节', run: () => go('section', { id: it.sec }) },
    tab === 'won' ? { icon: 'alert', label: '放回待巩固', run: () => { st.cl = 0; st.won = 0; saveSrs(it.course); toast('已放回待巩固'); refresh(); } }
      : { icon: 'check', label: '移出错题本', run: () => { st.cl = 1; saveSrs(it.course); toast('已移出错题本，再次答错时会重新加入'); refresh(); } }
  ]);
}
