/* 关系图只画一个知识点的直接邻居。路线按需展开全部前置，重复的基础只列一次。 */
function knowledgeRoute(graph, target) {
  const { order, cycles } = prerequisiteOrder(graph, [target]);
  if (cycles.length) return { order: [], issue: '前置知识存在循环，无法排出学习顺序' };
  for (const id of order) {
    const it = graph.nodes.get(id);
    if (it.unresolved?.requires?.length || cardRefs(it.requires).some(k => !graph.nodes.has(k))) {
      return { order: [], issue: `「${it.title || id}」部分前置知识缺失或已隐藏` };
    }
  }
  return { order, issue: '' };
}

function coursePathSheet(course, startId = '') {
  const nodes = courseSecs(course).flatMap(secKps);
  if (!nodes.length) return toast('请先添加知识点');
  const graph = knowledgeGraph(nodes);
  const title = it => it.title || plain(it.q).slice(0, 32) || it.id;
  const section = it => SECS.get(it.sec)?.title || '';
  const body = h(`<div class="course-path">
    <div class="row"><button class="ibtn" data-path-back aria-label="返回上一个知识点" hidden>${ico('back')}</button>
      <input type="search" class="inp grow" aria-label="搜索知识点或小节" placeholder="搜索知识点或小节"></div>
    <div class="seg"><button data-path-mode="graph">知识关系</button><button data-path-mode="route">前置路线</button></div>
    <div data-path-view></div></div>`);
  const sh = sheet('知识关系图', body), search = $('input', body), out = $('[data-path-view]', body);
  const history = [], prev = $('[data-path-back]', body);
  let target = graph.nodes.get(startId) || nodes.find(it => it.sec === S().cur?.[course.id]) || nodes[0];
  let mode = 'graph', limit = 30;
  function state(it) {
    if (S().sec[it.sec] === 'skip') return '暂不学';
    if (kpMastery(it).st === 'weak') return '薄弱';
    return getSt(it) ? '已学' : '未学';
  }
  const nodeButton = id => {
    const it = graph.nodes.get(id), name = title(it), label = state(it);
    return `<button class="path-node" data-path-id="${esc(id)}" aria-label="${esc(name)}，${esc(section(it))}，${label}">
      <b>${esc(name)}</b><small data-status="${label}">${label}</small></button>`;
  };
  const branches = (ids, above) => {
    const count = ids.length;
    if (!count) return '';
    const key = above ? 'before' : 'after', visibleIds = ids.slice(0, 3);
    // 在固定高度内连到每个等宽列的中心。向下始终表示先学上方内容。
    const lines = visibleIds.map((id, i) => {
      const x = 300 * (i + .5) / visibleIds.length;
      return `<path d="M ${above ? x : 150} 0 C ${above ? x : 150} 16 ${above ? 150 : x} 8 ${above ? 150 : x} 24" vector-effect="non-scaling-stroke"/>`;
    }).join('');
    const wires = `<svg class="path-wires" viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>`;
    const group = `<div class="path-nodes">${visibleIds.map(nodeButton).join('')}</div>`;
    const label = `<div class="path-caption">${above ? '前置知识' : '后续知识'} · ${count}${count > 3 ? `<button class="link" data-path-list="${key}">查看全部</button>` : ''}</div>`;
    return above ? label + group + wires : wires + group + label;
  };
  const more = count => count > limit ? '<button class="btn block" data-path-more>显示更多</button>' : '';
  const row = (it, i, route) => `<button class="rowi" ${route ? 'data-path-open' : 'data-path-id'}="${esc(it.id)}">
    ${route ? `<span class="path-index num">${i + 1}</span>` : ''}<span class="grow"><span class="t">${esc(title(it))}</span>
    <small>${esc(section(it))}</small></span>${route ? `<span class="r">${state(it)}</span>` : ''}${ico('chev', 'chev')}</button>`;
  const rows = (items, route = false) => `<div class="group">${items.slice(0, limit).map((it, i) => row(it, i, route)).join('')}</div>${more(items.length)}`;
  function draw() {
    const term = normKpRef(search.value), id = target.id;
    const before = graph.requires.get(id), after = graph.dependents.get(id), related = [...graph.related.get(id)];
    prev.hidden = !history.length && !term && ['graph', 'route'].includes(mode);
    $$('.seg button', body).forEach(b => b.setAttribute('aria-pressed', !term && b.dataset.pathMode === mode));
    if (term) {
      const hits = nodes.filter(it => normKpRef([it.id, title(it), section(it)].join(' ')).includes(term));
      out.innerHTML = `<p class="small" role="status">找到 ${hits.length} 个知识点</p>` + rows(hits);
      return;
    }
    if (mode === 'before' || mode === 'after' || mode === 'related') {
      const ids = { before, after, related }[mode];
      out.innerHTML = `<p class="small">${esc(title(target))} · ${{ before: '前置知识', after: '后续知识', related: '相关知识' }[mode]}</p>` + rows(ids.map(k => graph.nodes.get(k)));
      return;
    }
    const route = knowledgeRoute(graph, id);
    const warning = route.issue ? `<p class="path-warning" role="status">${esc(route.issue)}。请在课程质量检查中核对。</p>` : '';
    if (mode === 'route') {
      const items = route.order.map(k => graph.nodes.get(k)), fresh = items.filter(it => !getSt(it));
      const minutes = fresh.reduce((sum, it) => sum + studyCost(it, 'learn'), 0);
      out.innerHTML = `<h3 class="pt">学会「${esc(title(target))}」</h3>` + (warning ||
        `<p class="small" role="status">含目标共 ${items.length} 个知识点 · 未学 ${fresh.length} 个${minutes ? ' · 预计 ' + minutes + ' 分钟' : ''}</p>
        <button class="btn pri block" data-path-plan>${ico('clock')}按时间安排这条路线</button>` + rows(items, true));
      $('[data-path-plan]', out)?.addEventListener('click', () => {
        studyBlockSheet(items, () => { sh.close(); Detail.cur?.(true); });
      });
      return;
    }
    const focus = `<button class="path-target" data-path-open="${esc(id)}">
      <span>${esc(section(target))} · ${state(target)}</span>
      <b>${esc(title(target))}</b>
      <span>${ico('bookopen')} 查看讲解</span></button>`;
    const links = related.length ? `<div class="path-caption">相关知识 · ${related.length}${related.length > 6 ? '<button class="link" data-path-list="related">查看全部</button>' : ''}</div>
      <div class="chips wrapc">${related.slice(0, 6).map(k => `<button class="chip" data-path-id="${esc(k)}">${esc(title(graph.nodes.get(k)))}</button>`).join('')}</div>` : '';
    out.innerHTML = `<div class="path-chart">${branches(before, true)}${focus}${branches(after, false)}</div>` + links + warning +
      (!before.length && !after.length && !links && !warning ? '<p class="small">尚无知识关系，可以在卡片编辑页中添加。</p>' : '');
  }
  function reset(nextMode) {
    mode = nextMode; limit = 30; search.value = ''; sh.body.scrollTop = 0;
    draw();
    if (!InputMode.mouse) ($('[data-path-open], [data-path-id]', out) || search).focus({ preventScroll: true });
  }
  search.oninput = () => { limit = 30; draw(); };
  body.onclick = e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const { pathMode, pathId, pathList, pathOpen } = btn.dataset;
    if (pathOpen) {
      const it = ITEMS.get(pathOpen);
      if (it !== graph.nodes.get(pathOpen) || !it || !visible(it)) return toast('课程已变化，请重新打开关系图');
      sh.close(); Detail.open({ it }, 'd');
    } else if (btn === prev) {
      if (!search.value.trim() && (mode === 'graph' || mode === 'route')) target = history.pop() || target;
      reset('graph');
    } else if (pathMode || pathList) reset(pathMode || pathList);
    else if (pathId) {
      if (target.id !== pathId) history.push(target);
      target = graph.nodes.get(pathId);
      reset('graph');
    } else if (btn.hasAttribute('data-path-more')) { limit += 30; draw(); }
  };
  draw();
}
