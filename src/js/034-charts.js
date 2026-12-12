/* ============ 学情图表：折线 / 面积（手指拖动看数值）、两端点对比 ============ */
/* 规格：线 2px、数据点 ≥8px 带 2px 底色描边、面积为 10% 浅色、网格与坐标轴为细线；颜色跟主题走（CSS 变量），
   文字只用正文颜色。数值在提示框里显示（textContent，不拼 HTML），每张图下方都有可读的文字或列表。 */
const Charts = { reg: new Map(), seq: 0 };
const CW = 340, CH = 196, CP = { l: 38, r: 14, t: 16, b: 26 };
/* o: { label, x0, x1, y0=0, y1=1, yTicks:[[y,文字]], xTicks:[[x,文字]], bands:[{ pts:[[x,lo,hi]], color }],
        areas:[{ pts:[[x,y]], color }]（线下方的渐变浅色，约 18% → 2%）, lines:[{ pts:[[x,y]|null], color, op }],
        dots:[{ x, y, color, hollow }], hrefs:[{ y, label }]（参考线，文字自动放在线的上方或下方，不压网格线）, vrefs:[{ x, label }],
        notes:[{ x, y, text, anchor, dy }]（少量直接标注：终点数值、关键转折）, guides:[{ x, y }]（从曲线上某点到底部的细竖线）, padR（右侧留白，给终点数值）,
        snap:[x...], tip:(x)=>[[主值, 说明]] } */
function chartLine(o) {
  const id = 'ch' + (++Charts.seq); if (Charts.reg.size > 120) Charts.reg.clear();
  const P = { ...CP, r: o.padR ?? CP.r };
  const y0 = o.y0 ?? 0, y1 = o.y1 ?? 1, iw = CW - P.l - P.r, ih = CH - P.t - P.b;
  const sx = x => P.l + (x - o.x0) / ((o.x1 - o.x0) || 1) * iw, sy = y => P.t + (1 - (y - y0) / ((y1 - y0) || 1)) * ih;
  const f = v => +v.toFixed(1);
  const path = pts => { let d = '', pen = false; for (const p of pts) { if (!p) { pen = false; continue; } d += (pen ? 'L' : 'M') + f(sx(p[0])) + ' ' + f(sy(p[1])); pen = true; } return d; };
  const ty = (o.yTicks || []).map(([y]) => sy(y));
  const grid = (o.yTicks || []).map(([y, t]) => `<line class="ch-g" x1="${P.l}" x2="${CW - P.r}" y1="${f(sy(y))}" y2="${f(sy(y))}"/><text class="ch-t" x="${P.l - 7}" y="${f(sy(y)) + 3.5}" text-anchor="end">${esc(t)}</text>`).join('');
  const xt = (o.xTicks || []).map(([x, t], i, a) => `<text class="ch-t" x="${f(sx(x))}" y="${CH - 8}" text-anchor="${i === 0 ? 'start' : i === a.length - 1 ? 'end' : 'middle'}">${esc(t)}</text>`).join('');
  const bands = (o.bands || []).map(b => `<path d="${'M' + b.pts.map(p => f(sx(p[0])) + ' ' + f(sy(p[2]))).join('L') + 'L' + b.pts.slice().reverse().map(p => f(sx(p[0])) + ' ' + f(sy(p[1]))).join('L')}Z" fill="${b.color}" opacity=".12"/>`).join('');
  const areas = (o.areas || []).map((a, i) => { const pts = a.pts.filter(Boolean); if (pts.length < 2) return '';
    return `<defs><linearGradient id="${id}a${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a.color}" stop-opacity=".18"/><stop offset="1" stop-color="${a.color}" stop-opacity=".02"/></linearGradient></defs><path d="${path(pts)}L${f(sx(pts.at(-1)[0]))} ${f(P.t + ih)}L${f(sx(pts[0][0]))} ${f(P.t + ih)}Z" fill="url(#${id}a${i})"/>`; }).join('');
  // 参考线文字：上方离最近的网格线不足 14 时放到线下方
  const href = (o.hrefs || []).map(r => { const yy = sy(r.y), room = Math.min(yy - P.t, ...ty.filter(t => t < yy - .5).map(t => yy - t)); const ly = room >= 14 ? yy - 5 : yy + 12;
    return `<line class="ch-r" x1="${P.l}" x2="${CW - P.r}" y1="${f(yy)}" y2="${f(yy)}"/><text class="ch-t ch-rl" x="${CW - P.r}" y="${f(ly)}" text-anchor="end">${esc(r.label)}</text>`; }).join('');
  const vref = (o.vrefs || []).map(r => `<line class="ch-r" x1="${f(sx(r.x))}" x2="${f(sx(r.x))}" y1="${P.t}" y2="${P.t + ih}"/><text class="ch-t ch-rl" x="${f(sx(r.x)) - 4}" y="${P.t + ih - 5}" text-anchor="end">${esc(r.label)}</text>`).join('');
  const lines = (o.lines || []).map(l => `<path d="${path(l.pts)}" fill="none" stroke="${l.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" opacity="${l.op ?? 1}"/>`).join('');
  const singleDots = (o.lines || []).flatMap(l => {
    const pts = l.pts.filter(Boolean); if (pts.length !== 1) return [];
    const [x, y] = pts[0]; if ((o.dots || []).some(d => Math.abs(d.x - x) < 1e-6 && Math.abs(d.y - y) < 1e-6)) return [];
    return [{ x, y, color: l.color }];
  });
  const dots = [...(o.dots || []), ...singleDots].map(d => `<circle cx="${f(sx(d.x))}" cy="${f(sy(d.y))}" r="4.5" fill="${d.hollow ? 'var(--surface)' : d.color}" stroke="${d.hollow ? d.color : 'var(--surface)'}" stroke-width="2"/>`).join('');
  const guides = (o.guides || []).map(g => `<line class="ch-gd" x1="${f(sx(g.x))}" x2="${f(sx(g.x))}" y1="${f(sy(g.y) + 5)}" y2="${f(P.t + ih)}"/>`).join('');
  const notes = (o.notes || []).map(n => `<text class="ch-t ch-nt${n.strong ? ' s' : ''}" x="${f(sx(n.x) + (n.dx || 0))}" y="${f(sy(n.y) + (n.dy || 0))}" text-anchor="${n.anchor || 'start'}">${esc(n.text)}</text>`).join('');
  Charts.reg.set(id, { o, sx, sy, ih, t: P.t });
  return `<figure class="ch" data-ch="${id}" tabindex="0" role="img" aria-label="${esc(o.label || '')}"><svg viewBox="0 0 ${CW} ${CH}" preserveAspectRatio="xMidYMid meet">${grid}${areas}${bands}${href}${vref}${guides}${lines}${dots}${notes}<line class="ch-x" x1="0" x2="0" y1="${P.t}" y2="${P.t + ih}" visibility="hidden"/>${xt}</svg><div class="ch-tip" hidden></div></figure>`;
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
