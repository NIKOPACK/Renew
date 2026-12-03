/* ============ 提问记录：你问 AI 的问题自动记下来，作为学情分析的一类证据 ============ */
/* 主动问的地方往往就是薄弱处。但「问过」和「答错」是两种证据：不改掌握度的数值，单独作为「常问」信号，
   显示在学情页、错题本、补弱选题和 AI 报告里。
   ask/<YYYY-MM>：{ a: [记录] }。字段：
   id · t 时间 · src 来源（card 卡片上问 AI / chat AI 对话）· q 问题原文 · img 带图片
   card 关联卡片 · c 课程 · s 小节 · kps 知识点 · kind 类型 · topic 话题 · conf 不懂的点
   prob 问题里的题目 { stem, options, answer } · by 归类方式（card 确定 / ai 判断 / me 手改）· cid 对话 id
   item 已存成练习卡的卡片 id · off 你标记为不算 */
const ASK_KIND = { concept: ['概念', 'bulb'], problem: ['解题', 'pen'], wrong: ['错题', 'alert'], compare: ['辨析', 'listck'], memory: ['记忆', 'hourglass'], practice: ['要题', 'repeat'] };
const ASK_WEIGHT = { memory: .5, practice: .3 }; // 要记忆方法、要类似题，不太说明不懂
const ASK_CHIP = { '我错在哪': 'wrong', '讲透它': 'concept', '为什么是这个答案': 'concept', '举个例子': 'concept', '记忆方法': 'memory', '出道类似题': 'practice' };
const Ask = { list: null, ver: 0 };
const askOn = () => P().askLog !== false;
function askAll() {
  if (Ask.list) return Ask.list;
  const l = []; for (const k of Store.keys('ask/').sort()) for (const r of Store.get(k)?.a || []) if (r && r.t) l.push(r);
  return Ask.list = l.sort((a, b) => a.t - b.t);
}
function askAdd(rec) { const p = 'ask/' + dayKey(rec.t).slice(0, 7), d = Store.get(p) || { a: [] }; d.a.push(rec); Store.put(p, d); if (Ask.list) Ask.list.push(rec); Ask.ver++; return rec; }
function askSave(rec) { const p = 'ask/' + dayKey(rec.t).slice(0, 7), d = Store.get(p); if (d) Store.put(p, d); Ask.ver++; }
const askLive = () => askAll().filter(r => !r.off);

/* 卡片上问 AI：卡片、小节、知识点都是确定的，不需要模型判断 */
function askFromCard(it, text, label, att, wrong) {
  if (!askOn() || !it) return null;
  const kind = wrong && (!label || label === '我错在哪') ? 'wrong' : ASK_CHIP[label] || 'concept';
  const prev = askAll().findLast(r => r.card === it.id && r.src === 'card' && Date.now() - r.t < 10 * 60e3); // 同一张卡 10 分钟内连续追问算一次，取最能说明问题的类型
  if (prev) { if ((ASK_WEIGHT[kind] ?? 1) > (ASK_WEIGHT[prev.kind] ?? 1)) prev.kind = kind; prev.q = (prev.q + '\n' + String(text || '')).slice(0, 600); askSave(prev); return prev; }
  return askAdd({ id: newId('q'), t: Date.now(), src: 'card', q: String(text || '').slice(0, 600), img: att?.some(a => a.k === 'img') ? 1 : 0, card: it.id, c: it.course, s: it.sec, kps: it.t === 'kp' ? [it.id] : kpsOf(it), kind, topic: plain(it.title || it.q).slice(0, 20), by: 'card' });
}

