/* ============ 启动 ============ */
async function boot() {
  renderTabbar(false); // 网络较慢时，载入课程期间也能显示导航文字。
  const contentP = fetchBuiltinContent(); contentP.catch(() => {}); // 与存储初始化并行预取课程数据
  await Platform.init();
  const aiP = AI.init(), fP = Files.ready = Files.init();
  await Store.init();
  setAsideBadDocs();
  if (!isPlainObj(Store.docs['app/state'])) Store.docs['app/state'] = defaultState();
  else {
    const d = defaultState(), m = Store.docs['app/state'];
    for (const k in d) if (m[k] == null || kindOf(m[k]) !== kindOf(d[k])) m[k] = d[k];
    for (const k in d.plan) if (m.plan[k] == null || kindOf(m.plan[k]) !== kindOf(d.plan[k])) m.plan[k] = d.plan[k];
    for (const k of ['notes', 'hist', 'reports', 'reading']) if (m[k] != null && !isPlainObj(m[k])) delete m[k];
    if (migrateState(m)) saveState();
  }
  Store.docs['app/prefs'] = { ...DEFAULT_PREFS, ...(isPlainObj(Store.docs['app/prefs']) ? Store.docs['app/prefs'] : {}) };
  applyPrefs();
  try { await loadContent(contentP); }
  catch (e) { $('#view').innerHTML = `<div class="loading is-err">课程数据加载失败（${esc(e.message || e)}），请检查网络后刷新。</div>`; return; }
  for (const c of COURSES.values()) coursePlan(c.id);
  loadMats();
  for (const j of jobs()) if (j.status === 'running') {
    for (const step of j.steps) if (step.st === 'run') step.st = step.draft ? 'draft' : 'wait';
    j.status = jobStatus(j);
    saveJob(j);
  }
  fP.then(() => { if (Nav.stack[Nav.stack.length - 1]?.view === 'materials') refresh(); });
  if (Store.note) setTimeout(() => toast(Store.note), 800);
  $$('.tabbar button').forEach(b => b.onclick = () => { if (Nav.tab === b.dataset.tab && Nav.stack.length === 1) { IconFx.play($('.ic', b)); return scrollTo({ top: 0, behavior: Motion.scroll() }); } go(b.dataset.tab, {}, { tab: true }); });
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-go],[data-tabgo],[data-review]'); if (!t || !$('#view').contains(t)) return;
    if (t.dataset.go) go(t.dataset.go); else if (t.dataset.tabgo) go(t.dataset.tabgo, {}, { tab: true }); else if (t.dataset.review) openReview(t.dataset.review);
  });
  addEventListener('keydown', e => { if (e.key === 'Escape') { const sh = $$('.sheet-wrap').filter(x => x.style.pointerEvents !== 'none').pop(); if (sh) $('[data-close]', sh).click(); } });
  Nav.stack = [{ view: 'today' }]; render(true);
  if (Platform.needConsent && P().legal !== LEGAL.ver) legalGate();
  Platform.started();
  aiP.then(() => { if (Nav.stack[Nav.stack.length - 1].view === 'ai') { rememberChatDraft(); refresh(); } });
}
boot();
