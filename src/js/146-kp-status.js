/* ============ 知识点多元学情交互：AI 交流评估、上传作业与线下练习登记 ============ */

const KP_EXT_SOURCES = ['课后作业', '试卷模考', '教辅刷题', '课堂随测'];

/**
 * 解析 AI 回复末尾的结构化学情评估标签：
 * 形如 [学情评估：熟练 | 核心概念清晰] 或 【学情评估：基本掌握 | 能复述规律但公式边界不熟】
 * @param {string} text
 * @returns {{ level: 'high'|'mid'|'low'|null, levelLabel: string, note: string, cleanText: string }}
 */
function parseAiKpAssessment(text) {
  const raw = String(text || '');
  const re = /(?:\n|\s)*[\[【]\s*学情评估\s*[：:]\s*(熟练|已掌握|掌握扎实|基本掌握|巩固中|一般|薄弱|待加强|未掌握)\s*(?:[|｜·，,—\-]\s*([^\]】\n]{1,80}))?\s*[\]】]\s*$/;
  const m = raw.match(re);
  if (!m) return { level: null, levelLabel: '', note: '', cleanText: raw.trim() };
  const word = m[1];
  /** @type {'high'|'mid'|'low'} */
  const level = (word === '熟练' || word === '已掌握' || word === '掌握扎实')
    ? 'high'
    : (word === '薄弱' || word === '待加强' || word === '未掌握')
      ? 'low'
      : 'mid';
  const levelLabel = KP_LEVEL_LABEL[level] || word;
  const note = String(m[2] || '').trim().slice(0, 72);
  const body = raw.slice(0, m.index).trim();
  const tail = `\n\n**学情评估：${levelLabel}**${note ? ` — ${note}` : ''}`;
  return {
    level,
    levelLabel,
    note,
    cleanText: (body ? body + tail : tail.trim()),
  };
}

/**
 * 知识点 AI 交流评估弹层：支持文字自述、问答摸底、拍照/上传笔记或作业诊断，并自动同步学情
 * @param {any} kpIt
 * @param {{ onUpdated?: Function }} [opts]
 */
