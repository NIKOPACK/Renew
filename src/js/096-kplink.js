/* ============ 知识点 ↔ 题目闭环交互：学后练习、错题回想、同源拓展、关联管理 ============ */
/** @param {any} kpIt @param {{ isReview?: boolean, exclude?: string[], limit?: number, replace?: boolean, beforePct?: number }} [o] */
function practiceKp(kpIt, { isReview, exclude, limit = 4, replace = false, beforePct } = {}) {
  if (!kpIt) return;
  const rev = isReview !== undefined ? !!isReview : !!getSt(kpIt);
  const startPct = beforePct != null ? beforePct : kpProgress(kpIt).pct;
  let picked = selectKpPractice(kpIt, { mode: rev ? 'review' : 'learn', limit, exclude });
  if (!picked.items.length && exclude?.length) {
    picked = selectKpPractice(kpIt, { mode: rev ? 'review' : 'learn', limit });
  }
  if (picked.items.length) {
    const params = {
      kind: 'items',
      ids: picked.items.map(q => q.id),
      lab: kpIt.title || '课后练习',
      kpId: kpIt.id,
      sid: kpIt.sec,
      kpFlow: true,
      isReview: rev,
      beforePct: startPct,
      skippedHighAcc: picked.skippedHighAcc,
      poolSize: picked.poolSize,
    };
    if (replace && Nav.stack.length) {
      Nav.stack[Nav.stack.length - 1] = { view: 'session', params };
      return render(true);
    }
    return go('session', params);
  }
  if (AI.ok) return genSheet({ sid: kpIt.sec, kpN: 0, qN: 3, focus: `围绕知识点「${kpIt.title || plain(kpIt.q).slice(0, 20)}」出课后练题目，每道题用 @kp ${kpIt.title || ''} 标注关联` });
  toast('这个知识点还没有关联练习，可在题目编辑中关联');
}

/** @param {any} courses @param {{ lab?: string, limit?: number }} [o] */
function practiceCourse(courses, { lab, limit = 8 } = {}) {
  const list = Array.isArray(courses) ? courses : courses ? [courses] : [];
  if (!list.length) return toast('先添加一门课程再开始练习');
  const picked = selectCoursePractice(list, { limit });
  if (!picked.items.length) return toast('当前课程还没有练习题');
  const title = lab || (list.length === 1 ? `练习：${list[0].title}` : '智能刷题');
  return go('session', {
    kind: 'items',
    ids: picked.items.map(q => q.id),
    lab: title,
    course: list.length === 1 ? list[0].id : undefined,
    skippedHighAcc: picked.skippedHighAcc,
    poolSize: picked.poolSize,
  });
}

function expandFromQuestion(qIt) {
  if (!qIt) return;
  const rel = relatedQuestions(qIt);
  if (rel.items.length) {
    const title = rel.kps[0]?.title || SECS.get(qIt.sec)?.title || '练习';
    return go('session', { kind: 'items', ids: rel.items.map(q => q.id), lab: '拓展：' + title });
  }
  if (AI.A) return variantSheet([qIt.id]);
  toast('暂无同知识点拓展题');
}

function kpRecallSheet(kpIt, qIt = null, { startRevealed = false } = {}) {
  if (!kpIt) return;
  const sec = SECS.get(kpIt.sec), c = COURSES.get(kpIt.course);
  const otherQs = orderPracticeQs(kpQuestions(kpIt).all.filter(q => q.id !== qIt?.id));
  const body = h(`<div class="rc-sheet" data-cid="${esc(kpIt.course)}"></div>`);
  let revealed = !!startRevealed, dOpen = false, sh = null;
  const ptN = String(kpIt.q || '').split('\n').filter(l => /^\s*(?:[-*•]|\d+[.)、])\s+/.test(l)).length;
  const draw = () => {
    const m = kpMastery(kpIt), st = getSt(kpIt);
    body.innerHTML = `
      <div class="rc-meta">
        <span class="small" style="margin:0"><i class="cdot" style="--c:${c?.color || 'var(--accent)'};margin-right:6px"></i>${esc(sec?.title || '')}</span>
        ${mTag(m.st)}
        ${m.raw ? `<span class="small num" style="margin:0">${m.ok}/${m.raw} 正确</span>` : st ? `<span class="small" style="margin:0">${ico('clock')}已学</span>` : ''}
      </div>
      <div class="rc-card"><div class="pin">
        <h3 class="pt" style="margin:0">${esc(kpIt.title || '知识点')}</h3>
        ${!revealed ? `
          <div class="recall" data-kr="rev" role="button" tabindex="0" aria-label="显示要点">
            <div class="rc-bars">${Array.from({ length: Math.min(6, ptN || 3) }, (_, i) => `<i style="width:${[92, 76, 84, 64, 80, 70][i]}%"></i>`).join('')}</div>
            <div class="rc-t">${ico('brain')}${ptN ? `先回忆 ${ptN} 条要点，再点击揭晓` : '先在脑中回想要点，再点击揭晓'}</div>
          </div>
          <button class="btn pri block" data-kr="rev">${ico('eye')}揭晓要点</button>
        ` : `
          <div class="keypts md">${md(kpIt.q)}</div>
          ${kpIt.d ? `<div class="panel ${dOpen ? 'open' : ''}"><button class="ph2" data-kr="det">${ico('bookopen')}<span class="pl">详细学习</span>${!dOpen ? `<span class="pv">${esc(plain(kpIt.d).slice(0, 32))}</span>` : ''}${ico('chev', 'chev')}</button>${dOpen ? `<div class="pb md">${md(kpIt.d)}</div>` : ''}</div>` : ''}
          <div class="acts">
            ${kpIt.d ? `<button class="btn soft" data-kr="study">${ico('bookopen')}全屏学习</button>` : ''}
            <button class="btn soft" data-kr="hard">${ico('clock')}记不牢 · 重学</button>
            <button class="btn" data-kr="ok">${ico('check')}想起来了</button>
          </div>
        `}
      </div></div>
      ${otherQs.length ? `<button class="btn pri block" data-kr="prac">${ico('play', '', 'fill')}练同知识点拓展题 <span class="num">(${otherQs.length})</span></button>`
        : (AI.A && qIt ? `<button class="btn soft block" data-kr="var">${ico('repeat')}AI 生成同知识点变式题</button>` : '')}
    `;
    hydrateCourseImgs(body, kpIt.course);
  };
  const doReveal = () => {
    if (revealed) return;
    const oldCard = $('.rc-card', body);
    oldCard?._flipCleanup?.();
    const h0 = oldCard?.offsetHeight || 0;
    const frontPin = Motion.ok?.() ? ($('.pin', oldCard)?.cloneNode?.(true) || null) : null;
    revealed = true;
    Motion.haptic?.('tap');
    draw();
    const newCard = $('.rc-card', body);
    if (frontPin && newCard) Motion.flipCard?.(newCard, frontPin, h0);
  };
  body.onkeydown = e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target?.closest?.('.recall[data-kr="rev"]')) { e.preventDefault(); doReveal(); }
  };
  body.onclick = e => {
    const t = e.target.closest('[data-kr]'); if (!t) return;
    const act = t.dataset.kr;
    if (act === 'rev') doReveal();
    else if (act === 'det') { dOpen = !dOpen; draw(); }
    else if (act === 'study') { sh?.close(); Detail.open({ it: kpIt }, 'd'); }
    else if (act === 'hard') {
      setSt(kpIt, schedule(getSt(kpIt), 1, Date.now()));
      saveSrs(kpIt.course); saveState();
      toast('已加入重点巩固推荐');
      sh?.close();
    } else if (act === 'ok') sh?.close();
    else if (act === 'prac') {
      sh?.close();
      go('session', { kind: 'items', ids: otherQs.map(q => q.id), lab: '巩固：' + (kpIt.title || '知识点') });
    } else if (act === 'var' && qIt) { sh?.close(); variantSheet([qIt.id]); }
  };
  draw();
  sh = sheet('知识回想', body);
}

