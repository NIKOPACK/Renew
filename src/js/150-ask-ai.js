/* ============ 学习时问 AI、个人笔记、翻页与快捷键（v6） ============ */
/* 持久化卡片问答记录（按卡片 id 保留最近 30 张，刷新不丢失） */
const AskMem = {
  data: lsGet('askmem') || {},
  get(id) { return this.data[id] ||= []; },
  save() {
    const ks = Object.keys(this.data).filter(k => this.data[k]?.length);
    while (ks.length > 30) delete this.data[ks.shift()];
    const out = {};
    for (const k of ks) out[k] = this.data[k].slice(-20).map(({ blobs, ...t }) => t);
    lsSet('askmem', out);
  }
};
/* 把 AI 回复转为可保存的卡片：已是 DSL 直接解析；含「答案：」拆成练习题；否则转为知识点卡 */
function replyToCards(text, it, sid) {
  const src = String(text || '').trim();
  if (/^::\s*(kp|choice|multi|tf|qa|cloze|think|note)\b/m.test(src)) return parseDSL(src, sid, 'a');
  const m = src.match(/^([\s\S]+?)\n+(?:\*\*|###?\s*)?答案[：:]\s*([\s\S]+)$/);
  if (m) {
    const q = m[1].replace(/^\s*(?:\*\*)?(?:类似题|练习题|题目)[：:\s]*(\*\*)?\s*/i, '').trim();
    const rest = m[2].trim(), lines = rest.split('\n');
    const optM = q.match(/^[A-F][.．、]\s*.+$/gm);
    const ansL = lines[0].replace(/[*`。\s]/g, '').match(/^([A-F]+)(?:[，,；;（(]|$)/i);
    if (optM && optM.length >= 2 && ansL) {
      const dsl = `::choice\n${q}\n= ${ansL[1].toUpperCase()}\n?? ${rest}`;
      const r = parseDSL(dsl, sid, 'a'); if (r.items.length) return r;
    }
    const id = `${sid}-a${Date.now().toString(36)}`;
    return { items: [{ id, t: 'qa', q, a: lines[0].trim(), ...(lines.length > 1 ? { x: lines.slice(1).join('\n').trim() } : {}) }], errors: [] };
  }
  const title = (it?.title ? it.title + ' · 补充' : plain(src).slice(0, 16)) || '学习补充';
  const id = `${sid}-a${Date.now().toString(36)}`;
  const short = src.length <= 220;
  return { items: [{ id, t: 'kp', title, q: short ? src : plain(src).slice(0, 120) + '…', ...(short ? {} : { d: src }) }], errors: [] };
}
function saveReplyAsCard(text, it) {
  const sec = SECS.get(it.sec); if (!sec) return;
  const s = sheet('转成卡片 · ' + sec.title, `<div id="rc-out"></div>`);
  showGenerated($('#rc-out', s.body), replyToCards(text, it, sec.id), sec, false, s);
}
function promoteToChat(it, turns, sh) {
  const sec = SECS.get(it.sec), c = COURSES.get(it.course);
  const id = newId('c'), title = (it.title || plain(it.q) || '卡片讨论').slice(0, 18);
  const intro = `我正在学习「${c.title} · ${sec.title}」的这张卡片：\n\n${itemToDSL(it)}`;
  const msgs = turns.length
    ? [{ role: 'user', text: intro }, ...turns.map(t => t.role === 'user' ? { role: 'user', text: t.label || t.content, ...(t.att?.length ? { att: t.att } : {}) } : { role: 'assistant', parts: [], text: t.content })]
    : [{ role: 'user', text: intro }, { role: 'assistant', parts: [], text: '已加载这张卡片，可以继续追问原理、出练习题，或让我结合你的学习记录一起分析。' }];
  Chat.list.unshift({ id, title, t: Date.now(), msgs, ctx: [it.course] });
  Chat.cur = id; Chat.save();
  sh.close(); Detail.cur?.(true);
  go('ai', {}, { tab: true });
}
function askAI(it, p) {
  const c = COURSES.get(it.course), sec = SECS.get(it.sec), q = isQ(it);
  const turns = AskMem.get(it.id);
  const wrong = p && p.auto === false;
  const picked = p && p.phase === 'back' && q ? (it.t === 'tf' && p.pick != null ? (p.pick ? '对' : '错') : p.picks?.size ? [...p.picks].map(i => String.fromCharCode(65 + i)).join('') : '') : '';
  const ctx = `你是耐心的「${c.title}」学习助手，学生正在学习小节「${sec.title}」的这张卡片（格式：::类型 标题；--- 后是详解；A./B. 是选项；"= " 后是答案；">>" 是步骤提示；"??" 后是解答）：\n\n${itemToDSL(it)}\n${picked ? `\n学生选了：${picked}（${wrong ? '答错了' : '答对了'}）\n` : ''}${S().notes?.[it.id] ? `\n学生自己的笔记：${S().notes[it.id]}\n` : ''}\n请只围绕这张卡片和相关学习内容作答（拒绝无关闲聊或代写）：中文，直接讲重点，一般 300 字以内，Markdown，公式用 $...$，不要重复卡片原文。若提供了资料知识库片段，优先参考并注明来源。能用图说明的先画图，文字只补充图里没有的。\n${VIZ_SPEC}`;
  const chips = [
    wrong && ['我错在哪', '我答错了，帮我分析错在哪里，正确的思路是什么。'],
    ['讲透它', '把这张卡片的核心概念讲透，说清楚为什么。'],
    q && ['为什么是这个答案', '详细讲讲为什么是这个答案，其他选项或想法错在哪里。'],
    ['举个例子', '用一个具体的例子帮我理解。'],
    ['记忆方法', '给我一个好记的口诀或记忆方法。'],
    ['出道类似题', '出一道类似的题考我，题目在前，答案和解析放在最后，以"答案："开头。']
  ].filter(Boolean);
  const ui = aiChatSheet({ title: '问 AI', ids: ['ak-in', 'ak-go'], placeholder: '继续问…', turns, chips, kbCourse: it.course, kbSeed: plain(it.title || it.q).slice(0, 60), sys: () => ctx, onSave: () => AskMem.save(), onAsk: (t, label, att, replyTurn) => {
    const cardRec = askFromCard(it, t, label, att, wrong);
    if (typeof BgAgent !== 'undefined' && (!label || (Array.isArray(att) && att.length > 0))) {
      const priorTurns = turns.length > 2
        ? turns.slice(-4, -2).map(x => `${x.role === 'user' ? '学生' : '助手'}：${String(x.content || '').slice(0, 180)}`).join('\n')
        : '';
      const kpList = it.t === 'kp'
        ? [it.id]
        : (typeof questionKps === 'function' ? questionKps(it).all.map(k => k.id) : kpsOf(it));
      BgAgent.enqueue({
        type: 'record_qa',
        askId: cardRec?.id || '',
        secId: it.sec,
        question: t,
        answer: replyTurn?.content || '',
        prevContext: priorTurns,
        courseIds: [it.course],
        kpIds: kpList,
        att,
        t: cardRec?.t || Date.now(),
      });
    }
  },
    head: `<div class="askctx"><span class="ptype ${q ? 'q' : ''}">${TYPE_LABEL[it.t]}</span><span class="grow">${esc(plain(it.title || it.q).slice(0, 40))}</span><button class="askpro" data-promote aria-label="在 AI 页继续">${ico('grow')}<span>全屏</span></button></div>`,
    actions: [
      { icon: 'edit', label: '存为笔记', run: (t, x) => { const n = S().notes ||= {}; n[it.id] = n[it.id] ? n[it.id] + '\n\n' + t.trim() : t.trim(); saveState(); if (p) rerender(p); x.btn.innerHTML = ico('check') + '已存笔记'; x.btn.disabled = true; } },
      { icon: 'bulb', label: q ? '加入详细解答' : '加入详细学习', run: (t, x) => { const k = isQ(it) ? 'x' : 'd', prev = (it[k] || '').trim(); patchItem(it, { [k]: prev ? prev + '\n\n' + t.trim() : t.trim() }); if (p) rerender(p); if (Detail.cur && Detail.el) $('.dtl-md', Detail.el).innerHTML = md(it[k]); x.btn.innerHTML = ico('check') + (q ? '已加解答' : '已加详细学习'); x.btn.disabled = true; toast(q ? '已加入详细解答' : '已加入详细学习'); } },
      { icon: 'layers', label: '转成卡片', run: t => saveReplyAsCard(t, it) }
    ] });
  $('[data-promote]', ui.sheet.body)?.addEventListener('click', () => promoteToChat(it, turns, ui.sheet));
}
/* 弹层里的 AI 对话（问 AI、帮我写共用）：消息 + 快捷问题 + 输入框（可带图片、视频、文件、链接）
   sys() 是放在最前面的背景说明；actions 显示在每条回复下面：{ icon, label, close?, run(text, { btn, turns }) } */
/** @param {{ title: string, head?: string, sys: any, chips?: any[], chipsOnce?: boolean, placeholder?: string, ids?: string[], turns?: any[], actions?: any[], onSave?: Function, onAsk?: Function, kbCourse?: string, kbSeed?: string }} o */
function aiChatSheet({ title, head = '', sys, chips = [], chipsOnce = false, placeholder, ids, turns = [], actions = [], onSave, onAsk, kbCourse, kbSeed }) {
  const body = h(`<div class="aichat">${head}<div class="chat"></div><div class="chips qk">${chips.map(([l], i) => `<button class="chip" data-q="${i}">${esc(l)}</button>`).join('')}</div></div>`);
  const box = $('.chat', body), qk = $('.qk', body);
  let ctl = null;
  const cmp = Composer({ placeholder, ids, busy: () => !!ctl, onStop: () => ctl?.abort(), onSend: ({ text, att }) => send(text, att) });
  body.append(cmp.el);
  const s = sheet(title, body); s.onclose = () => ctl?.abort();
  const draw = () => {
    box.innerHTML = turns.map((t, i) => {
      if (t.role === 'user') return userBubble(t);
      const errCfg = t.err && ['auth', 'no_key', 'no_model', 'bad_base', 'network', 'quota'].includes(t.err.code);
      const errCode = t.err ? (t.err.status ? `HTTP ${t.err.status}` : `代码 ${t.err.code}`) : '';
      const errBox = t.err ? `<div class="am-err" role="alert"><div class="am-err-h">${ico('alert')}<span class="grow">${esc(t.err.msg)}</span><span class="am-err-code">${esc(errCode)}</span></div><div class="am-err-acts">${i === turns.length - 1 ? `<button class="btn sm pri" data-retry="${i}">${ico('sync')}重试</button>` : ''}${errCfg && Platform.aiConfigurable ? `<button class="btn sm soft" data-ai-cfg>${ico('gear')}去配置 AI 服务</button>` : ''}</div></div>` : '';
      const acts = t.content ? `<div class="acts2">${actions.map((a, k) => `<button data-a="${k}" data-i="${i}">${ico(a.icon)}${esc(a.label)}</button>`).join('')}<button data-copy="${i}">${ico('file')}复制</button></div>` : '';
      return `<div class="am">${t.content ? `<div class="md">${md(t.content)}</div>` : ''}${errBox}${acts}</div>`;
    }).join('');
    qk.style.display = !chips.length || (chipsOnce && turns.length > 0) ? 'none' : '';
  };
  box.onclick = e => {
    const b = e.target.closest('[data-a],[data-copy],[data-retry],[data-ai-cfg]'); if (!b) return;
    if (b.hasAttribute('data-ai-cfg')) { openAiSettings(true); return; }
    if (b.dataset.retry != null) {
      const idx = +b.dataset.retry, u = turns[idx - 1];
      if (!u || u.role !== 'user' || ctl) return;
      turns.splice(idx - 1);
      send(u.content, [], u.label);
      return;
    }
    if (b.dataset.copy) return copyText(turns[+b.dataset.copy].content, '已复制');
    const a = actions[+b.dataset.a]; if (a.close) s.close(); a.run(turns[+b.dataset.i].content, { btn: b, turns });
  };
  const send = async (text, att = [], label) => {
    if (ctl || (!text.trim() && !att.length)) return;
    const guard = typeof AgentGuard !== 'undefined' ? AgentGuard.check(text, Date.now(), { hasAtt: att.length > 0, fresh: turns.length === 0 }) : { ok: true };
    if (!guard.ok) { toast(guard.msg); return; }
    if (!AI.ready) await AI.init();
    const prob = !AI.ok ? (aiConfigProblem(AI_CFG) || { code: 'no_key', msg: Platform.aiNeed }) : aiConfigProblem(AI.fn?.cfg);
    if (prob) { if (Platform.aiConfigurable) { AI.require(); return; } copyText(sys() + '\n\n' + text, AI.need + '。已复制问题，可以粘贴到任意 AI'); return; }
    if (typeof AgentGuard !== 'undefined') AgentGuard.record();
    const pay = attPayload(att);
    turns.push({ role: 'user', content: text.trim() || '请看附件', label, att: attMeta(att), ctx: pay.text, blobs: att.filter(a => a.k === 'img').map(a => a.blob) }); draw();
    const bubble = h(`<div class="am"><div class="md"><div class="typing"><i></i><i></i><i></i></div></div></div>`); box.append(bubble); bubble.scrollIntoView({ block: 'end', behavior: Motion.scroll() });
    ctl = new AbortController(); cmp.sync(); let last = 0;
    try {
      let kbTxt = '';
      if (kbCourse && typeof searchMaterialsKB === 'function') {
        const kb = await searchMaterialsKB(`${kbSeed || ''} ${text}`, { courseIds: [kbCourse], limit: 2, maxTotalChars: 1100 });
        if (kb.hits.length) kbTxt = `\n\n资料知识库参考片段：\n${formatKBContext(kb.hits)}`;
      }
      const recentTurns = turns.slice(-(typeof AgentGuard !== 'undefined' ? AgentGuard.MAX_HISTORY_TURNS : 6));
      const { text: out } = await AI.fn([{ role: 'user', content: sys() + kbTxt }, ...recentTurns.map(t => ({ role: t.role, content: t.role === 'user' ? t.content + (t.ctx || '') : t.content }))],
        { signal: ctl.signal, cache: false, ...(pay.images.length ? { images: pay.images } : {}), onText: ({ text }) => { const n = Date.now(); if (n - last > 200) { last = n; $('.md', bubble).innerHTML = md(cleanAI(text)); } } });
      const replyTurn = { role: 'assistant', content: cleanAI(out) };
      turns.push(replyTurn);
      try { onAsk?.(text.trim(), label, att, replyTurn); } catch {} // 先回答，再静默记录提问与评估学情
    } catch (e) {
      if (e?.code === 'cancelled') { if (e.text) turns.push({ role: 'assistant', content: cleanAI(e.text) }); else turns.pop(); }
      else turns.push({ role: 'assistant', content: e?.text ? cleanAI(e.text) : '', err: { code: e?.code || 'error', status: e?.status || null, msg: AI.err(e) } });
    }
    ctl = null; cmp.sync(); onSave?.(); draw(); box.lastElementChild?.scrollIntoView({ block: 'start', behavior: Motion.scroll() });
  };
  qk.onclick = e => { const b = e.target.closest('[data-q]'); if (!b) return; const [l, t] = chips[+b.dataset.q]; send(t, [], l); };
  draw();
  return { sheet: s, composer: cmp, send };
}
const userBubble = t => `<div class="ug">${t.att?.length ? `<div class="uatt">${attHTML(t.att)}</div>` : ''}${t.label || t.content ? `<div class="um">${esc(t.label || t.content)}</div>` : ''}</div>`;
function noteSheet(it, p) {
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px"><textarea class="inp" id="nt-t" style="min-height:200px" placeholder="理解、易错点、口诀"></textarea><div class="acts"><button class="btn danger" id="nt-del">删除</button><button class="btn pri" id="nt-ok">保存</button></div></div>`);
  const s = sheet('我的笔记', body), ta = $('#nt-t', body); ta.value = S().notes?.[it.id] || ''; setTimeout(() => ta.focus(), 100);
  $('#nt-ok', body).onclick = () => { const n = S().notes ||= {}; const v = ta.value.trim(); if (v) n[it.id] = v; else delete n[it.id]; saveState(); s.close(); if (p) { p.noteOpen = true; rerender(p); } toast('已保存'); };
  $('#nt-del', body).onclick = () => { delete (S().notes ||= {})[it.id]; saveState(); s.close(); if (p) rerender(p); };
  return s;
}
function itemMenu(p) {
  const it = p.it, starred = !!S().stars[it.id], st = getSt(it), hasNote = !!S().notes?.[it.id];
  const kpQ = !isQ(it) ? kpQuestions(it).all : [], qK = isQ(it) ? questionKps(it).all : [];
  menuSheet(TYPE_LABEL[it.t], [
    { icon: 'spark', label: '问 AI', run: () => askAI(it, p) },
    !isQ(it) && kpQ.length && { icon: 'play', label: `关联练习（${kpQ.length} 题）`, run: () => practiceKp(it) },
    isQ(it) && qK.length && { icon: 'brain', label: `知识回想：${(qK[0].title || '知识点').slice(0, 12)}`, run: () => kpRecallSheet(qK[0], it) },
    isQ(it) && { icon: 'link', label: '关联知识点', run: () => linkKpSheet(it, p) },
    { icon: 'edit', label: hasNote ? '编辑笔记' : '写笔记', run: () => noteSheet(it, p) },
    { icon: 'star', label: starred ? '取消收藏' : '收藏', run: () => { if (starred) delete S().stars[it.id]; else S().stars[it.id] = 1; saveState(); toast(starred ? '已取消收藏' : '已收藏'); } },
    st && st.lapses && !st.cl && { icon: 'check', label: '移出错题本', run: () => { st.cl = 1; saveSrs(it.course); toast('已移出错题本'); } },
    st && st.lapses && !st.cl && isQ(it) && AI.ok && { icon: 'repeat', label: '变式练习', run: () => variantSheet([it.id]) },
    st && { icon: 'chart', label: '掌握分析', run: () => itemDiagSheet(it) },
    { icon: 'pen', label: '编辑', run: () => itemEditSheet({ it, p }) },
    { icon: 'wand', label: '内容有误', run: () => fixItem(p) },
    { icon: 'list', label: '打开所在小节', run: () => go('section', { id: it.sec }) },
    { icon: it.builtin ? 'eyeoff' : 'trash', label: it.builtin ? '不再显示' : '删除', cls: 'danger', run: () => { removeItem(it); const card = $(`[data-pk="${p.pk}"]`); if (card) Motion.collapse(card, () => card.remove(), 260); toast(it.builtin ? '已隐藏' : '已删除'); } }
  ]);
}
function sbarH() { return $('.sfbar') ? 62 : 12; }
function advance(p) {
  const el = $(`[data-pk="${p.pk}"]`), nx = el?.nextElementSibling; if (!nx) return;
  setTimeout(() => {
    scrollTo({ top: nx.getBoundingClientRect().top + scrollY - sbarH(), behavior: Motion.ok() ? 'smooth' : 'auto' });
  }, 220);
}
function currentPost() {
  const top = sbarH() + 20;
  for (const el of $$('#feed > [data-pk]')) { const r = el.getBoundingClientRect(); if (r.bottom > top + 40) return el; }
  return null;
}
addEventListener('keydown', e => {
  const vw = Nav.stack[Nav.stack.length - 1]?.view;
  if ((vw !== 'session' && vw !== 'today') || $('.sheet-wrap') || Detail.cur || VizView.cur || e.metaKey || e.ctrlKey || e.altKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  // 用键盘（Tab）移到按钮、链接上时，回车和空格交给它自己（打开菜单、切换底栏等），不当作卡片快捷键；鼠标用户照旧当快捷键（见 InputMode）
  if ((e.key === 'Enter' || e.key === ' ') && !InputMode.mouse && document.activeElement?.matches('button, a[href], summary, [role="button"]')) {
    if (document.activeElement instanceof HTMLElement && document.activeElement.matches('[role="button"][data-act]')) { e.preventDefault(); document.activeElement.click(); }
    return;
  }
  const el = currentPost(); if (!el) return; const p = Feed.posts.get(el.dataset.pk); if (!p) return;
  const k = e.key.toLowerCase(), click = sel => { const b = $(sel, el); if (b && !b.disabled) { b.click(); return true; } return false; };
  if (k === ' ' || k === 'enter') { e.preventDefault(); if (!click('[data-act="reveal"]') && !click('[data-act="submit"]')) { if (p.g != null) advance(p); } }
  else if (/^[1-4]$/.test(k)) { e.preventDefault(); click(`[data-act="rate"][data-g="${k}"], .rate[data-g="${k}"]`); }
  else if (/^[a-f]$/.test(k)) { if (click(`[data-act="opt"][data-i="${k.charCodeAt(0) - 97}"]`)) e.preventDefault(); else if (k === 'a' && p.it.t === 'tf') click('[data-act="tf"][data-v="true"]'); else if (k === 'b' && p.it.t === 'tf') click('[data-act="tf"][data-v="false"]'); }
  else if (k === 'i') { e.preventDefault(); askAI(p.it, p); }
  else if (k === 'h') { e.preventDefault(); click('[data-act="step"]'); }
  else if (k === 'arrowright' || k === 'l') { if (click('[data-act="detail"]')) e.preventDefault(); }
});