function kpAiAssessSheet(kpIt, { onUpdated } = {}) {
  if (!kpIt) return null;
  const c = COURSES.get(kpIt.course), sec = SECS.get(kpIt.sec);
  const memKey = 'assess_' + kpIt.id;
  const turns = AskMem.get(memKey);
  const liveBadgeText = () => {
    const p = kpProgress(kpIt);
    if (p.pct <= 0) return '暂未记录';
    return `${kpToneLabel(p.tone)} ${p.pct}%`;
  };
  const buildSys = () => {
    const p = kpProgress(kpIt), meta = getKpMeta(kpIt.id);
    const srcDesc = p.sources?.labels?.length ? p.sources.labels.join(' · ') : '暂无记录';
    const curDesc = p.pct > 0 ? `综合掌握 ${p.pct}%（${srcDesc}）` : '暂未记录';
    return `你是「${c?.title || '课程'}」的学情诊断与评估助手。学生正在记录或评估小节「${sec?.title || ''}」中知识点「${kpIt.title || '知识点'}」的真实掌握情况（学生的学习可能来自课堂、教材、个人笔记或线下作业，不一定在 App 内学习）。

知识点参考卡片：
${itemToDSL(kpIt)}
当前已记录学情：${curDesc}${meta?.note ? `\n历史学情备注：${meta.note}` : ''}${S().notes?.[kpIt.id] ? `\n学生卡片笔记：${S().notes[kpIt.id]}` : ''}

交互与评估规则：
1. 学生可能会用自己的话复述理解、口述线下学习与做题情况、上传手写笔记/作业照片让你诊断，或让你口头考他一个核心问题。
2. 请简洁直接回应（一般 220 字以内，使用 Markdown，公式用 $...$）：肯定正确理解，精准指出遗漏、易混点或错误；若学生让你考他一道题，先只出 1 个简短核心问题等待他回答（此时暂不下评估结论）。
3. 只要从本轮学生的复述、作答、卡点描述或上传的笔记/作业中已经能判断掌握程度，请在回复最后单独换一行附上结构化评估标签（严格使用以下格式之一）：
[学情评估：熟练 | 24字以内的客观学情小结]
[学情评估：基本掌握 | 24字以内的客观学情小结]
[学情评估：薄弱 | 24字以内的客观学情小结]`;
  };

  const chips = [
    ['复述请评估', '我用自己的话复述一下这个知识点，请你评估我的掌握程度并指出漏洞：'],
    ['传笔记诊断', '我上传了相关的笔记或作业，请帮我诊断掌握情况并记录学情。'],
    ['记录卡点', '我在课堂或资料上学过这块，但还有点迷糊，主要卡在：'],
    ['考我摸底', '请口头问我 1 个核心问题来快速摸底我对这个知识点的掌握情况。'],
  ];

  const applyManualFromAi = (level, labelTxt, replyText, btn) => {
    const parsed = parseAiKpAssessment(replyText);
    const note = parsed.note || plain(replyText).replace(/^学情评估[：:][^\n]+/, '').trim().slice(0, 48);
    recordKpStatus(kpIt, { src: 'ai', level, tag: 'AI 交流评估', note });
    const liveEl = $('[data-kpa-live]', ui.sheet.body);
    if (liveEl) liveEl.textContent = liveBadgeText();
    if (btn) { btn.innerHTML = ico('check') + '已标' + labelTxt; btn.disabled = true; }
    onUpdated?.();
    refresh();
    toast(`已记录为「${labelTxt}」`);
  };

  const ui = aiChatSheet({
    title: 'AI 交流评估',
    ids: ['kpa-in', 'kpa-go'],
    placeholder: '复述理解、说下卡点，或点左侧上传笔记/作业…',
    turns,
    chips,
    kbCourse: kpIt.course,
    kbSeed: plain(kpIt.title || kpIt.q).slice(0, 60),
    sys: buildSys,
    onSave: () => AskMem.save(),
    onAsk: (qText, label, att, replyTurn) => {
      const parsed = parseAiKpAssessment(replyTurn?.content || '');
      if (parsed.level) {
        if (replyTurn) replyTurn.content = parsed.cleanText;
        recordKpStatus(kpIt, {
          src: 'ai',
          level: parsed.level,
          tag: att?.length ? 'AI 附件诊断' : 'AI 交流评估',
          note: parsed.note || String(qText || '').slice(0, 40),
        });
        const liveEl = $('[data-kpa-live]', ui.sheet.body);
        if (liveEl) liveEl.textContent = liveBadgeText();
        onUpdated?.();
        refresh();
        toast(`AI 已同步学情：${parsed.levelLabel}`);
      } else if (typeof askFromCard === 'function') {
        askFromCard(kpIt, qText, label, att, false);
        onUpdated?.();
        refresh();
      }
    },
    head: `<div class="askctx"><span class="grow">${esc(kpIt.title || '知识点')}</span><span class="kpa-live num" data-kpa-live>${esc(liveBadgeText())}</span><button class="askpro" data-promote aria-label="在 AI 页继续">${ico('grow')}<span>全屏</span></button></div>`,
    actions: [
      { icon: 'check', label: '标为熟练', run: (t, x) => applyManualFromAi('high', '熟练', t, x.btn) },
      { icon: 'sync', label: '基本掌握', run: (t, x) => applyManualFromAi('mid', '基本掌握', t, x.btn) },
      { icon: 'alert', label: '标为薄弱', run: (t, x) => applyManualFromAi('low', '薄弱', t, x.btn) },
      { icon: 'edit', label: '存为笔记', run: (t, x) => { const n = S().notes ||= {}; n[kpIt.id] = n[kpIt.id] ? n[kpIt.id] + '\n\n' + t.trim() : t.trim(); saveState(); onUpdated?.(); x.btn.innerHTML = ico('check') + '已存笔记'; x.btn.disabled = true; toast('已存入卡片笔记'); } },
    ],
  });
  $('[data-promote]', ui.sheet.body)?.addEventListener('click', () => promoteToChat(kpIt, turns, ui.sheet));
  return ui;
}

/**
 * 上传作业 / 登记外部练习弹层：
 * 既支持拍照/PDF/文字识别外部作业题目自动关联该知识点，也支持快速登记线下作业或测验结果
 * @param {any} kpIt
 * @param {{ parentSheet?: any, onUpdated?: Function }} [opts]
 */
