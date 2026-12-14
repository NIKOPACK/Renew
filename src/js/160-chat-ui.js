/* ============ AI 对话界面（v7：全屏） ============ */
function msgHTML(m, i, last) {
  if (m.role === 'user') return userBubble({ content: m.text, att: m.att });
  const tools = (m.parts || []).filter(p => p.type === 'tool'), perms = (m.parts || []).filter(p => p.type === 'perm'), running = tools.find(p => p.st === 'run');
  const tg = tools.length ? `<details class="tg" ${running ? 'open' : ''}><summary>${running ? '<span class="spin"></span>' : ico('check')}<span class="grow">${running ? esc(running.label) : `已查看 ${tools.length} 项`}</span>${ico('down', 'chev')}</summary><div class="tgl">${tools.map(p => `<div class="tl ${p.st}"><span class="d"></span><span class="grow">${esc(p.label)}${p.res ? `<span class="res"> · ${esc(p.res)}</span>` : ''}</span></div>`).join('')}</div></details>` : '';
  const pm = perms.map(p => `<div class="perm ${p.st}"><div class="pt">${p.st === 'allowed' ? ico('check') : p.st === 'pending' ? ico('alert') : ico('x')}${esc(p.label)}</div><div class="pd">${esc(p.detail)}</div>${p.st === 'pending' ? `<div class="pa"><button class="btn sm" data-deny="${p.id}">拒绝</button><button class="btn sm pri" data-allow="${p.id}">允许</button></div>` : `<div class="ps">${p.st === 'allowed' ? '已执行' + (p.res ? ' · ' + esc(p.res) : '') : p.st === 'expired' ? '已过期' : '已拒绝'}</div>`}</div>`).join('');
  const waiting = m.streaming && !m.text && !perms.some(p => p.st === 'pending');
  const text = m.text ? `<div class="md">${md(m.text)}</div>${m.streaming ? '<span class="caret"></span>' : ''}` : waiting ? `<div class="typing"><i></i><i></i><i></i></div>` : '';
  const errCfg = m.err && ['auth', 'no_key', 'no_model', 'bad_base', 'network', 'quota'].includes(m.err.code);
  const errCode = m.err ? (m.err.status ? `HTTP ${m.err.status}` : `代码 ${m.err.code}`) : '';
  const errBox = !m.streaming && m.err ? `<div class="am-err" role="alert"><div class="am-err-h">${ico('alert')}<span class="grow">${esc(m.err.msg)}</span><span class="am-err-code">${esc(errCode)}</span></div><div class="am-err-acts">${last ? `<button class="btn sm pri" data-regen>${ico('sync')}重试</button>` : ''}${errCfg && Platform.aiConfigurable ? `<button class="btn sm soft" data-ai-cfg>${ico('gear')}去配置 AI 服务</button>` : ''}</div></div>` : '';
  const btns = m.buttons?.length ? `<div class="amb">${m.buttons.map((b, k) => `<button class="chip" data-mb="${i}:${k}">${ico(b.type === 'open_course' ? 'book' : b.type === 'open_section' ? 'play' : b.type === 'generate' ? 'wand' : b.type === 'wrong_book' ? 'alert' : b.type === 'practice' ? 'aim' : b.type === 'insight' ? 'insight' : 'review')}${esc(b.label || { open_section: '打开小节', start_review: '开始复习', wrong_book: '错题本', generate: '生成内容', practice: '专项练习', insight: '学情' }[b.type])}</button>`).join('')}</div>` : '';
  const hasCard = !m.streaming && m.text && /^::\s*(kp|choice|multi|tf|qa|cloze|think|note)\b/m.test(m.text);
  const foot = !m.streaming && m.text ? `<div class="amf"><button data-copy="${i}" aria-label="复制">${ico('file')}</button>${hasCard ? `<button data-tocard="${i}" aria-label="存为卡片">${ico('layers')}</button>` : ''}${last ? `<button data-regen aria-label="重新生成">${ico('sync')}</button>` : ''}</div>` : '';
  return `<div class="am">${tg}${pm}${text}${errBox}${btns}${foot}</div>`;
}
function showAiSetupNotice(reason) {
  const box = $('#cm');
  if (!box) { AI.require(); return; }
  $$('.ai-need-card', box).forEach(x => x.remove());
  const card = h(`<div class="card ai-need-card" role="status">
    <div class="ai-need-h">${ico('spark')}<b>请先配置 AI 服务</b><button class="ibtn" data-need-close aria-label="关闭">${ico('close')}</button></div>
    <p>${esc(reason || Platform.aiNeed)}。API Key 仅保存在本机，直连你选的模型服务商。</p>
    <div class="acts"><button class="btn pri sm" data-need-cfg>${ico('gear')}去配置 AI 服务</button><button class="btn sm" data-need-close>暂不配置</button></div>
  </div>`);
  $('[data-need-cfg]', card).onclick = () => openAiSettings(true);
  $$('[data-need-close]', card).forEach(b => b.onclick = () => card.remove());
  box.append(card);
  card.scrollIntoView({ block: 'nearest', behavior: Motion.scroll() });
}
/* 对话范围：可以多选课程，空数组表示全部课程（旧数据里是单个课程 id 或 null，读取时统一转成数组） */
const ctxIds = v => (Array.isArray(v) ? v : v ? [v] : []).filter(id => COURSES.has(id));
const chatCtx = () => ctxIds(lsGet('chatctx'));
const ctxLabel = ids => !ids.length ? '全部课程' : ids.length === 1 ? COURSES.get(ids[0]).title : `${ids.length} 门课程`;
// 仅随这一次返回保留未发送的问题和已读完的附件，不写入聊天记录或本地存储。
function rememberChatDraft() {
  const page = Nav.stack[Nav.stack.length - 1];
  if (page?.view === 'ai') page.aiDraft = $('#cmp')?._getDraft?.();
}
function viewAI() {
  const v = $('#view'), c = Chat.get(), hr = new Date().getHours(), ctx = ctxIds(c?.ctx ?? lsGet('chatctx'));
  const hello = hr < 5 ? '夜深了' : hr < 11 ? '早上好' : hr < 14 ? '中午好' : hr < 18 ? '下午好' : '晚上好';
  const empty = !c || !c.msgs.length;
  v.innerHTML = appbar('', `<button class="ibtn" id="ch-hist" aria-label="对话记录">${ico('list')}</button><button class="ibtn" id="ch-new" aria-label="新对话">${ico('edit')}</button>`, `<button class="fbtn" id="ch-back" aria-label="返回">${ico('back')}</button>`) + `
  <div class="wrap"><div class="cm ${empty ? 'blank' : ''}" id="cm">${empty ? `<div class="hello2"><img class="hi hl" src="__BRAND_MARK__" alt=""><img class="hi hd" src="__BRAND_MARK_DARK__" alt="温新"><h2>${hello}</h2>${AI.ready && !AI.ok && Platform.aiConfigurable ? `<button class="btn pri" id="ch-setup">${ico('spark')}设置 AI 服务</button>` : ''}</div>` : ''}</div></div>
  <button class="tobottom" id="ch-down" hidden aria-label="回到底部">${ico('down')}</button>
  <div class="composer3" id="cmp"><div class="wrap">
    ${empty ? `<div class="chips sgs">${SUGGEST.map(([t], i) => `<button class="chip" data-sg="${i}">${t}</button>`).join('')}</div>` : ''}
    <div id="cmp-box"></div>
  </div></div>`;
  const cmp = Composer({ ids: ['ch-in', 'ch-send'], placeholder: AI.ok ? '问概念、查资料或同步进度' : AI.ready ? Platform.aiNeedShort : '正在连接…',
    chips: `<button class="cctx" id="ch-ctx" aria-label="对话范围与知识库">${ico('book')}<span>${esc(ctxLabel(ctx))}</span></button>`,
    extra: [
      { icon: 'folder', label: '导入资料到知识库', run: () => go('materials') },
      { icon: 'target', label: '薄弱点补强', run: weakSheet }
    ],
    beforeSend: () => {
      if (!Platform.aiConfigurable) return true;
      if (!AI.ready) { toast('正在连接 AI 服务，请稍后重试'); return false; }
      const prob = AI.chatProblem();
      if (!prob) return true;
      showAiSetupNotice(prob.msg);
      return false;
    },
    busy: () => Chat.busy, onStop: () => Chat.ctl?.abort(), onSend: ({ text, att }) => aiSend(text, att) });
  $('#cmp-box').replaceWith(cmp.el);
  $('#cmp')._getDraft = cmp.draft;
  const page = Nav.stack[Nav.stack.length - 1];
  if (page?.aiDraft) { cmp.restore(page.aiDraft); delete page.aiDraft; }
  // 填好草稿；等页面转场结束再聚焦（转场结束时输入栏会被移回页面里，提前聚焦会丢失），光标放在末尾
  if (AIDraft != null) {
    cmp.set(AIDraft); AIDraft = null;
    const focusDraft = (n = 0) => { const t = $('#ch-in'); if (!t) return; if ($('#view.nav-anim') && n < 40) return setTimeout(() => focusDraft(n + 1), 50); t.focus(); t.setSelectionRange(t.value.length, t.value.length); };
    setTimeout(focusDraft, 60);
  }
  const sync = cmp.sync;
  $('#ch-back').onclick = () => go(Nav.prevTab && Nav.prevTab !== 'ai' ? Nav.prevTab : 'today', {}, { tab: true });
  $('#ch-setup')?.addEventListener('click', () => openAiSettings(true));
  $('#ch-new').onclick = () => { Chat.ctl?.abort(); Chat.cur = null; refresh(); setTimeout(() => $('#ch-in')?.focus(), 50); };
  $('#ch-hist').onclick = historySheet;
  $('#ch-ctx').onclick = scopeSheet;
  $$('[data-sg]', v).forEach(b => b.onclick = () => {
    const idx = +b.dataset.sg, q = SUGGEST[idx][1];
    if (idx === 2) {
      if (Platform.aiConfigurable && !AI.ok && !cmp.ta.value.trim()) cmp.set(q);
      aiSend(q);
    }
    else cmp.set(q);
  });
  $('#ch-down').onclick = () => scrollTo({ top: document.documentElement.scrollHeight, behavior: Motion.scroll() });
  lastKbOff = -1;
  drawMsgs(true); sync(); kbFix();
  v._sync = sync;
}
/* 选择对话范围：点课程切换选中，点「全部课程」清空选择；同时展示当前可用的资料知识库 */
function scopeSheet() {
  let ids = ctxIds(Chat.get()?.ctx ?? lsGet('chatctx'));
  const s = sheet('对话范围与知识库', '<div style="display:flex;flex-direction:column;gap:12px"><div class="menu" id="sc-list"></div><div id="sc-kb"></div></div>');
  const box = $('#sc-list', s.body), kbBox = $('#sc-kb', s.body);
  const draw = () => {
    box.innerHTML = [['', 'layers', '全部课程', !ids.length], ...shownCourses().map(x => [x.id, 'book', x.title, ids.includes(x.id)])]
      .map(([id, icon, label, on]) => `<button data-id="${id}" class="${on ? 'cur' : ''}" aria-pressed="${on}">${ico(icon)}<span class="grow">${esc(label)}</span>${on ? ico('check', 'mck') : ''}</button>`).join('');
    const kb = kbSummary(ids);
    kbBox.innerHTML = `<div class="menu"><button data-go-mat>${ico('folder')}<span class="grow">资料知识库<small>${kb.inScope ? `已接入 ${kb.inScope} 份可检索资料，提问时自动参考` : '导入 PDF / Word / 笔记后，AI 可直接检索作答'}</small></span>${ico('chev', 'chev')}</button></div>`;
    $('[data-go-mat]', kbBox).onclick = () => { s.close(); go('materials'); };
  };
  box.onclick = e => {
    const b = e.target.closest('[data-id]'); if (!b) return; const id = b.dataset.id;
    ids = !id ? [] : ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
    setCtx(ids); Motion.haptic(); draw();
  };
  draw();
}
/* 只更新范围按钮上的文字，不重画页面（以免清掉输入框里没发出的内容） */
function setCtx(ids) { lsSet('chatctx', ids); const c = Chat.get(); if (c) { c.ctx = ids; Chat.save(); } const sp = $('#ch-ctx span'); if (sp) sp.textContent = ctxLabel(ids); }
function bindMsgActions(root, c) {
  $$('[data-allow]', root).forEach(b => b.onclick = () => Chat.resolvers.get(b.dataset.allow)?.(true));
  $$('[data-deny]', root).forEach(b => b.onclick = () => Chat.resolvers.get(b.dataset.deny)?.(false));
  $$('[data-copy]', root).forEach(b => b.onclick = () => copyText(c.msgs[+b.dataset.copy].text, '已复制'));
  $$('[data-askrec]', root).forEach(b => b.onclick = () => askMenu(b.dataset.askrec, () => drawMsgs()));
  $$('[data-tocard]', root).forEach(b => b.onclick = () => { const txt = c.msgs[+b.dataset.tocard].text; pickSection('存到哪一节？', sid => { const sec = SECS.get(sid), s = sheet('存为卡片 · ' + sec.title, `<div id="cc-out"></div>`); showGenerated($('#cc-out', s.body), parseSectionDSL(txt, sec, 'a'), sec, false, s); }); });
  $$('[data-regen]', root).forEach(b => b.addEventListener('click', () => { const lastU = [...c.msgs].reverse().find(m => m.role === 'user'); if (!lastU || Chat.busy) return; if (lastU.att?.length && !lastU._att) return toast('原来的附件没有保存在本机，请重新附上后再发送'); c.msgs.splice(c.msgs.lastIndexOf(lastU)); aiSend(lastU.text, lastU._att || [], { ask: lastU.ask }); }));
  $$('[data-ai-cfg]', root).forEach(b => b.addEventListener('click', () => openAiSettings(true)));
  $$('[data-mb]', root).forEach(b => b.onclick = () => { const [i, k] = b.dataset.mb.split(':').map(Number), bt = c.msgs[i].buttons[k];
    if (bt.type === 'open_course') { if (COURSES.has(bt.cid)) go('course', { id: bt.cid }); } else if (bt.type === 'open_section') go('section', { id: bt.sid }); else if (bt.type === 'generate') genSheet({ sid: bt.sid }); else if (bt.type === 'wrong_book') go('wrongbook'); else if (bt.type === 'practice') go('session', { kind: 'items', ids: (bt.ids || []).filter(id => ITEMS.has(id)), lab: '补弱' }); else if (bt.type === 'insight') go('review', { tab: 'status', ...(bt.cid ? { course: bt.cid } : {}) }, { tab: true }); else openReview('review', bt.cid ? { course: bt.cid } : {}); });
}
function drawMsgs(toBottom) {
  const box = $('#cm'); if (!box) return; const c = Chat.get();
  if (!c || !c.msgs.length) return;
  const near = innerHeight + scrollY > document.documentElement.scrollHeight - 200;
  const was = box.classList.contains('blank') ? 0 : +box.dataset.n || 0;
  // 流式输出同一条回复时，只原地替换最后一条消息，避免每帧整段对话重建 DOM
  const lastI = c.msgs.length - 1, lastM = c.msgs[lastI];
  if (was === c.msgs.length && lastM?.role === 'assistant' && lastM.streaming && box.lastElementChild?.classList.contains('am')) {
    const el = h(msgHTML(lastM, lastI, true));
    box.lastElementChild.replaceWith(el);
    bindMsgActions(el, c);
    if (toBottom || near) requestAnimationFrame(() => scrollTo(0, document.documentElement.scrollHeight));
    return;
  }
  box.classList.remove('blank');
  box.innerHTML = c.msgs.map((m, i) => msgHTML(m, i, i === lastI)).join('');
  if (c.msgs.length > was && (was || Chat.busy)) { const ms = [...box.children].slice(was); ms.forEach((m, i) => Motion.anim(m, m.classList.contains('ug') ? [{ opacity: 0, transform: 'translateY(14px) scale(.96)' }, { opacity: 1, transform: 'none' }] : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: i * 90, easing: Motion.OUT, fill: 'backwards' })); }
  box.dataset.n = c.msgs.length;
  bindMsgActions(box, c);
  if (toBottom || near) requestAnimationFrame(() => scrollTo(0, document.documentElement.scrollHeight));
}
let lastKbOff = -1, downRaf = 0;
function kbFix() {
  const cmp = $('#cmp'); if (!cmp || !window.visualViewport) return;
  const vv = visualViewport, off = Math.max(0, innerHeight - vv.height - vv.offsetTop);
  if (off === lastKbOff) return;
  lastKbOff = off; cmp.style.bottom = off + 'px';
}
window.visualViewport?.addEventListener('resize', kbFix); window.visualViewport?.addEventListener('scroll', kbFix);
const syncDown = () => {
  if (downRaf || Nav.stack[Nav.stack.length - 1]?.view !== 'ai') return;
  downRaf = requestAnimationFrame(() => {
    downRaf = 0;
    const b = $('#ch-down'); if (b) b.hidden = !!$('#cm.blank') || innerHeight + scrollY > document.documentElement.scrollHeight - 240;
  });
};
addEventListener('scroll', syncDown, { passive: true });