function linkKpSheet(qIt, p = null) {
  if (!qIt) return;
  const sec = SECS.get(qIt.sec), c = COURSES.get(qIt.course); if (!sec || !c) return;
  const curKps = secKps(sec);
  const otherSecs = courseSecs(c).filter(s => s.id !== sec.id && secKps(s).length);
  const sel = new Set(kpsOf(qIt));
  const inf = !sel.size ? questionKps(qIt) : null;
  let sh = null, busy = false;
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px"></div>`);
  const draw = () => {
    const chip = k => `<button type="button" class="chip" data-lk="${esc(k.id)}" aria-pressed="${sel.has(k.id)}">${esc(k.title || plain(k.q).slice(0, 18))}</button>`;
    body.innerHTML = `
      <div class="small" style="margin:0;color:var(--ink-2)">为这道题选择考查的知识点，做错时可一键回想，学完知识点后也能直接刷到它。</div>
      ${inf?.inferred?.length && !sel.size ? `<div class="small" style="margin:0">${ico('bulb')}当前自动推测：${inf.inferred.map(k => esc(k.title)).join('、')}</div>` : ''}
      <div class="field"><span>本节知识点（${esc(sec.title)}）</span>${curKps.length ? `<div class="chips wrapc">${curKps.map(chip).join('')}</div>` : '<div class="small" style="margin:0">本小节还没有知识点卡</div>'}</div>
      ${otherSecs.length ? `<details class="adv"><summary>跨小节关联（同课程其他知识点）</summary><div class="adv-b" style="display:flex;flex-direction:column;gap:10px">${otherSecs.map(s => `<div class="field"><span>${esc(s.title)}</span><div class="chips wrapc">${secKps(s).map(chip).join('')}</div></div>`).join('')}</div></details>` : ''}
      <div class="acts">
        ${AI.A && curKps.length ? `<button type="button" class="btn soft" data-lk-ai ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span>' : ico('spark')}AI 匹配</button>` : ''}
        <button type="button" class="btn pri" data-lk-save>${ico('check')}保存关联</button>
      </div>
    `;
  };
  body.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.lk) {
      const id = b.dataset.lk;
      sel.has(id) ? sel.delete(id) : sel.add(id);
      Motion.haptic?.(); draw();
    } else if (b.hasAttribute('data-lk-ai')) {
      busy = true; draw();
      try {
        const hadBy = qIt.kpsBy, hadKps = qIt.kps;
        delete qIt.kpsBy; delete qIt.kps;
        await tagSection(sec);
        const auto = kpsOf(qIt);
        if (auto.length) { sel.clear(); auto.forEach(id => sel.add(id)); toast('已自动匹配知识点'); }
        else { if (hadBy) qIt.kpsBy = hadBy; if (hadKps) qIt.kps = hadKps; toast('未能确定匹配，请手动点选'); }
      } catch (err) { toast(AI.err(err)); }
      busy = false; draw();
    } else if (b.hasAttribute('data-lk-save')) {
      const kps = [...sel];
      patchItem(qIt, { kps, kpsBy: 'me' });
      Att.ver++; saveState();
      sh?.close(); toast(kps.length ? `已关联 ${kps.length} 个知识点` : '已清除手动关联');
      if (p) rerender(p); else refresh();
    }
  };
  draw();
  sh = sheet('关联知识点', body);
}
