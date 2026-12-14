/* ============ AI 功能 ============ */
async function genDetail(p) {
  const it = p.it, sec = SECS.get(it.sec), c = COURSES.get(it.course);
  const btn = $(`[data-pk="${p.pk}"] [data-act="gen-d"]`); if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>生成中…'; }
  try {
    const { text } = await AI.fn(`你是「${c.title}」的老师。为下面这个知识点写「详解」，帮助学生真正理解：讲清原理或原因，给出例子，指出易错点。300~600 字，Markdown，公式用 $...$，表格不超过 4 列。只输出详解正文。\n小节：${sec.title}\n知识点：${it.title}\n要点：\n${it.q}`, { cache: false });
    patchItem(it, { d: text.trim() }); p.open = true; rerender(p); toast('详细学习已保存');
  } catch (e) { toast(AI.err(e)); rerender(p); }
}
async function fixItem(p) {
  const it = p.it;
  if (!AI.ok) { if (await confirmBox('隐藏这张卡', '当前无法调用 AI 修正，先隐藏这张卡？之后可以在设置里恢复。', '隐藏')) { removeItem(it); $(`[data-pk="${p.pk}"]`)?.remove(); } return; }
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px"><label class="field"><span>哪里有问题？</span><textarea class="inp" id="fx-in" placeholder="哪里有误？"></textarea></label><button class="btn pri" id="fx-go">${ico('wand')}让 AI 核对并修正</button><div id="fx-out"></div></div>`);
  const s = sheet('修正内容', body);
  $('#fx-go', body).onclick = async () => {
    const out = $('#fx-out', body); out.innerHTML = '<div class="prog"><span class="spin"></span>AI 正在核对…</div>';
    try {
      const { text } = await AI.fn(`下面是学习 App 里的一张卡片，用户反馈：「${$('#fx-in', body).value.trim() || '可能有错误或不清楚'}」。请先核对内容是否正确，再输出修正后的这一张卡片，保持同样的格式（只输出卡片本身）。即使原卡没有错，也按反馈改得更清楚。\n\n${DSL_SPEC}\n\n原卡片：\n${itemToDSL(it)}`, { cache: false });
      const nc = parseDSL(text, it.sec, 'f').items[0];
      if (!nc) { out.innerHTML = `<p class="small" style="color:var(--bad)">没能解析修正结果，请再试一次。</p>`; return; }
      delete nc.id;
      out.innerHTML = `<div class="panel open"><div class="ph2">${ico('edit')}修正后</div><div class="pb md">${nc.title ? `<p><strong>${esc(nc.title)}</strong></p>` : ''}${md(nc.q)}${nc.o ? '<p>' + nc.o.map((o, i) => `${String.fromCharCode(65 + i)}. ${md(o, { inline: true })}`).join('<br>') + '</p>' : ''}${ansText(nc) ? `<p>答案：${ansText(nc)}</p>` : ''}${nc.d ? md(nc.d) : ''}${nc.x ? md(nc.x) : ''}</div></div><button class="btn pri block" id="fx-save" style="margin-top:10px">用修正版替换</button>`;
      $('#fx-save', out).onclick = () => { const keep = ['t', 'title', 'q', 'd', 'o', 'a', 'x', 'st', 'imp']; const f = {}; keep.forEach(k => { if (nc[k] !== undefined) f[k] = nc[k]; }); patchItem(it, f); s.close(); rerender(p); toast('已替换为修正版'); logEvent('AI 修正 ' + it.id); saveState(); };
    } catch (e) { out.innerHTML = `<p class="small" style="color:var(--bad)">${esc(AI.err(e))}</p>`; }
  };
}
function materialPicker(box) {
  const st = { src: MATS.size ? 'lib' : 'text', text: '', images: [], file: null, mat: [...MATS.values()].sort((a, b) => b.createdAt - a.createdAt)[0]?.id, a: 1, b: 5 };
  box.innerHTML = `<div class="field"><span>教材</span><div class="seg" id="mp-src">${MATS.size ? `<button data-s="lib" aria-pressed="true">资料库</button>` : ''}<button data-s="text" aria-pressed="${!MATS.size}">文字</button><button data-s="file" aria-pressed="false">文件</button><button data-s="img" aria-pressed="false">拍照</button><button data-s="none" aria-pressed="false">不提供</button></div></div><div id="mp-in"></div>`;
  const draw = () => {
    const el = $('#mp-in', box);
    if (st.src === 'lib') {
      const m = MATS.get(st.mat);
      el.innerHTML = `<select class="inp" id="mp-m">${[...MATS.values()].sort((a, b) => b.createdAt - a.createdAt).map(x => `<option value="${x.id}" ${x.id === st.mat ? 'selected' : ''}>${esc(x.name)}（${x.pages} ${x.kind === 'text' ? '段' : '页'}）</option>`).join('')}</select><div class="row" style="margin-top:10px"><label class="field grow"><span>从第几页</span><input class="inp" id="mp-a" inputmode="numeric" value="${st.a}"></label><label class="field grow"><span>到第几页</span><input class="inp" id="mp-b" inputmode="numeric" value="${Math.min(st.b, m?.pages || 1)}"></label></div><div class="small" style="margin-top:6px">${m?.scanned ? '扫描版 · 最多 ' + (AI.limits?.images?.maxCount || 5) + ' 页' : ''}</div>`;
      $('#mp-m', el).onchange = e => { st.mat = e.target.value; draw(); }; $('#mp-a', el).onchange = e => st.a = Math.max(1, +e.target.value || 1); $('#mp-b', el).onchange = e => st.b = Math.max(1, +e.target.value || 1);
    }
    if (st.src === 'text') { el.innerHTML = `<textarea class="inp" id="mp-t" placeholder="粘贴教材内容">${esc(st.text)}</textarea>`; $('#mp-t', el).oninput = e => st.text = e.target.value; }
    if (st.src === 'file') {
      st.file = null;
      el.innerHTML = '<input type="file" accept=".pdf,.txt,.md,text/plain,application/pdf" class="inp" id="mp-f"><div id="mp-selection"></div>';
      $('#mp-f', el).onchange = e => {
        // 更换文件后，旧的异步读取只更新已移除的预览，不能覆盖新选择。
        const region = h('<div><div id="mp-pdf"></div><div class="small" role="status" id="mp-msg"></div></div>');
        $('#mp-selection', el).replaceChildren(region);
        st.file = {};
        readFile(e.target.files[0], st.file, region);
      };
    }
    if (st.src === 'img') {
      st.images = [];
      const lim = AI.limits?.images;
      el.innerHTML = lim ? `<input type="file" accept="${lim.mediaTypes.join(',')}" multiple class="inp" id="mp-i"><div class="thumbs" id="mp-th"></div><div class="small">最多 ${lim.maxCount} 张</div>` : `<p class="small" style="margin:0">${AI.ok ? '当前模型不支持图片，请改用文字或 PDF，或在设置里换成支持图片的模型。' : esc(AI.need)}</p>`;
      const fi = $('#mp-i', el);
      if (fi) fi.onchange = e => {
        const picked = [...e.target.files];
        st.images = picked.length <= lim.maxCount ? picked : [];
        if (!st.images.length && picked.length) toast(`最多选择 ${lim.maxCount} 张，请重新选择`);
        $('#mp-th', el).replaceChildren(...st.images.map(f => {
          const img = new Image();
          img.onload = img.onerror = () => URL.revokeObjectURL(img.src);
          img.src = URL.createObjectURL(f); img.alt = ''; return img;
        }));
      };
    }
    if (st.src === 'none') el.innerHTML = '';
  };
  $$('#mp-src button', box).forEach(b => b.onclick = () => { st.src = b.dataset.s; $$('#mp-src button', box).forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
  draw();
  return async () => {
    if (st.src === 'lib') {
      const m = MATS.get(st.mat); if (!m) throw new Error('所选资料不存在');
      const a = +$('#mp-a', box).value, b = +$('#mp-b', box).value;
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > m.pages || b < a) throw new Error('请检查资料范围');
      const sl = (await matPages(m)).slice(a - 1, b);
      if (sl.length !== b - a + 1) throw new Error('本机缺少资料正文，请重新导入');
      const unit = m.kind === 'text' ? '段' : '页', source = `第 ${a}${b === a ? '' : '–' + b} ${unit}`;
      if (!sl.some(t => needsPageImage(m, t))) return { text: sl.map((t, i) => `【第${a + i}${unit}】\n${t}`).join('\n\n'), images: [], source };
      const max = AI.limits?.images?.maxCount || 0;
      if (!max || sl.length > max) throw new Error('范围内有扫描页，请先识别文字，或在资料库用支持图片的模型分批整理');
      const images = await matPageImages(m, a, b, max);
      if (images.length !== sl.length) throw new Error('扫描页读取不完整，请检查资料');
      return { text: '', images, source };
    }
    if (st.src === 'file') {
      if (!st.file?.data) throw new Error('请先读取文件内容，PDF 需提取文字或转成图片');
      return st.file.data;
    }
    if (st.src === 'img' && !st.images.length) throw new Error('请先选择图片');
    return { text: st.src === 'text' ? st.text : '', images: st.src === 'img' ? st.images : [] };
  };
}
async function readFile(file, selection, el) {
  if (!file) return;
  const msg = $('#mp-msg', el);
  try {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      msg.textContent = '正在读取…';
      const text = await file.text();
      if (!text.trim()) throw new Error('文件中没有文字');
      selection.data = { text, images: [] };
      msg.textContent = `已读取 ${text.length} 字`;
      return;
    }
    msg.textContent = '正在加载 PDF 解析器…';
    await ensurePdfJs();
    const pdf = await pdfDoc(await file.arrayBuffer()), n = pdf.numPages;
    $('#mp-pdf', el).innerHTML = `<div class="row" style="margin-top:10px"><label class="field grow"><span>起始页</span><input class="inp" id="pa" inputmode="numeric" value="1"></label><label class="field grow"><span>结束页</span><input class="inp" id="pb" inputmode="numeric" value="${Math.min(n, 5)}"></label></div><div class="acts" style="margin-top:10px"><button class="btn sm" id="ptx">提取文字</button><button class="btn sm" id="pim">转成图片</button></div>`;
    const first = $('#pa', el), last = $('#pb', el);
    let version = 0;
    const invalidate = () => {
      selection.data = null;
      msg.textContent = `共 ${n} 页，请选择范围后提取文字或转成图片`;
      return ++version;
    };
    first.oninput = last.oninput = invalidate;
    invalidate();
    const prepare = async asImages => {
      const current = invalidate(), a = +first.value, b = +last.value;
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > n || a > b) {
        msg.textContent = `请填写 1 到 ${n} 之间的有效页码范围`;
        return;
      }
      const max = AI.limits?.images?.maxCount || 0;
      if (asImages && b - a + 1 > max) {
        msg.textContent = max ? `单次最多 ${max} 张，请缩小范围或在资料库分批整理。` : '当前模型不支持图片。';
        return;
      }
      const images = [], pages = [], source = `第 ${a}${a === b ? '' : '–' + b} 页`;
      msg.textContent = asImages ? '正在渲染页面…' : '正在提取…';
      try {
        for (let i = a; i <= b; i++) {
          if (asImages) {
            const image = await renderPdfPage(pdf, i);
            if (!image) throw new Error(`第 ${i} 页无法转成图片`);
            images.push(image);
          } else {
            const content = await (await pdf.getPage(i)).getTextContent();
            const text = content.items.map(x => x.str + (x.hasEOL ? '\n' : '')).join('').trim();
            if (!text) throw new Error(`第 ${i} 页未提取到文字，请缩小范围或转成图片`);
            pages.push(`【第${i}页】\n${text}`);
          }
          if (current !== version || !el.isConnected) return;
        }
        const text = pages.join('\n\n');
        selection.data = { text, images, source };
        msg.textContent = asImages ? `已把${source}转成 ${images.length} 张图片，生成时一起发给 AI。` : `已提取${source}，共 ${text.length} 字`;
      } catch (e) {
        if (current === version) msg.textContent = '处理失败 · ' + (e.message || e);
      }
    };
    $('#ptx', el).onclick = () => prepare(false);
    $('#pim', el).onclick = () => prepare(true);
  } catch (e) { msg.textContent = '文件无法读取 · ' + (e.message || e); }
}
/** @param {{ sid: string, kpN?: number, qN?: number, focus?: string, weak?: boolean }} o */
function genSheet({ sid, kpN, qN, focus = '', weak = false }) {
  const sec = SECS.get(sid), c = COURSES.get(sec.course), ch = CHAPS.get(sec.chap), empty = !secItems(sec).length;
  kpN ??= empty ? sec.points?.length || undefined : 2;
  qN ??= empty ? undefined : 3;
  const number = (id, label, n) => `<label class="field grow"><span>${label}</span><input class="inp" id="${id}" type="number" min="0" step="1" inputmode="numeric" placeholder="自动" value="${n ?? ''}"></label>`;
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px">
    <div class="small" style="margin:0">${esc(c.title)} · ${esc(ch.title)} · ${esc(sec.title)}</div>
    <div id="g-mat"></div>
    <div class="row">${number('g-k', '知识点卡', kpN)}${number('g-q', '练习题', qN)}</div>
    <div class="small" style="margin:0">留空按大纲和资料长度估算，填 0 跳过该类。长内容分批生成，保存前可预览。</div>
    <label class="field"><span>侧重</span><input class="inp" id="g-f" value="${esc(focus)}" placeholder="如：多出辨析题"></label>
    <div class="acts"><button class="btn pri" id="g-go">${ico('wand')}${AI.ok ? '生成' : '复制提示词'}</button><button class="btn" id="g-stop" hidden>${ico('stop', '', 'fill')}停止</button></div><div id="g-out"></div></div>`);
  const s = sheet(empty ? '生成本节内容' : 'AI 补充内容', body), getMat = materialPicker($('#g-mat', body));
  const out = $('#g-out', body), go = $('#g-go', body), stop = $('#g-stop', body);
  let ctl;
  s.onclose = () => ctl?.abort(); stop.onclick = () => ctl?.abort();
  go.onclick = async () => {
    const readN = id => {
      const field = $('#' + id, body);
      if (!field.validity.valid) throw new Error('请输入非负整数');
      return field.value === '' ? null : +field.value;
    };
    const texts = [];
    let batches = [];
    go.disabled = true;
    try {
      const m = await getMat();
      batches = generationBatches({ kpN: readN('g-k'), qN: readN('g-q'), points: sec.points, material: m.text, images: m.images, source: m.source });
      const options = { focus: $('#g-f', body).value.trim(), weak: weak ? secItems(sec).filter(x => getSt(x)?.lapses).slice(0, 10).map(itemToDSL).join('\n\n') : '' };
      if (!AI.ok) {
        const existing = secItems(sec).map(x => x.title || plain(x.q).slice(0, 18)).join('；');
        const prompts = batches.map((batch, i) => generationPrompt(sec, batch, i, batches.length, existing, options));
        return copyText(prompts.join('\n\n========== 下一批 ==========\n\n'), prompts.length > 1 ? `已复制 ${prompts.length} 批提示词，请分批使用` : '提示词已复制，把 AI 的回复粘贴到「导入卡片文本」即可。');
      }
      if (batches.length > 1 && !await confirmBox('分批生成', `预计向当前 AI 服务发送 ${batches.length} 次请求，按服务商规则计费。每批完成后继续下一批。`, '开始生成')) return;
      if (s.closing) return;
      stop.hidden = false; ctl = new AbortController();
      const res = await generateCardBatches(sec, batches, { ...options, texts, signal: ctl.signal,
        onProgress: (i, n, count) => { out.innerHTML = `<div class="prog"><span class="spin"></span>第 ${i + 1}/${n} 批 · 已写 ${count} 张</div>`; }
      });
      if (!s.closing) showGenerated(out, res, sec, false, s);
    } catch (e) {
      const message = e?.code ? AI.err(e) : e.message || '生成失败';
      if (e?.text) texts.push(e.text);
      if (texts.length) showGenerated(out, generatedCards(sec, texts, batches), sec, true, s);
      else out.innerHTML = '';
      out.insertAdjacentHTML('afterbegin', `<p class="small" style="color:var(--bad)">${esc(message)}</p>`);
    } finally { go.disabled = false; stop.hidden = true; }
  };
}
function editGeneratedText(sec, items, onEdited, pending = []) {
  const refs = courseKpRefMap(COURSES.get(sec.course));
  for (const it of items) if (it.t === 'kp') refs.set(it.id, it.id);
  const sh = sheet('修改草稿', `<label class="field"><span>已解析的卡片文本</span>
    <textarea class="inp" id="draft-text" rows="14" spellcheck="false"></textarea></label>
    <p class="small">可以修改内容或引用，保留 @id 便于关联。检查后会重新勾选全部卡片，无需请求 AI。</p>
    <div class="small" role="alert" id="draft-errors"></div>
    <button class="btn pri block" id="draft-check">更新草稿并检查</button>`);
  const field = $('#draft-text', sh.body);
  field.value = sectionDSL({ items }, refs);
  $('#draft-check', sh.body).onclick = () => {
    if (SECS.get(sec.id) !== sec) return toast('课程已变化，请重新预览');
    const changed = generatedCards(sec, [field.value], [], 'edit', { editing: items, prior: pending });
    if (!changed.items.length || changed.errors.length) {
      $('#draft-errors', sh.body).textContent = changed.errors.slice(0, 3).join(' · ') || '没有解析出内容，原草稿已保留';
      return;
    }
    onEdited(changed); sh.close();
  };
}
function showGenerated(out, res, sec, truncated, s, onSaved = null, onEdited = null, pending = []) {
  if (!res.items.length) { out.innerHTML = `<p class="small" style="color:var(--bad)">没有解析出内容。${res.errors.slice(0, 3).map(esc).join('；')}</p>`; return; }
  const names = new Map([...pending, ...res.items.filter(it => it.t === 'kp')].map(it => [it.id, it.title]));
  const relations = it => Object.keys(REL_LABELS).filter(k => it[k]?.length).map(k =>
    `<div class="small">${REL_LABELS[k]} · ${esc(it[k].map(id => names.get(id) || ITEMS.get(id)?.title || id).join('、'))}</div>`).join('');
  out.innerHTML = `<div class="row"><b class="grow">预览与检查</b>${res.items.every(it => it.src === 'ai') ? '<button class="btn sm" data-edit-draft>修改草稿</button>' : ''}</div>
    ${truncated ? '<p class="small">生成未完成，请核对以下内容。</p>' : ''}${res.errors.length ? `<p class="small">格式提示 · ${res.errors.slice(0, 3).map(esc).join('；')}</p>` : ''}
    <div id="g-audit" class="small" role="status"></div>
    <div class="gen-list">${res.items.map((it, i) => `<div>
      <label class="gen-item"><input type="checkbox" checked data-i="${i}"><div class="grow"><div class="ptype ${isQ(it) ? 'q' : ''}" style="margin:0 0 4px">${TYPE_LABEL[it.t]}</div><div class="md">${it.title ? `<strong>${esc(it.title)}</strong>` : ''}${md(it.q.length > 300 ? it.q.slice(0, 300) + '…' : it.q)}</div></div></label>
      <details class="gen-more"><summary>查看${isQ(it) ? '题目与解答' : '完整内容'}</summary>${teachingInfo(it)}${relations(it)}<div class="md">${md(itemMD(it, i + 1))}</div></details>
    </div>`).join('')}</div>
    <button class="btn pri block" id="g-save" style="margin-top:12px">${ico('check')}保存到「${esc(sec.title)}」</button>`;
  const selected = () => $$('input[data-i]:checked', out).map(x => res.items[+x.dataset.i]);
  const update = () => {
    const picked = selected(), a = selectedCardAudit(sec, picked, pending);
    const messages = [...new Set(a.issues.map(x => x.message))];
    $('#g-audit', out).innerHTML = `${esc(auditSummary(a))}${messages.length ? `<details><summary>${a.issues.length} 项需核对</summary>${a.issues.map(x => `<p>${esc(plain(x.item.title || x.item.q).slice(0, 28))} · ${esc(x.message)}</p>`).join('')}</details>` : ''}`;
    $('#g-save', out).disabled = !picked.length || a.issues.some(x => x.severity === 'error');
    const waiting = a.issues.find(x => x.code === 'pending');
    if (a.issues.some(x => x.severity === 'error')) $('#g-audit', out).insertAdjacentHTML('beforeend', `<div style="color:var(--bad)">${waiting ? esc(waiting.message) : '存在无效引用、循环或卡片错误，请调整勾选或修正后重新解析。'}</div>`);
  };
  $('.gen-list', out).onchange = update; update();
  $('[data-edit-draft]', out)?.addEventListener('click', () => editGeneratedText(sec, res.items, changed => {
    onEdited?.(changed.items);
    showGenerated(out, changed, sec, false, s, onSaved, onEdited, pending);
  }, pending));
  $('#g-save', out).onclick = () => {
    const picked = selected(); if (!picked.length) return toast('没有勾选内容');
    if (SECS.get(sec.id) !== sec || picked.some(it => ITEMS.has(it.id))) return toast('课程已变化，请重新预览');
    if (selectedCardAudit(sec, picked).issues.some(x => x.severity === 'error')) return update();
    saveItems(sec.id, picked); onSaved?.(picked); s.close(); toast(`已保存 ${picked.length} 个`); logEvent(`生成 ${picked.length} 个内容到 ${sec.title}`); saveState(); refresh();
  };
}
function importSheet(sid) {
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px"><label class="field"><span>卡片文本（:: 开头的格式，可从其他 AI 复制回来）</span><textarea class="inp" id="im-t" style="min-height:220px"></textarea></label><div class="acts"><button class="btn pri" id="im-go">解析</button><button class="btn" id="im-spec">复制格式说明</button></div><div id="im-out"></div></div>`);
  const sec = SECS.get(sid);
  const s = sheet('导入到「' + sec.title + '」', body);
  $('#im-spec', body).onclick = () => copyText(DSL_SPEC, '格式说明已复制');
  $('#im-go', body).onclick = () => showGenerated($('#im-out', body), parseSectionDSL($('#im-t', body).value, sec, 'i'), sec, false, s);
}
function batchGenSheet(c) {
  const empties = courseSecs(c).filter(s => secStatus(s) === 'empty');
  const body = h(`<div style="display:flex;flex-direction:column;gap:12px"><p class="small" style="margin:0">${empties.length} 个空小节，预计 ${empties.reduce((n, s) => n + generationBatches({ points: s.points }).length, 0)} 次 AI 请求。通过结构检查后自动保存，可随时停止。</p><div class="menu" id="bg-list">${empties.map(s => `<button data-s="${s.id}" disabled><span class="sti" data-s="empty"></span><span class="grow">${esc(s.title)}<small>等待</small></span></button>`).join('')}</div><div class="acts"><button class="btn pri" id="bg-go">${ico('wand')}开始生成</button><button class="btn" id="bg-stop" hidden>${ico('stop', '', 'fill')}停止</button></div></div>`);
  const s = sheet('AI 生成「' + c.title + '」', body); let ctl = null, stopped = false;
  s.onclose = () => { stopped = true; ctl?.abort(); refresh(); };
  $('#bg-stop', body).onclick = () => { stopped = true; ctl?.abort(); };
  $('#bg-go', body).onclick = async () => {
    if (!AI.require()) return;
    $('#bg-go', body).hidden = true; $('#bg-stop', body).hidden = false; stopped = false;
    for (const sec of empties) {
      if (stopped) break; const row = $(`[data-s="${sec.id}"] small`, body); if (secItems(sec).length) { row.textContent = '已有内容'; continue; }
      row.innerHTML = '<span class="spin" style="width:14px;height:14px;border-width:2px"></span> 生成中'; ctl = new AbortController();
      try {
        const batches = generationBatches({ points: sec.points });
        const r = await generateCardBatches(sec, batches, { signal: ctl.signal, strict: true,
          onProgress: (i, n) => { row.textContent = `生成第 ${i + 1}/${n} 批`; } });
        if (stopped || SECS.get(sec.id) !== sec || secItems(sec).length) continue;
        const audit = selectedCardAudit(sec, r.items);
        if (audit.issues.some(x => x.severity === 'error')) { row.textContent = '关联有误，请单节生成并检查'; continue; }
        saveItems(sec.id, r.items); row.textContent = auditSummary(audit);
        $(`[data-s="${sec.id}"] .sti`, body).dataset.s = 'todo';
      } catch (e) { row.textContent = e?.code ? AI.err(e) : e.message; if (e?.code === 'cancelled' || e?.code === 'not_granted') break; if (e?.code === 'rate_limited') await sleep(8000); }
    }
    $('#bg-stop', body).hidden = true; toast('批量生成结束'); logEvent('批量生成 ' + c.title);
  };
}
