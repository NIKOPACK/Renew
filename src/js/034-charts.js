/* ============ 学情图表：折线 / 面积（手指拖动看数值）、两端点对比 ============ */
/* 规格：线 2px、数据点 ≥8px 带 2px 底色描边、面积为 10% 浅色、网格与坐标轴为细线；颜色跟主题走（CSS 变量），
   文字只用正文颜色。数值在提示框里显示（textContent，不拼 HTML），每张图下方都有可读的文字或列表。 */
const Charts = { reg: new Map(), seq: 0 };
const CW = 340, CH = 176, CP = { l: 34, r: 12, t: 14, b: 24 };
/* o: { label, x0, x1, y0=0, y1=1, yTicks:[[y,文字]], xTicks:[[x,文字]], bands:[{ pts:[[x,lo,hi]], color }],
        lines:[{ pts:[[x,y]|null], color, op }], dots:[{ x, y, color, hollow }], hrefs:[{ y, label }], vrefs:[{ x, label }],
        snap:[x...], tip:(x)=>[[主值, 说明]] } */
function chartLine(o) {
  const id = 'ch' + (++Charts.seq); if (Charts.reg.size > 120) Charts.reg.clear();
  const y0 = o.y0 ?? 0, y1 = o.y1 ?? 1, iw = CW - CP.l - CP.r, ih = CH - CP.t - CP.b;
  const sx = x => CP.l + (x - o.x0) / ((o.x1 - o.x0) || 1) * iw, sy = y => CP.t + (1 - (y - y0) / ((y1 - y0) || 1)) * ih;
  const f = v => +v.toFixed(1);
  const path = pts => { let d = '', pen = false; for (const p of pts) { if (!p) { pen = false; continue; } d += (pen ? 'L' : 'M') + f(sx(p[0])) + ' ' + f(sy(p[1])); pen = true; } return d; };
  const grid = (o.yTicks || []).map(([y, t]) => `<line class="ch-g" x1="${CP.l}" x2="${CW - CP.r}" y1="${f(sy(y))}" y2="${f(sy(y))}"/><text class="ch-t" x="${CP.l - 6}" y="${f(sy(y)) + 3.5}" text-anchor="end">${esc(t)}</text>`).join('');
  const xt = (o.xTicks || []).map(([x, t], i, a) => `<text class="ch-t" x="${f(sx(x))}" y="${CH - 7}" text-anchor="${i === 0 ? 'start' : i === a.length - 1 ? 'end' : 'middle'}">${esc(t)}</text>`).join('');
  const bands = (o.bands || []).map(b => `<path d="${'M' + b.pts.map(p => f(sx(p[0])) + ' ' + f(sy(p[2]))).join('L') + 'L' + b.pts.slice().reverse().map(p => f(sx(p[0])) + ' ' + f(sy(p[1]))).join('L')}Z" fill="${b.color}" opacity=".12"/>`).join('');
  const href = (o.hrefs || []).map(r => `<line class="ch-r" x1="${CP.l}" x2="${CW - CP.r}" y1="${f(sy(r.y))}" y2="${f(sy(r.y))}"/><text class="ch-t ch-rl" x="${CW - CP.r}" y="${f(sy(r.y)) - 4}" text-anchor="end">${esc(r.label)}</text>`).join('');
  const vref = (o.vrefs || []).map(r => `<line class="ch-r" x1="${f(sx(r.x))}" x2="${f(sx(r.x))}" y1="${CP.t}" y2="${CP.t + ih}"/><text class="ch-t ch-rl" x="${f(sx(r.x)) - 4}" y="${CP.t + ih - 5}" text-anchor="end">${esc(r.label)}</text>`).join('');
  const lines = (o.lines || []).map(l => `<path d="${path(l.pts)}" fill="none" stroke="${l.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" opacity="${l.op ?? 1}"/>`).join('');
  const dots = (o.dots || []).map(d => `<circle cx="${f(sx(d.x))}" cy="${f(sy(d.y))}" r="4.5" fill="${d.hollow ? 'var(--surface)' : d.color}" stroke="${d.hollow ? d.color : 'var(--surface)'}" stroke-width="2"/>`).join('');
  Charts.reg.set(id, { o, sx, sy, ih });
  return `<figure class="ch" data-ch="${id}" tabindex="0" role="img" aria-label="${esc(o.label || '')}"><svg viewBox="0 0 ${CW} ${CH}" preserveAspectRatio="xMidYMid meet">${grid}${bands}${href}${vref}${lines}${dots}<line class="ch-x" x1="0" x2="0" y1="${CP.t}" y2="${CP.t + ih}" visibility="hidden"/>${xt}</svg><div class="ch-tip" hidden></div></figure>`;
}
/* 手指或鼠标在图上拖动：竖线吸附到最近的数据位置，提示框显示该处所有数值；键盘左右键同样可用 */
function bindCharts(root) {
  $$('[data-ch]', root).forEach(fig => {
    const c = Charts.reg.get(fig.dataset.ch); if (!c || !c.o.snap?.length) return;
    const svg = $('svg', fig), tip = $('.ch-tip', fig), xl = $('.ch-x', fig), snap = c.o.snap; let cur = -1;
    const show = i => {
      cur = Math.max(0, Math.min(snap.length - 1, i)); const x = snap[cur], px = c.sx(x);
      xl.setAttribute('x1', px); xl.setAttribute('x2', px); xl.setAttribute('visibility', 'visible');
      tip.replaceChildren(...(c.o.tip?.(x) || []).map(([v, l]) => { const d = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span'); b.textContent = v; s.textContent = l || ''; d.append(b, s); return d; }));
      tip.hidden = false; const fw = fig.clientWidth, left = px / CW * fw; tip.style.left = Math.max(0, Math.min(fw - tip.offsetWidth, left - tip.offsetWidth / 2)) + 'px';
    };
    const hide = () => { xl.setAttribute('visibility', 'hidden'); tip.hidden = true; cur = -1; };
    const at = e => { const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * CW; let best = 0; snap.forEach((x, i) => { if (Math.abs(c.sx(x) - vx) < Math.abs(c.sx(snap[best]) - vx)) best = i; }); return best; };
    fig.addEventListener('pointerdown', e => show(at(e)));
    fig.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || e.buttons) show(at(e)); });
    fig.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    fig.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); show(cur < 0 ? 0 : cur + (e.key === 'ArrowRight' ? 1 : -1)); } else if (e.key === 'Escape') hide(); });
    fig.addEventListener('blur', hide);
  });
}
/* 两端点对比（之前 → 现在）：灰点是之前，彩色点是现在，连线颜色表示升降 */
function dumbbellRows(rows, { aLabel, bLabel, color }) {
  const pc = v => Math.round(v * 100);
  return `<div class="dbl"><div class="dbl-ax"><span>0</span><span>50%</span><span>100%</span></div>${rows.map(r => {
    const a = r.a, b = r.b, has = a != null && b != null, lo = has ? Math.min(a, b) : b ?? a, hi = has ? Math.max(a, b) : lo, d = has ? pc(b) - pc(a) : null;
    const dir = d == null ? '' : d >= 3 ? 'up' : d <= -3 ? 'down' : 'flat';
    return `<button class="dbr" ${r.attr || ''}><span class="dbr-l"><span class="dbr-t">${esc(r.label)}</span><span class="dbr-v num">${a != null ? pc(a) + '%' : '—'} → ${b != null ? pc(b) + '%' : '—'}${d != null ? ` <b class="${dir}">${d > 0 ? '+' : ''}${d}</b>` : ''}</span></span><span class="dbr-tr">${has ? `<i class="dbr-ln ${dir}" style="left:${pc(lo)}%;width:${pc(hi) - pc(lo)}%"></i>` : ''}${a != null ? `<i class="dbr-a" style="left:${pc(a)}%" title="${esc(aLabel)}"></i>` : ''}${b != null ? `<i class="dbr-b" style="left:${pc(b)}%;background:${color(r)}" title="${esc(bLabel)}"></i>` : ''}</span></button>`;
  }).join('')}<div class="dbl-leg"><span><i class="dbr-a"></i>${esc(aLabel)}</span><span><i class="dbr-b" style="background:var(--mm)"></i>${esc(bLabel)}</span></div></div>`;
}
