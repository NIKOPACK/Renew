/* 教学信息编辑与知识导航。编辑暂存在表单里，点保存时才落盘。 */
function teachingEditor(course, it, form) {
  const meta = { ...it?.meta }, all = courseSecs(course).flatMap(secKps);
  const links = { requires: new Set(cardRefs(it?.requires)), related: new Set(cardRefs(it?.related)), kps: form.kps };
  const missing = { ...it?.unresolved };
  const isKp = () => form.t === 'kp';
  const keys = () => isKp() ? ['requires', 'related'] : ['kps'];
  const values = (key, options) => `<select class="inp" data-teach="${key}"><option value="">未设置</option>${Object.entries(options).map(([v, name]) => `<option value="${v}" ${String(meta[key]) === v ? 'selected' : ''}>${name}</option>`).join('')}</select>`;
  let open = !!it?.unresolved;
  function relationField(key) {
    const selected = links[key];
    return `<div class="field"><span>${REL_LABELS[key]}${key === 'kps' ? '（跨节）' : ''}</span>
      <select class="inp" data-add-ref="${key}" aria-label="添加${REL_LABELS[key]}">
        <option value="">选择知识点…</option>${all.filter(k => k.id !== it?.id && !selected.has(k.id)).map(k => `<option value="${esc(k.id)}">${esc(SECS.get(k.sec)?.title || '')} · ${esc(k.title || plain(k.q))}</option>`).join('')}
      </select>
      <div class="chips wrapc">${[...selected].map(id => `<button class="chip" data-remove-ref="${key}" data-ref="${esc(id)}" type="button">${esc(ITEMS.get(id)?.title || id)} ×</button>`).join('')}
        ${cardRefs(missing[key]).map((ref, i) => `<button class="chip" data-clear-ref="${key}" data-index="${i}" type="button">无效引用 · ${esc(ref)} ×</button>`).join('')}</div></div>`;
  }
  function html() {
    return `<details class="teach-fields" ${open ? 'open' : ''}><summary>教学信息与${isKp() ? '知识关系' : '跨节关联'}</summary>
      <div class="teach-body">
      ${it ? `<div class="small">卡片 ID · ${esc(it.id)}</div>` : ''}
      <div class="row"><label class="field grow"><span>${isKp() ? '知识类型' : '认知层次'}</span>
        ${isKp() ? values('type', KP_KINDS) : values('level', QUESTION_LEVELS)}</label>
        <label class="field grow"><span>难度</span>${values('difficulty', { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5' })}</label></div>
      <label class="field"><span>预计用时（分钟）</span><input type="number" min="1" max="1440" class="inp" data-teach="estimatedMinutes" value="${esc(meta.estimatedMinutes || '')}"></label>
      <label class="field"><span>教材来源或页码</span><input class="inp" data-teach="source" value="${esc(meta.source || '')}" placeholder="如 第 42–43 页"></label>
      ${isKp() ? `<label class="field"><span>学习目标（每行一个）</span><textarea class="inp" rows="2" data-teach="objectives">${esc(cardRefs(meta.objectives).join('\n'))}</textarea></label>` : ''}
      ${keys().map(relationField).join('')}
    </div></details>`;
  }
  function read(body) {
    open = !!$('.teach-fields', body)?.open;
    $$('[data-teach]', body).forEach(el => {
      const key = el.dataset.teach;
      if (key === 'objectives') meta.objectives = cardRefs(el.value.split('\n'));
      else if (el.value) meta[key] = el.value.trim();
      else delete meta[key];
    });
  }
  function bind(body, redraw) {
    body.addEventListener('change', e => {
      const key = e.target.dataset.addRef;
      if (!key || !e.target.value) return;
      links[key].add(e.target.value);
      redraw();
    });
    body.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const { removeRef, ref, clearRef, index } = b.dataset;
      if (removeRef) links[removeRef].delete(ref);
      else if (clearRef) missing[clearRef] = cardRefs(missing[clearRef]).filter((_, i) => i !== +index);
      else return;
      redraw();
    });
  }
  function build() {
    const data = { ...meta };
    if (isKp()) delete data.level; else { delete data.type; delete data.objectives; }
    const parsed = cardAttributes(form.t, cardMetaLines({ meta: data }).map(line => CARD_ATTR.exec(line)));
    if (parsed.errors.length) return parsed.errors[0];
    const unresolved = {};
    for (const key of keys()) if (cardRefs(missing[key]).length) unresolved[key] = cardRefs(missing[key]);
    const requires = isKp() ? [...links.requires] : [], related = isKp() ? [...links.related] : [];
    if (requires.length && it) {
      const g = knowledgeGraph(all);
      g.requires.set(it.id, requires);
      if (prerequisiteOrder(g, [it.id]).cycles.length) return '前置知识有循环，请调整后保存';
    }
    return {
      meta: parsed.attrs.meta || (it?.meta ? null : undefined),
      requires: requires.length || it?.requires ? requires : undefined,
      related: related.length || it?.related ? related : undefined,
      unresolved: Object.keys(unresolved).length ? unresolved : it?.unresolved ? null : undefined
    };
  }
  return { html, read, bind, build };
}

function teachingInfo(it, reading = null) {
  const meta = it.meta || {}, goals = cardRefs(meta.objectives);
  const duration = meta.estimatedMinutes ? `预计 ${meta.estimatedMinutes} 分钟` : reading?.readTime;
  const info = [Object.hasOwn(KP_KINDS, meta.type) && KP_KINDS[meta.type],
    Object.hasOwn(QUESTION_LEVELS, meta.level) && QUESTION_LEVELS[meta.level],
    meta.difficulty && '难度 ' + meta.difficulty + '/5', ...(reading?.tags || []), meta.source].filter(Boolean);
  const objectives = goals.length ? `<div class="teach-info"><b>学习目标</b><ul>${goals.map(goal => `<li>${esc(goal)}</li>`).join('')}</ul></div>` : '';
  if (reading && (info.length || goals.length)) {
    return `<details class="teach-info teach-meta"><summary>${esc(duration)} · 学习信息</summary>${esc(info.join(' · '))}${objectives}</details>`;
  }
  const summary = [duration, ...info].filter(Boolean).join(' · ');
  return (summary ? `<p class="small teach-info">${esc(summary)}</p>` : '') + objectives;
}
function teachingLinks(it, course) {
  const g = knowledgeGraph(courseSecs(course).flatMap(secKps));
  const links = (key, name) => {
    const ids = [...(g[key].get(it.id) || [])];
    if (!ids.length) return '';
    return `<div class="teach-links"><b>${name}</b><div class="chips wrapc">${ids.map(id => {
      const node = g.nodes.get(id), weak = kpMastery(node).st === 'weak';
      const hint = weak ? ' · 薄弱' : !getSt(node) && key === 'requires' ? ' · 未学' : '';
      return `<button class="chip" data-d="related" data-ref="${esc(id)}">${esc(node.title || plain(node.q))}${hint}</button>`;
    }).join('')}</div></div>`;
  };
  return { before: links('requires', '前置知识'), after: links('dependents', '后续知识') + links('related', '相关知识') };
}