/* AI 对话：后台让分析模型判断是否在问学习内容、归到哪一节（只能从已有小节里选）、哪里不懂 */
const bigrams = s => { const t = String(s || '').replace(/\s+/g, ''), out = new Set(); for (let i = 0; i + 2 <= t.length; i++) out.add(t.slice(i, i + 2)); return out; };
function askCandidates(text, ctx) {
  const all = shownCourses().flatMap(c => courseSecs(c).map(s => ({ s, c, line: `${s.id} | ${c.title} | ${CHAPS.get(s.chap).title} · ${s.title}${s.points?.length ? '（' + s.points.slice(0, 4).join('、') + '）' : ''}` })));
  if (all.length <= 160) return all;
  const q = bigrams(text), score = x => { let n = x.c.id === ctx ? 3 : 0; for (const b of bigrams(x.line)) if (q.has(b)) n++; return n; };
  return all.map(x => [score(x), x]).sort((a, b) => b[0] - a[0]).slice(0, 120).map(x => x[1]);
}
function askPrompt(text, cands, hasImg) {
  return `学生在学习 App 里问了 AI 一个问题。请判断它是不是在问学习内容（知识点、题目），并归到课程小节。
- 问 App 怎么用、学习计划、进度、闲聊，study 为 false。
- kind：concept 问概念或原理；problem 求解一道题；wrong 问自己为什么做错；compare 辨析两个概念；memory 要记忆方法；practice 要题练习。
- sec 只能从下面的列表里选一个 id，没有明显对应的留空，不要硬选。
- confusion 用不超过 30 字写出学生具体哪里不懂，看不出就留空。
- 问题里${hasImg ? '（包括图片里）' : ''}有完整的题目时，prob 写出题干、选项和题目上给出的答案（没给就留空，不要自己解），否则为 null。
只输出 JSON：{"study":true,"kind":"concept","topic":"不超过 20 字","confusion":"","sec":"","prob":null}

小节列表：
${cands.map(x => x.line).join('\n')}

学生的问题：${String(text || '').slice(0, 2000) || '（见图片）'}`;
}
async function askFromChat(chat, um, text, att) {
  if (!askOn() || !AI.A) return;
  const imgs = attPayload(att).images, { fn } = AI.pick(imgs.length > 0); if (!fn) return;
  const extra = attPayload(att).text.slice(0, 3000), cands = askCandidates(text + extra, chat.ctx);
  try {
    const j = await fn.json(askPrompt(text + extra, cands, imgs.length > 0), { cache: false, ...(imgs.length ? { images: imgs } : {}) });
    if (!j || j.study === false) { um.ask = { no: 1 }; return; }
    const sec = cands.some(x => x.s.id === j.sec) ? SECS.get(j.sec) : null, kind = ASK_KIND[j.kind] ? j.kind : 'concept';
    const kps = sec && secKps(sec).length === 1 ? [secKps(sec)[0].id] : [];
    const prob = j.prob && strv(j.prob.stem) ? { stem: strv(j.prob.stem).slice(0, 1500), options: (Array.isArray(j.prob.options) ? j.prob.options : []).map(strv).filter(Boolean).slice(0, 6), answer: strv(j.prob.answer).slice(0, 200) } : null;
    const rec = askAdd({ id: newId('q'), t: um.t || Date.now(), src: 'chat', q: String(text || '').slice(0, 600), img: imgs.length ? 1 : 0, c: sec?.course || chat.ctx || '', s: sec?.id || '', kps, kind, topic: strv(j.topic).slice(0, 20), conf: strv(j.confusion).slice(0, 40), ...(prob ? { prob } : {}), by: 'ai', cid: chat.id });
    um.ask = { rid: rec.id };
  } catch { /* 分类失败不影响对话 */ }
  finally { Chat.save(); if (Nav.stack[Nav.stack.length - 1]?.view === 'ai' && Chat.cur === chat.id) drawMsgs(); }
}
const askById = id => askAll().find(r => r.id === id);
/* 对话里用户消息下方的小标签：显示归到了哪一节，点开可以改或标记为不算 */
function askChip(m, i) {
  const r = m.ask?.rid && askById(m.ask.rid); if (!r) return '';
  const sec = SECS.get(r.s), k = ASK_KIND[r.kind] || ASK_KIND.concept;
  return `<button class="askrec ${r.off ? 'off' : ''}" data-askrec="${r.id}">${ico(k[1])}${r.off ? '不计入' : esc(sec ? sec.title : '未归类')}</button>`;
}
function askMenu(id, after) {
  const r = askById(id); if (!r) return;
  menuSheet(r.topic || '提问', [
    { icon: 'list', label: '改到其他小节', run: () => askPickSec(r, after) },
    r.prob && !r.item && { icon: 'plus', label: '加入练习', run: () => askToCard(r).then(after) },
    { icon: r.off ? 'check' : 'eyeoff', label: r.off ? '计入学情' : '不计入学情', run: () => { r.off = r.off ? undefined : 1; askSave(r); after?.(); } }
  ]);
}
function askPickSec(r, after) {
  const cs = shownCourses(), body = h(`<div style="display:flex;flex-direction:column;gap:12px"><select class="inp" id="ap-s">${cs.map(c => `<optgroup label="${esc(c.title)}">${courseSecs(c).map(s => `<option value="${s.id}" ${s.id === r.s ? 'selected' : ''}>${esc(CHAPS.get(s.chap).title)} · ${esc(s.title)}</option>`).join('')}</optgroup>`).join('')}</select><button class="btn pri" id="ap-ok">${ico('check')}确定</button></div>`);
  const s = sheet('归到小节', body);
  $('#ap-ok', body).onclick = () => { const sec = SECS.get($('#ap-s', body).value); if (sec) { r.s = sec.id; r.c = sec.course; r.kps = secKps(sec).length === 1 ? [secKps(sec)[0].id] : []; r.by = 'me'; askSave(r); } s.close(); after?.(); };
}
/* 问题里的题目存成练习卡：有给定答案就用，没有就盲解 3 次、至少 2 次一致才填答案 */
async function askToCard(r) {
  if (!r.prob) return; const sec = SECS.get(r.s) || courseSecs(capCourse('_new'))[0];
  const p = r.prob, opt = p.options.length >= 2, t = opt ? 'choice' : 'qa';
  let key = ansKey(t, p.answer), x = '', unsure = false;
  if (!key) {
    if (!AI.requireA()) return;
    toast('AI 正在解这道题…');
    try { const s = await solveBlind({ t, q: p.stem, o: opt ? p.options : undefined }, 3); if (s.agree >= 2) { key = s.key; x = s.x; } else unsure = true; }
    catch (e) { toast(AI.err(e)); return; } // 出错不存，可以再试
  }
  /** @type {Record<string, any>} 卡片：下面再补 id、来源等字段 */
  const it = opt && key ? { t: key.includes(',') ? 'multi' : 'choice', q: p.stem, o: p.options, a: key.includes(',') ? key.split(',').map(Number) : +key } : { t: 'qa', q: p.stem + (opt ? '\n\n' + p.options.map((o, j) => `${String.fromCharCode(65 + j)}. ${o}`).join('\n') : ''), a: key ? (key.startsWith('n:') ? key.slice(2) : p.answer || '') : '答案待确认', ...(key ? {} : { unk: 1 }) };
  Object.assign(it, { id: `${sec.id}-q${Date.now().toString(36)}`, pr: 1, src: 'ask', ...(x ? { x } : {}), ...(r.kps?.length ? { kps: r.kps, kpsBy: 'auto' } : {}) });
  saveItems(sec.id, [it]); r.item = it.id; if (!SECS.has(r.s)) { r.s = sec.id; r.c = sec.course; } askSave(r); logEvent('提问存为练习'); saveState(); toast(unsure ? 'AI 几次解答不一致，已加入练习，答案待确认' : '已加入练习');
}

