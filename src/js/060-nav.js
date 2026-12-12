/* ============ 导航 ============ */
const Nav = { stack: [], tab: 'today' };
/* AI 放在中间、做成圆形按钮：它从底部整屏升起（和其它标签的左右切换不同），更像一个「动作」而不是并列的页面 */
const TAB_META = { today: ['home', '今日'], library: ['book', '课程'], ai: ['spark', 'AI 助手'], notebook: ['notebook', '笔记'], review: ['insight', '学习情况'] };
function renderTabbar(anim) {
  $$('.tabbar button').forEach(b => {
    const on = b.dataset.tab === Nav.tab;
    const wasOn = b.hasAttribute('aria-current');
    if (b.firstElementChild && on === wasOn) return;
    const [i, l] = TAB_META[b.dataset.tab];
    b.innerHTML = b.dataset.tab === 'ai' ? `<span class="aic">${ico(i, '', 'fill')}</span><span class="tl">${l}</span>` : `${ico(i, '', on ? 'fill' : '')}<span>${l}</span>`;
    b.dataset.tip = l;
    b.setAttribute('aria-label', l);
    on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
    if (anim && on && !wasOn) {
      const target = b.dataset.tab === 'ai' ? $('.aic', b) : $('.ic', b);
      Motion.anim(target, [{ transform: 'scale(.82)' }, { transform: 'scale(1.08)', offset: .45 }, { transform: 'none' }], { duration: 240, easing: Motion.SNAP });
    }
  });
}
function go(view, params = {}, opt = {}) {
  if (opt.tab && !opt.force && Nav.stack[Nav.stack.length - 1]?.view === 'capture' && typeof capDirty === 'function' && capDirty()) { confirmBox('放弃录入', '识别结果还没有入库。', '放弃', true).then(ok => { if (ok) { capCancel(); go(view, params, { ...opt, force: true }); } }); return; }
  const cur = Nav.stack[Nav.stack.length - 1]; if (cur) { cur.y = scrollY; cur.fk = focusKey(document.activeElement); }
  let keep = false;
  if (opt.tab) {
    if (Nav.stack.length === 1) TabY[Nav.tab] = scrollY;
    keep = view === 'today' && Nav.tab !== 'today' && Feed.params === Daily.pr && Daily.day === dayKey(); // 切回首页时回到刚才刷到的位置
    if (view === 'ai' && Nav.tab !== 'ai') Nav.prevTab = Nav.tab; Nav.fx = Nav.tab === view && view !== 'ai' ? 'fade' : 'tab'; { const T = Object.keys(TAB_META); Nav.dir = Math.sign(T.indexOf(view) - T.indexOf(Nav.tab)) || 1; } if (Motion.dragX) Nav.fx = 'pop'; Nav.tab = view; Nav.stack = [{ view, params, y: keep ? TabY.today : 0 }];
  }
  else if (opt.replace && Nav.stack.length) { Nav.stack[Nav.stack.length - 1] = { view, params }; Nav.fx = 'fade'; }
  else { Nav.stack.push({ view, params }); Nav.fx = opt.fx || 'push'; }
  render(true, keep);
}
function back() { if (Nav.stack.length > 1) { Nav.stack.pop(); Nav.fx = 'pop'; render(true, true); } else go(Nav.tab, {}, { tab: true }); }
function openReview(kind, opt = {}) { go('session', { kind, ...opt }); }
/* 键盘和读屏：换页后焦点放到新页标题上，返回时放回原来点进去的那一项。焦点本来不在页面里（触屏点击通常如此）或者是鼠标用户就不动（见 InputMode） */
function focusKey(a) {
  if (!a || !$('#view').contains(a)) return null; if (a.id) return '#' + CSS.escape(a.id);
  const ds = Object.entries(a.dataset); return ds.length ? a.tagName.toLowerCase() + ds.map(([k, x]) => `[data-${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}="${CSS.escape(x)}"]`).join('') : null;
}
function navFocus(v, key) {
  let t = key ? $(key, v) : null; if (!t && (t = $('h1', v))) t.tabIndex = -1;
  (t || $('[data-back]', v))?.focus({ preventScroll: true });
}
function render(anim, restore) {
  const top = Nav.stack[Nav.stack.length - 1], v = $('#view'), had = !!document.activeElement && document.activeElement !== document.body;
  $$('body > [data-navfix]').forEach(e => e.remove()); // 上一次转场临时移出的悬浮栏，视图重绘后已过时
  Feed.obs?.disconnect();
  Feed.vis?.disconnect();
  Feed.pullOff?.(); Feed.pullOff = null;
  Motion.io?.disconnect();
  const prevImm = document.body.classList.contains('immersive'), newImm = top.view === 'session' || top.view === 'ai' || top.view === 'note'; // 写笔记时收起底部标签栏，换成笔记工具栏
  const fx = anim ? navType(Nav.fx, prevImm, newImm) : null; Nav.fx = null;
  const ghost = anim && v.firstElementChild && !v.querySelector('.loading') ? navCapture(fx) : null;
  document.body.classList.toggle('immersive', newImm);
  document.body.classList.toggle('aiv', top.view === 'ai');
  const fn = { today: viewToday, library: viewLibrary, course: viewCourse, section: viewSection, review: viewReview, ai: viewAI, settings: viewSettings, session: viewSession, materials: viewMaterials, notebook: viewNotebook, cmats: viewCourseMats, material: viewMaterial, notes: viewNotes, note: viewNote, search: viewSearch, insight: viewInsight, rvhub: viewRvhub, wrongbook: viewWrongbook, capture: viewCapture }[top.view];
  fn(top.params || {});
  hydrateCourseImgs(v);
  renderTabbar(!!anim); updatePill();
  if (anim && had && !InputMode.mouse && (!document.activeElement || document.activeElement === document.body)) navFocus(v, restore ? top.fk : null);
  v.classList.toggle('enter', !!anim);
  v.classList.toggle('solo', !!(anim && !ghost && !['next', 'prev'].includes(fx)));
  scrollTo(0, restore ? top.y || 0 : 0);
  if (anim) { navPlay(fx, ghost); Motion.count?.(v); Motion.rings?.(v); }
}
/* 原地重绘（改设置、切换选项等）：保持当前滚动位置，不跳回顶部 */
const refresh = () => { const top = Nav.stack[Nav.stack.length - 1]; if (top) top.y = scrollY; render(false, true); };
/* 页面顶部不再有导航栏：左上角悬浮返回按钮，右上角悬浮操作按钮；有标题时作为正文大标题 */
function appbar(title, right = '', back = '<button class="fbtn" data-back aria-label="返回">' + ico('back') + '</button>') {
  return `<div class="fbar"><div class="wrap">${back}<span class="grow"></span>${right ? `<div class="fpill">${right}</div>` : ''}</div></div><div class="fsp"></div>${title ? `<div class="wrap"><h1 class="ptitle">${esc(title)}</h1></div>` : ''}`;
}
