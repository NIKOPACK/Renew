/* 只在当前课程可见卡片内建图。关系随课程存储，反向索引按需派生。 */
const REL_LABELS = { requires: '前置知识', related: '相关知识', kps: '关联知识点' };
function knowledgeGraph(items) {
  const nodes = new Map(), requires = new Map(), dependents = new Map(), related = new Map();
  for (const it of items) if (it.t === 'kp') {
    nodes.set(it.id, it);
    requires.set(it.id, []); dependents.set(it.id, []); related.set(it.id, new Set());
  }
  for (const [id, it] of nodes) {
    for (const k of cardRefs(it.requires)) if (nodes.has(k)) {
      requires.get(id).push(k); dependents.get(k).push(id);
    }
    for (const k of cardRefs(it.related)) if (nodes.has(k) && k !== id) {
      related.get(id).add(k); related.get(k).add(id);
    }
  }
  return { nodes, requires, dependents, related };
}
// 迭代 DFS，避免长链爆栈。返回前置优先顺序和循环见证；同一个循环只需一个修复入口。
function prerequisiteOrder(graph, roots = graph.nodes.keys()) {
  const order = [], cycles = [], done = new Set(), visiting = new Map(), stack = [];
  const push = id => { visiting.set(id, stack.length); stack.push({ id, next: 0 }); };
  for (const root of roots) {
    if (done.has(root) || !graph.nodes.has(root)) continue;
    push(root);
    while (stack.length) {
      const frame = stack.at(-1), refs = graph.requires.get(frame.id);
      if (frame.next === refs.length) {
        order.push(frame.id); done.add(frame.id); visiting.delete(frame.id); stack.pop();
      } else {
        const child = refs[frame.next++];
        if (!graph.nodes.has(child)) continue;
        if (visiting.has(child)) {
          const start = visiting.get(child);
          const path = stack.slice(start, start + 6).map(x => x.id);
          cycles.push({ id: frame.id, path, truncated: stack.length - start > 6 });
        } else if (!done.has(child)) push(child);
      }
    }
  }
  return { order, cycles };
}
function auditCourseSections(sections, pending = null) {
  const items = sections.flatMap(s => s.items), graph = knowledgeGraph(items);
  const byId = new Map(), covered = new Set(), titles = new Map(), issues = [];
  let details = 0, linked = 0, questions = 0;
  const report = (sec, item, code, message, severity = 'warn') => issues.push({ sec, item, code, message, severity });
  for (const sec of sections) {
    if (!sec.items.length) report(sec, null, 'empty', '小节还没有内容');
    for (const it of sec.items) {
      if (byId.has(it.id)) report(sec, it, 'duplicate-id', '卡片 ID 重复', 'error');
      byId.set(it.id, sec);
      const kp = it.t === 'kp';
      for (const key of kp ? ['requires', 'related'] : ['kps']) {
        const missing = cardRefs(it[key]).filter(id => !graph.nodes.has(id) || (key === 'related' && id === it.id));
        const waiting = missing.filter(id => pending?.has(id));
        if (waiting.length) report(sec, it, 'pending', '请先确认前面小节的知识点 · ' + waiting.map(id => pending.get(id)).join('、'), 'error');
        const invalid = missing.filter(id => !pending?.has(id));
        invalid.push(...cardRefs(it.unresolved?.[key]));
        if (invalid.length) report(sec, it, 'reference', REL_LABELS[key] + '引用无效或重名 · ' + invalid.join('、'), 'error');
      }
      if (kp) {
        if (String(it.d || '').trim()) details++; else report(sec, it, 'detail', '缺少详解');
        const name = normKpRef(it.title);
        if (name && titles.has(name)) report(sec, it, 'duplicate-title', '知识点同名，请核对内容和引用', 'tip');
        if (name) titles.set(name, it);
      } else {
        questions++;
        const refs = cardRefs(it.kps).filter(id => graph.nodes.has(id));
        if (refs.length) { linked++; for (const id of refs) covered.add(id); }
        else report(sec, it, 'unlinked', '练习未关联知识点');
        if (!auditAnswer(it)) report(sec, it, 'answer', '缺少有效答案', 'error');
        if (!String(it.x || '').trim()) report(sec, it, 'explanation', '缺少解答');
      }
    }
  }
  for (const [id, kp] of graph.nodes) if (!covered.has(id)) report(byId.get(id), kp, 'orphan', '未关联练习');
  for (const cycle of prerequisiteOrder(graph).cycles) {
    const path = cycle.path.map(id => graph.nodes.get(id).title || id);
    if (cycle.truncated) path.push('…');
    path.push(path[0]);
    report(byId.get(cycle.id), graph.nodes.get(cycle.id), 'cycle', '前置知识循环 · ' + path.join(' → '), 'error');
  }
  return { kp: graph.nodes.size, questions, details, covered: covered.size, linked, issues };
}
function auditSummary(a) {
  return [a.kp && `含详解 ${a.details}/${a.kp}`, a.kp && `有练习 ${a.covered}/${a.kp}`, a.questions && `已关联题目 ${a.linked}/${a.questions}`].filter(Boolean).join(' · ') || '暂无卡片';
}
function courseAuditSheet(course) {
  const body = h('<div class="course-audit"></div>'), sh = sheet('课程质量检查', body);
  let filter = 'all', limit = 40;
  function draw() {
    const a = auditCourseSections(courseSecs(course).map(s => ({ ...s, items: secItems(s) })));
    const levels = { all: '全部', error: '错误', warn: '提醒', tip: '建议' };
    const list = a.issues.filter(x => filter === 'all' || x.severity === filter);
    body.innerHTML = `<div class="audit-summary"><b>${esc(course.title)}</b>
      <div class="small" aria-label="${esc(auditSummary(a))}">${a.kp} 个知识点 · ${a.questions} 道题</div>
      ${[['含详解', a.details, a.kp], ['有练习', a.covered, a.kp], ['已关联题目', a.linked, a.questions]].map(([label, n, total]) =>
        `<div class="audit-metric"><span>${label}</span><div class="pbar"><i style="width:${total ? Math.round(+n * 100 / +total) : 0}%;background:var(--accent)"></i></div><span class="num">${total ? n + '/' + total : '—'}</span></div>`).join('')}
      </div><p class="small">按本课可见卡片统计，包含跨节练习。检查结构和关联，内容准确性仍需核对。</p>
      ${a.issues.length ? `<div class="chips wrapc">${Object.entries(levels).map(([k, label]) => `<button class="chip" data-filter="${k}" aria-pressed="${filter === k}">${label} ${k === 'all' ? a.issues.length : a.issues.filter(x => x.severity === k).length}</button>`).join('')}</div>` : ''}
      <div class="menu">${list.slice(0, limit).map((issue, i) => {
        const { item, sec, severity, message } = issue;
        return `<button data-fix="${i}"><span class="grow"><small>${esc(sec.title)} · ${levels[severity]}</small>
        <span class="audit-msg ${severity}">${esc(message)}</span>${item ? `<small>${esc(plain(item.title || item.q || '').slice(0, 55))}</small>` : ''}</span>${ico('chev', 'chev')}</button>`;
      }).join('')}</div>
      ${list.length > limit ? '<button class="btn block" data-more>显示更多</button>' : ''}
      ${list.length ? '' : `<p class="small" role="status">${a.issues.length ? '此分类暂无问题' : '本次检查未发现问题'}</p>`}`;
    $$('[data-filter]', body).forEach(b => b.onclick = () => { filter = b.dataset.filter; limit = 40; draw(); });
    $('[data-more]', body)?.addEventListener('click', () => { limit += 40; draw(); });
    $$('[data-fix]', body).forEach(b => b.onclick = () => {
      const { item, sec, code } = list[+b.dataset.fix];
      if (!item) { sh.close(); go('section', { id: sec.id }); return; }
      const editor = itemEditSheet(code === 'orphan' ? { sid: sec.id, type: 'choice', kpId: item.id } : { it: item });
      if (editor) editor.onclose = draw;
    });
  }
  draw();
}
