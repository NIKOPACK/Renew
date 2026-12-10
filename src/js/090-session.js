/* ============ 学习会话（信息流） ============ */
const Feed = { queue: [], posts: new Map(), rendered: 0, seq: 0, obs: null, params: null, results: new Map() };
function buildQueue(pr) {
  if (pr.kind === 'section') {
    const sec = SECS.get(pr.sid);
    if (pr.only) return [ITEMS.get(pr.only)].filter(Boolean);
    const list = pr.step === 'learn' ? learnItems(sec) : pr.step === 'practice' ? practiceItems(sec) : [];
    const fresh = list.filter(it => !getSt(it)); return fresh.length ? fresh : list;
  }
  const f = it => (!pr.course || it.course === pr.course) && (!pr.chap || SECS.get(it.sec)?.chap === pr.chap);
  if (pr.kind === 'review') return dueItems().filter(f).slice(0, pr.course ? 1e9 : reviewLeft());
  if (pr.kind === 'wrong') return wrongItems().filter(f);
  if (pr.kind === 'star') return starItems().filter(f);
  if (pr.kind === 'section-review') return secItems(SECS.get(pr.sid)).filter(getSt);
  if (pr.kind === 'items') return (pr.ids || []).map(id => ITEMS.get(id)).filter(Boolean);
  return [];
}
function viewSession(pr) {
  if (pr.kind === 'section' && !SECS.get(pr.sid)) return back();
  const v = $('#view');
  if (pr.kind === 'section' && pr.step !== 'summary') { const sec = SECS.get(pr.sid); if (pr.step === 'learn' && !learnItems(sec).length) pr.step = 'practice'; if (pr.step === 'practice' && !practiceItems(sec).length && !pr.only) pr.step = 'summary'; }
  const same = Feed.params === pr;
  if (!same) {
    Feed.params = pr; Feed.queue = pr.step === 'summary' ? [] : buildQueue(pr); Feed.posts.clear(); Feed.rendered = 0;
    const rk = pr.kind + ':' + (pr.sid || '');
    if (Feed.resKey !== rk || pr.step === 'learn') { Feed.results = new Map(); Feed.resKey = rk; }
  }
  v.innerHTML = sessionBar(pr) + `<div class="wrap"><div class="feed" id="feed"></div><div class="sentinel"></div></div>`;
  $('[data-close-s]', v).onclick = back;
  $('[data-typo]', v).onclick = typoSheet;
  $('[data-speak]', v)?.addEventListener('click', () => Speech?.toggleSession?.());
  if (same && pr.step !== 'summary') for (const p of Feed.posts.values()) { const el = h(`<article class="post" data-pk="${p.pk}" data-cid="${esc(p.it.course)}"${p.g != null ? ` data-rg="${p.g}"` : ''}></article>`); el.innerHTML = postHTML(p); $('#feed', v).append(el); hydrateCourseImgs(el, p.it.course); }
  $$('[data-step]', v).forEach(b => b.onclick = () => { if (b.dataset.step === pr.step) return; const np = { ...pr, step: b.dataset.step }; delete np.only; Nav.fx = stepDir(pr.step, np.step); Nav.stack[Nav.stack.length - 1].params = np; render(true); });
  const feed = $('#feed');
  if (pr.step === 'summary') { feed.append(summaryCard(pr)); return; }
  for (; Feed.rendered < Math.min(Feed.queue.length, 5); Feed.rendered++) feed.append(makePost(Feed.queue[Feed.rendered]));
  syncEndCard();
  Feed.obs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) moreFeed(); }, { rootMargin: '900px' });
  Feed.obs.observe($('.sentinel', v));
  feed.addEventListener('click', onFeedClick);
}
const stepDir = (a, b) => ['learn', 'practice', 'summary'].indexOf(b) >= ['learn', 'practice', 'summary'].indexOf(a) ? 'next' : 'prev';
function updateSessionBar() {
  const done = [...Feed.posts.values()].filter(p => p.g != null).length, tot = Math.max(1, Feed.queue.length);
  const sc = $('#sc'), sp = $('#sp'), txt = `${done}/${Feed.queue.length}`; if (sc && sc.textContent !== txt) { sc.textContent = txt; Motion.pop(sc, 1.2); } if (sp) sp.style.width = done / tot * 100 + '%';
}
/* 去掉结束卡片（连同外面的卡片框） */
const dropEnd = feed => { const e = $('.endc', feed); if (e) (e.parentElement?.matches('article.post:not([data-pk])') ? e.parentElement : e).remove(); };
function sessionCompleted() {
  if (!Feed.queue.length) return true;
  return Feed.rendered >= Feed.queue.length && Feed.posts.size >= Feed.queue.length && [...Feed.posts.values()].every(p => p.g != null);
}
function syncEndCard() {
  const feed = $('#feed'); if (!feed || !Feed.params || Feed.params.step === 'summary') return;
  if (Feed.params === Daily.pr && Feed.rendered >= Feed.queue.length) homeSlotRest(feed);
  if (sessionCompleted()) { if (!$('.endc', feed)) feed.append(endCard(Feed.params)); }
  else dropEnd(feed);
}
function moreFeed() {
  const feed = $('#feed'); if (!feed || Feed.params?.step === 'summary') return;
  const end = Math.min(Feed.queue.length, Feed.rendered + 5);
  const daily = Feed.params === Daily.pr; // 首页学习流里穿插自己的卡片
  for (; Feed.rendered < end; Feed.rendered++) { dropEnd(feed); feed.append(makePost(Feed.queue[Feed.rendered])); if (daily) homeSlotAfter(feed, Feed.rendered); }
  syncEndCard();
}
function makePost(it) {
  const pk = 'p' + (++Feed.seq), st = getSt(it), pr = Feed.params;
  const review = !!st && pr.kind !== 'section' && pr.kind !== 'star';
  const p = { pk, it, review, phase: 'front', picks: new Set(), pick: null, rev: new Set(), step: 0, g: null, snap: undefined, requeued: false, auto: null, open: false, sol: false, made: Date.now(), t0: 0, att: null };
  // 知识点默认直接显示；设置里打开「主动回忆」后，复习时先遮住要点，让学生先回忆再查看（主动回忆比重读记得牢，评分也更准）
  if (it.t === 'kp') p.phase = review && P().recall === true ? 'front' : 'back';
  Feed.posts.set(pk, p);
  const el = h(`<article class="post" data-pk="${pk}" data-cid="${esc(it.course)}"></article>`); el.innerHTML = postHTML(p); hydrateCourseImgs(el, it.course); watchPost(el); return Motion.reveal(el);
}
/* 记下卡片进入屏幕中部的时刻，作为作答用时的起点；顺便趁空闲提前渲染它的详解 */
function watchPost(el) {
  Feed.vis ||= new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; const q = Feed.posts.get(e.target.dataset.pk); if (q && !q.t0) q.t0 = Date.now(); Feed.vis.unobserve(e.target); Detail.warm(e.target); }), { rootMargin: '-35% 0px -35% 0px' });
  Feed.vis.observe(el);
}
/* 重绘卡片前焦点在卡片里（键盘或读屏在用）：放回新卡片里对应的按钮，没有了就放在卡片上，不被甩回页首 */
const focusSel = a => { const d = a?.dataset; return d?.act ? `[data-act="${CSS.escape(d.act)}"]` + ['i', 'k', 'g', 'v', 'c'].filter(x => d[x] != null).map(x => `[data-${x}="${CSS.escape(d[x])}"]`).join('') : ''; };
const rerender = (p, fx, arg) => {
  const el = $(`[data-pk="${p.pk}"]`); if (!el) return;
  const hadFoot = !!$('.pf .rates', el);
  const a = document.activeElement, sel = a !== el && el.contains(a) ? focusSel(a) : null;
  if (p.g != null) el.dataset.rg = String(p.g); else delete el.dataset.rg;
  el.innerHTML = postHTML(p);
  hydrateCourseImgs(el, p.it.course);
  if (sel != null) { const b = sel ? $(sel, el) : null; if (b && !b.disabled) b.focus({ preventScroll: true }); else { el.tabIndex = -1; el.focus({ preventScroll: true }); } }
  if (fx) postFx(el, p, fx, arg, hadFoot);
};
function postFx(el, p, fx, arg, hadFoot) {
  if (fx === 'ans') {
    const ok = p.auto; Motion.haptic(ok ? 'ok' : 'bad');
    if (ok) Motion.pop($('.opt.ok', el) || $('.verdict', el), 1.035); else { Motion.shake($('.opt.no', el)); Motion.pop($('.opt.ok', el), 1.025); }
    Motion.seal($('.rate.on', el));
    Motion.rise([$('.verdict', el), ...$$('.panel', el), $('.pf', el)], { delay: 120, step: 70 });
  } else if (fx === 'rate') { Motion.haptic(); Motion.pop($('.rate.on', el), 1.07); Motion.seal($('.rate.on', el)); Motion.rise([$('.rated', el)], { y: -4, d: 300 }); }
  else if (fx === 'reveal') { const kps = $$('.keypts > ul > li, .keypts > ol > li, .keypts > p', el); Motion.clarify(kps.length ? kps : [$('.keypts', el)], { step: 45 }); Motion.rise([$('.drow', el), ...$$('.panel', el), ...$$('.cz.on .cza', el), $('.pf', el)], { delay: 60, step: 60 }); }
  else if (fx === 'cause') { Motion.pop($('.cz-c.on', el), 1.08); Motion.seal($('.cz-c.on', el)); Motion.rise([$('.cz-why', el)], { y: 4, d: 240 }); }
  else if (fx === 'step') { const ss = $$('.steps2 .s', el); Motion.rise([ss[ss.length - 1], $('.concl', el), $('.pf', el)], { step: 60 }); }
  else if (fx === 'cz') { Motion.anim($(`.cz[data-i="${arg}"] .cza`, el), [{ opacity: 0, filter: 'blur(3px)', transform: 'translateY(3px) scale(.94)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: 340, easing: Motion.SPRING }); if (!hadFoot && $('.pf .rates', el)) Motion.rise([$('.pf', el)], { delay: 100 }); }
  else if (fx === 'pick') Motion.pop($(`.opt[data-i="${arg}"] .k`, el), 1.25);
  else if (fx === 'open') { const pan = $(`[data-k="${arg}"]`, el)?.closest('.panel'); if (pan) { Motion.expand($('.pb', pan)); Motion.anim($('.chev', pan), [{ transform: 'rotate(90deg)' }, { transform: 'rotate(-90deg)' }], { duration: 320 }); } }
}
function togPanel(p, k) {
  const el = $(`[data-pk="${p.pk}"]`), pan = el && $(`[data-k="${k}"]`, el)?.closest('.panel');
  if (!p[k]) { p[k] = true; rerender(p, 'open', k); return; }
  if (!pan || !Motion.ok() || p._closing) { p[k] = false; rerender(p); return; }
  p._closing = true; pan.classList.remove('open');
  Motion.collapse($('.pb', pan), () => { p._closing = false; p[k] = false; rerender(p); });
}
let lastAct = Date.now();
function rate(p, g, manual) {
  const it = p.it, now = Date.now(), first = p.g == null;
  if (first) p.snap = clone(getSt(it));
  setSt(it, schedule(p.snap, g, now));
  const rec = attRecord(p, g, now);
  if (first && rec.ok && (checkConquer(it) || (it.of && ITEMS.get(it.of) && checkConquer(ITEMS.get(it.of))))) setTimeout(() => toast('已攻克一道错题'), 400);
  if (first && rec.ok === false && AI.A && P().autoDiag && isQ(it)) setTimeout(() => diagnoseCause(p), 300);
  if (first) {
    const t = todayStats(); t.sec += Math.min(180, Math.round((now - lastAct) / 1000)); lastAct = now;
    if (rec.first) { // 同一张卡当天只计一次（答错后重新出现的不再算一次复习）
      if (!p.snap) { t.n++; t.c[it.course] = (t.c[it.course] || 0) + 1; } else t.r++;
      const ok = p.auto != null ? p.auto : g >= 2; if (isQ(it) || p.auto != null) ok ? t.ok++ : t.bad++;
      const hs = ((S().hist ||= {})[dayKey()] ||= {})[it.sec] ||= [0, 0, 0, 0]; // 当天该小节：新学、复习、答对、答错
      hs[p.snap ? 1 : 0]++; if (isQ(it) || p.auto != null) hs[ok ? 2 : 3]++;
    }
  }
  const was = Feed.results.get(it.id); Feed.results.set(it.id, { g, ok: (p.auto != null ? p.auto : g >= 3) && !(was && was.ok === false && first), q: isQ(it) }); // 本次先没答好、后来答对的，仍列在需加强里
  p.g = g; p.phase = 'back';
  const rq = Feed.params.rq ||= {}; // 同一道题在这次学习里最多再出现 2 次，连续答错也不会无限重复
  if (g === 1 && !p.requeued && Feed.params.kind !== 'star' && (rq[it.id] || 0) < 2) {
    p.requeued = true; rq[it.id] = (rq[it.id] || 0) + 1; Feed.queue.splice(Math.min(Feed.queue.length, Feed.rendered + 3), 0, it);
    if (Feed.rendered < Feed.queue.length) { dropEnd($('#feed') || document); if (Feed.queue.length - Feed.rendered <= 1) moreFeed(); }
  }
  saveSrs(it.course); saveState(); rerender(p, p.auto != null && first ? 'ans' : 'rate'); updateSessionBar(); syncEndCard(); if (first) dailyRated(g);
  if (manual && P().autoNext !== false && !(g === 1 && isQ(it))) advance(p); // 题目没记住：先停在本卡标错因
}
function onFeedClick(e) {
  const t = e.target.closest('[data-act],[data-step-go],[data-home]'); if (!t) return;
  if (t.hasAttribute('data-home')) return go('today', {}, { tab: true });
  if (t.dataset.stepGo) { const np = { ...Feed.params, step: t.dataset.stepGo }; delete np.only; Nav.fx = stepDir(Feed.params.step, np.step); Nav.stack[Nav.stack.length - 1].params = np; render(true); return; }
  const act = t.dataset.act;
  if (act === 'gen-q') return genSheet({ sid: Feed.params.sid, kpN: 0, qN: 5 });
  const el = t.closest('[data-pk]'); if (!el) return; const p = Feed.posts.get(el.dataset.pk); if (!p) return; const it = p.it;
  if (act === 'more') return itemMenu(p);
  if (act === 'tog') return togPanel(p, t.dataset.k);
  if (act === 'detail') return Detail.open(p, t.dataset.k, el);
  if (act === 'gen-d') return genDetail(p);
  if (act === 'reveal') { p.phase = 'back'; if (it.t === 'cloze') p.rev = new Set([...Array(60).keys()]); rerender(p, 'reveal'); return; }
  if (act === 'step') { p.step++; rerender(p, 'step'); return; }
  if (act === 'cz') { p.rev.add(+t.dataset.i); Motion.haptic(); rerender(p, 'cz', +t.dataset.i); return; }
  if (act === 'rate') return rate(p, +t.dataset.g, true);
  if (act === 'cause') { const r = p.att; if (!r) return; const c = t.dataset.c, off = r.cause === c && r.by === 'me'; setCause(r, off ? null : c, 'me'); Motion.haptic(); rerender(p, off ? null : 'cause'); if (!off && P().autoNext !== false) advance(p); return; }
  if (act === 'cause-ai') return diagnoseCause(p);
  if (act === 'orig') { Files.get(it.img).then(b => { if (!b) return toast('原图不在这台设备上'); const u = URL.createObjectURL(b); imgSheet(u).onclose = () => URL.revokeObjectURL(u); }); return; }
  if (act === 'ask') return askAI(it, p);
  if (act === 'kp-prac') return practiceKp(it);
  if (act === 'kp-genq') return genSheet({ sid: it.sec, kpN: 0, qN: 3, focus: `围绕知识点「${it.title || plain(it.q).slice(0, 20)}」出题，每道题用 @kp ${it.title || ''} 标注关联` });
  if (act === 'recall-kp') { const kp = ITEMS.get(t.dataset.kid); if (kp) kpRecallSheet(kp, it, { startRevealed: p.auto === true && p.g !== 1 }); return; }
  if (act === 'link-kp') return linkKpSheet(it, p);
  if (act === 'expand-kp') return expandFromQuestion(it);
  if (act === 'expand-var') return variantSheet([it.id]);
  if (act === 'opt') {
    const i = +t.dataset.i;
    if (it.t === 'multi') { p.picks.has(i) ? p.picks.delete(i) : p.picks.add(i); Motion.haptic(); rerender(p, 'pick', i); return; }
    p.picks = new Set([i]); p.auto = i === it.a; p.phase = 'back'; return rate(p, p.auto ? 3 : 1);
  }
  if (act === 'submit') { p.auto = [...it.a].sort().join() === [...p.picks].sort().join(); p.phase = 'back'; return rate(p, p.auto ? 3 : 1); }
  if (act === 'tf') { p.pick = t.dataset.v === 'true'; p.auto = p.pick === it.a; p.phase = 'back'; return rate(p, p.auto ? 3 : 1); }
}
function removeItem(it) {
  if (it.builtin) { S().hidden[it.id] = 1; saveState(); return; }
  const path = 'sec/' + it.sec, doc = Store.get(path); if (doc) { doc.items = doc.items.filter(x => x.id !== it.id); Store.put(path, doc); }
  ITEMS.delete(it.id); const sec = SECS.get(it.sec); sec.items = sec.items.filter(x => x.id !== it.id); setSt(it, null); saveSrs(it.course);
}
function saveItems(sid, items) {
  const sec = SECS.get(sid), path = 'sec/' + sid, doc = Store.get(path) || { items: [] };
  for (const it of items) { const i = doc.items.findIndex(x => x.id === it.id); if (i >= 0) doc.items[i] = { ...doc.items[i], ...it }; else doc.items.push(it); addItem(it, sec, false); }
  Store.put(path, doc);
}
function patchItem(it, fields) { saveItems(it.sec, [{ id: it.id, ...(it.builtin ? { _p: 1 } : {}), ...fields }]); Object.assign(it, fields); }