function kpExternalSheet(kpIt, { parentSheet = null, onUpdated } = {}) {
  if (!kpIt) return null;
  const st = { level: 'mid', tag: KP_EXT_SOURCES[0], note: '' };
  const body = h(`<div class="kpe-wrap">
    <div class="kpe-upload-box">
      <div class="kpe-sub">拍照、上传 PDF 或粘贴纸质作业与试卷，自动识别题目并同步本知识点学情</div>
      <div class="kpe-up-acts">
        <button class="btn soft block" id="kpe-cap">${ico('scan')}拍照 / PDF / 文本识别作业</button>
        <button class="link sm kpe-mat-link" id="kpe-mat">${ico('folder')}导入或查看本课参考资料</button>
      </div>
    </div>
    <div class="kpe-form">
      <div class="kpr-sec-h">快速登记线下练习 / 测验表现</div>
      <div class="seg" id="kpe-lv" role="group" aria-label="练习表现">
        <button type="button" data-lv="high" aria-pressed="false">顺利做对</button>
        <button type="button" data-lv="mid" aria-pressed="true">部分出错</button>
        <button type="button" data-lv="low" aria-pressed="false">多处卡壳</button>
      </div>
      <div class="kpr-tags" id="kpe-src" role="group" aria-label="练习来源">
        ${KP_EXT_SOURCES.map((src, i) => `<button type="button" class="kpr-tag" data-src="${esc(src)}" aria-pressed="${i === 0}">${esc(src)}</button>`).join('')}
      </div>
      <input class="inp" id="kpe-note" aria-label="外部练习备注" maxlength="120" placeholder="可选备注：如 5 题对 4 题、计算边界易错…">
      <button class="btn pri block" id="kpe-save">${ico('check')}保存外部记录</button>
    </div>
  </div>`);
  const s = sheet('上传 / 外部练习', body);
  $$('#kpe-lv button', body).forEach(b => b.onclick = () => {
    st.level = b.dataset.lv;
    $$('#kpe-lv button', body).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  $$('#kpe-src button', body).forEach(b => b.onclick = () => {
    st.tag = b.dataset.src;
    $$('#kpe-src button', body).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  $('#kpe-cap', body).onclick = () => {
    s.close();
    parentSheet?.close?.();
    captureSheet({
      course: kpIt.course,
      sec: kpIt.sec,
      kpId: kpIt.id,
      fromStatus: true,
      onSaved: () => { refresh(); kpRecordSheet(kpIt); },
    });
  };
  $('#kpe-mat', body).onclick = () => {
    s.close();
    parentSheet?.close?.();
    go('cmats', { id: kpIt.course });
  };
  $('#kpe-save', body).onclick = () => {
    st.note = $('#kpe-note', body).value.trim();
    recordKpStatus(kpIt, {
      src: 'upload',
      level: st.level,
      tag: st.tag,
      note: st.note,
      ok: st.level === 'high',
    });
    s.close();
    onUpdated?.();
    refresh();
    toast('已记录外部练习学情');
  };
  return s;
}

/**
 * 从「学习情况」页发起面向整门课的 AI 交流记学情会话
 * @param {any} course
 */
function courseAiStatusChat(course) {
  if (!course) return;
  const title = `记录学情 · ${course.title}`.slice(0, 18);
  let chat = Chat.list.find(c => c.statusCourse === course.id && c.msgs?.length <= 2);
  if (!chat) {
    chat = {
      id: newId('c'),
      title,
      t: Date.now(),
      ctx: [course.id],
      statusCourse: course.id,
      msgs: [{
        role: 'assistant',
        parts: [],
        text: `可以随时告诉我你在**《${course.title}》**课堂、教材或线下做题的真实掌握情况，也可以直接上传笔记、试卷或作业照片。\n\n例如：\n- “第一章课上讲完了，遗忘曲线很熟，但工作记忆那块还有点混”\n- “我拍了一页刚做的练习，帮我看看对应知识点掌握得怎么样并记入学情”`,
      }],
    };
    Chat.list.unshift(chat);
  } else {
    chat.t = Date.now();
    chat.ctx = [course.id];
  }
  Chat.cur = chat.id;
  Chat.save();
  go('ai', {}, { tab: true });
}