/* ---- 统计：每节、每个知识点近 60 天被问了多少次（按时间衰减、按类型加权） ---- */
function askStats(cid) {
  if (Ask.st && Ask.st.ver === Ask.ver && Ask.st.cid === cid && Date.now() - Ask.st.at < 6e4) return Ask.st;
  const now = Date.now(), sec = new Map(), kp = new Map(), add = (m, k, r, w) => { const o = m.get(k) || { w: 0, n: 0, last: 0, kinds: {}, confs: [], ids: [] }; o.w += w; o.n++; o.last = Math.max(o.last, r.t); o.kinds[r.kind] = (o.kinds[r.kind] || 0) + 1; if (r.conf) o.confs.push(r.conf); o.ids.push(r.id); m.set(k, o); };
  let none = 0;
  for (const r of askLive()) {
    if (cid && r.c !== cid) continue; if (now - r.t > 60 * DAY) continue; if (S().hiddenCourses[r.c] || S().sec[r.s] === 'skip') continue;
    const w = Math.pow(.5, (now - r.t) / DAY / 30) * (ASK_WEIGHT[r.kind] ?? 1);
    if (!r.s || !SECS.has(r.s)) { none++; continue; }
    add(sec, r.s, r, w); for (const k of r.kps || []) if (ITEMS.has(k)) add(kp, k, r, w / (r.kps.length || 1));
  }
  return Ask.st = { ver: Ask.ver, cid, at: now, sec, kp, none };
}
/* 学情页「常问」：问得多的小节，附上掌握度，便于区分「问过已弄懂」和「问了还不会」 */
function askedRows(c) {
  const st = askStats(c.id);
  return [...st.sec.entries()].filter(([, o]) => o.n >= 1).map(([sid, o]) => ({ sec: SECS.get(sid), ...o, m: secMastery(SECS.get(sid)) })).sort((a, b) => b.w - a.w);
}
