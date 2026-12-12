/* ============ Markdown + 公式 ============ */
/* 渲染结果缓存：同样的公式（重绘、切卡片时反复出现）不再重新排版；最多留 500 条，满了先丢最早的 */
const TEXC = new Map();
const TEX_SYM = { times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', infty: '∞', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐', pi: 'π', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω', sum: '∑', prod: '∏', int: '∫', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', cup: '∪', cap: '∩', forall: '∀', exists: '∃', partial: '∂', nabla: '∇', ldots: '…', cdots: '⋯', circ: '°' };
const TEX_SUB = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉' };
function prettyTexFallback(src) {
  let s = String(src || '').trim();
  if (!s) return '';
  s = s.replace(/\\(?:left|right)\b/g, '').replace(/\\(?:,|;|quad|qquad|\s)/g, ' ');
  s = s.replace(/\\(?:mathrm|text|operatorname|mathbf|boldsymbol|mathit)\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\frac\{((?:[^{}]|\{[^{}]*\})*)\}\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, a, b) => {
    const x = a.trim(), y = b.trim();
    return `${/[+\-*/\s]/.test(x) ? `(${x})` : x}/${/[+\-*/\s]/.test(y) ? `(${y})` : y}`;
  });
  s = s.replace(/\\sqrt\{([^{}]*)\}/g, '√($1)');
  s = s.replace(/\\([a-zA-Z]+)/g, (_, c) => TEX_SYM[c] ?? c);
  s = s.replace(/_\{?([0-9]+)\}?/g, (_, d) => [...d].map(c => TEX_SUB[c] || c).join(''));
  return s.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}
function tex(src, display) {
  if (window.katex) {
    const k = (display ? 'D' : 'I') + src; let v = TEXC.get(k); if (v !== undefined) return v;
    try { v = katex.renderToString(src, { output: 'htmlAndMathml', displayMode: display, throwOnError: false, strict: false }); TEXC.set(k, v); if (TEXC.size > 500) TEXC.delete(TEXC.keys().next().value); return v; } catch {}
  }
  return `<code class="tex">${esc(prettyTexFallback(src))}</code>`;
}
const CALLOUT = { analogy: ['打个比方', 'spark'], key: ['重点', 'star'], example: ['例题', 'pen'], warn: ['易错', 'alert'], exam: ['怎么考', 'target'], tip: ['记忆', 'bulb'], why: ['为什么', 'chat'], note: ['补充', 'list'] };
function callout(ty, ttl, body) { const k = CALLOUT[ty] ? ty : 'note', [l, ic] = CALLOUT[k]; return `<div class="co co-${k}"><div class="coh">${tileIco(ic)}<span>${esc(ttl.trim() || l)}</span></div><div class="cob md">${md(body.trim())}</div></div>`; }
function renderMdImg(alt, rawSrc, title = '', inline = false) {
  const cleanSrc = String(rawSrc || '').trim().replace(/^<(.+)>$/, '$1');
  const safe = safeImgSrc(cleanSrc);
  const altTxt = String(alt || '').trim();
  const titleTxt = String(title || '').trim();
  if (!safe) return esc(altTxt || titleTxt || '');
  let attr;
  if (safe.startsWith('asset:')) attr = `data-cimg="${esc(safe.slice(6))}"`;
  else if (safe.startsWith('img:')) attr = `data-nimg="${esc(safe.slice(4))}"`;
  else attr = `src="${esc(safe)}"`;
  const capRaw = titleTxt || altTxt;
  const cap = capRaw && !/^(?:配图|image|img)$/i.test(capRaw) ? capRaw : '';
  const imgTag = `<img ${inline ? 'class="cimg-inl" ' : ''}${attr} alt="${esc(altTxt || cap || '插图')}" loading="lazy" decoding="async">`;
  if (inline) return imgTag;
  return `<figure class="cfig">${imgTag}${cap ? `<figcaption>${esc(cap)}</figcaption>` : ''}</figure>`;
}
const MDC = new Map(), PLAINC = new Map(), PREVC = new Map();
let mdSlotSeq = 0;
function clozeCount(q) {
  const s = String(q || '')
    .replace(/```([^\n]*)\n([\s\S]*?)```/g, (m, lang) => (typeof Viz !== 'undefined' && Viz.has(lang.trim()) ? m : ''))
    .replace(/`[^`\n]+`/g, '')
    .replace(/\$\$[\s\S]+?\$\$|\$[^\$\n]+?\$/g, '');
  return (s.match(/\{\{[\s\S]+?\}\}/g) || []).length;
}
function md(src, opt = {}) {
  const raw = String(src ?? ''), cacheable = !opt.cloze && !raw.includes('```') && (window.katex || !raw.includes('$'));
  const ck = cacheable ? (opt.inline ? 'I' : 'B') + raw : '';
  if (ck) { const hit = MDC.get(ck); if (hit !== undefined) return hit; }
  const seq = ++mdSlotSeq, mark = `\u0000${seq}:`, slotRe = new RegExp(`\\u0000${seq}:(\\d+)\\u0000`, 'g');
  const slots = [], put = html => `${mark}${slots.push(html) - 1}\u0000`;
  let s = raw.replace(/\r/g, '');
  { const fences = s.match(/^[ \t>]*```/gm) || []; if (fences.length % 2) { const i = s.lastIndexOf('```'), lang = (s.slice(i + 3).match(/^(\w+)/) || [])[1]; if (lang && Viz.has(lang)) s = s.slice(0, i) + '\n' + put('<div class="viz-wait"><span class="spin"></span>正在画图…</div>') + '\n'; } }
  let cz = 0;
  const nextCz = () => cz++;
  s = s.replace(/^>[ \t]*\[!(\w+)\][ \t]*(.*)\n?((?:^>.*(?:\n|$))*)/gm, (_, ty, ttl, body) => '\n' + put(callout(ty, ttl, body.replace(/^>[ \t]?/gm, ''))) + '\n');
  s = s.replace(/```([^\n]*)\n([\s\S]*?)```/g, (_, lang, code) => '\n' + put(Viz.has(lang.trim()) ? Viz.render(lang.trim(), code, opt.cloze ? { ...opt, nextCz } : opt) : `<pre class="${lang.trim() === 'diagram' ? 'fig' : ''}"><code>${esc(code.replace(/\n$/, ''))}</code></pre>`) + '\n');
  s = s.replace(/`([^`\n]+)`/g, (_, c) => put(`<code>${esc(c)}</code>`));
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => '\n' + put(`<div class="mblock">${tex(t.trim(), true)}</div>`) + '\n');
  s = s.replace(/\$([^\$\n]+?)\$/g, (_, t) => put(tex(t, false)));
  s = s.replace(/\{\{([\s\S]+?)\}\}/g, (_, a) => opt.cloze ? put(`<span class="cz${opt.revealAll || opt.revealed?.has(cz) ? ' on' : ''}" data-act="cz" data-i="${cz++}"><span class="cza">${md(a, { inline: true })}</span></span>`) : put(`<mark>${md(a, { inline: true })}</mark>`));
  if (!opt.inline) s = s.replace(/^[ \t]*!\[([^\]\n]*)\]\(([^)\n]+?)(?:[ \t]+"([^"\n]*)")?[ \t]*\)[ \t]*$/gm, (_, a, u, t) => '\n' + put(renderMdImg(a, u, t, false)) + '\n');
  s = s.replace(/!\[([^\]\n]*)\]\(([^)\n]+?)(?:[ \t]+"([^"\n]*)")?[ \t]*\)/g, (_, a, u, t) => put(renderMdImg(a, u, t, true)));
  s = esc(s);
  const inl = t => t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/==([^=]+)==/g, '<mark>$1</mark>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  let html;
  if (opt.inline) html = inl(s).replace(/\n/g, '<br>');
  else {
    const lines = s.split('\n'), out = []; let i = 0;
    const isSep = l => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
    const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(x => inl(x.trim()));
    const ul = /^\s*[-*]\s+/, ol = /^\s*\d+[.)]\s+/, slot = l => /^\u0000\d+:\d+\u0000$/.test(l.trim());
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { i++; continue; }
      if (slot(l)) { out.push(l.trim()); i++; continue; }
      if (l.trim().startsWith('|') && i + 1 < lines.length && isSep(lines[i + 1])) {
        const head = cells(l); i += 2; const rows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]));
        out.push(`<div class="tbl"><table><thead><tr>${head.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
        continue;
      }
      if (ul.test(l) || ol.test(l)) {
        const ordered = ol.test(l) && !ul.test(l), re = ordered ? ol : ul, items = [];
        while (i < lines.length && (re.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
          const ln = lines[i], last = items[items.length - 1];
          if (re.test(ln) && !(/^\s{2,}/.test(ln) && items.length)) items.push({ t: ln.replace(re, ''), sub: [] });
          else if (/^\s{2,}(?:[-*]|\d+[.)])\s+/.test(ln)) last.sub.push(ln.trim().replace(/^(?:[-*]|\d+[.)])\s+/, ''));
          else if (last.sub.length) last.sub[last.sub.length - 1] += '<br>' + ln.trim(); else last.t += '<br>' + ln.trim();
          i++;
        }
        const li = t => { const m = t.match(/^\[([ xX])\]\s+/); return m ? `<li class="tdo${m[1] === ' ' ? '' : ' on'}"><span class="tdk"></span>${inl(t.slice(m[0].length))}` : `<li>${inl(t)}`; };
        out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(x => `${li(x.t)}${x.sub.length ? `<ul class="sub">${x.sub.map(y => `<li>${inl(y)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`);
        continue;
      }
      if (/^#{1,4}\s/.test(l)) { out.push(`<h4>${inl(l.replace(/^#+\s/, ''))}</h4>`); i++; continue; }
      if (/^&gt;\s?/.test(l)) { const q = []; while (i < lines.length && /^&gt;\s?/.test(lines[i])) q.push(lines[i++].replace(/^&gt;\s?/, '')); out.push(`<blockquote>${inl(q.join('<br>'))}</blockquote>`); continue; }
      const p = []; while (i < lines.length && lines[i].trim() && !slot(lines[i]) && !(ul.test(lines[i]) || ol.test(lines[i])) && !lines[i].trim().startsWith('|')) p.push(lines[i++]);
      if (!p.length) { out.push(`<p>${inl(lines[i++])}</p>`); continue; }
      out.push(`<p>${inl(p.join('<br>'))}</p>`);
    }
    html = out.join('');
  }
  for (let k = 0; k < 3 && html.includes(mark); k++) html = html.replace(slotRe, (_, n) => slots[n]);
  if (ck) { MDC.set(ck, html); if (MDC.size > 300) MDC.delete(MDC.keys().next().value); }
  return html;
}
function plain(s) {
  const k = String(s || ''); if (!k) return '';
  let v = PLAINC.get(k); if (v !== undefined) return v;
  v = k.split('\n').map(l => l.replace(/^\s*>\s*\[!\w+\]\s*/, '').replace(/^\s*(?:[-*]|\d+[.)]|#{1,4}|>)\s+(?:\[[ xX]\]\s+)?/, '').replace(/^\s*\|?[\s:|-]+\|?\s*$/, '')).join(' ')
    .replace(/```[\s\S]*?```/g, ' ').replace(/!\[([^\]\n]*)\]\([^)\n]+\)/g, ' $1 ')
    .replace(/\$\$([\s\S]+?)\$\$|\$([^\$\n]+?)\$/g, (_, a, b) => prettyTexFallback(a ?? b))
    .replace(/\\(?:mathrm|text|operatorname)\{([^}]*)\}/g, '$1').replace(/\\([a-zA-Z]+)/g, '$1').replace(/[{}]/g, '')
    .replace(/\*\*/g, '').replace(/`|==(?=\S)|\|/g, ' ').replace(/\s+/g, ' ').trim();
  PLAINC.set(k, v); if (PLAINC.size > 400) PLAINC.delete(PLAINC.keys().next().value);
  return v;
}
function previewHTML(src, maxLen = 80) {
  const raw = String(src || ''); if (!raw) return '';
  const cacheable = window.katex || !raw.includes('$'), ck = cacheable ? maxLen + ':' + raw : '';
  if (ck) { const hit = PREVC.get(ck); if (hit !== undefined) return hit; }
  const maths = [];
  let s = raw.replace(/\r/g, '')
    .replace(/```([^\n]*)\n([\s\S]*?)```/g, (_, lang) => /^(plot|graph|tree|cells|seq)$/i.test(lang.trim()) ? ' [图示] ' : ' [代码] ')
    .replace(/!\[([^\]\n]*)\]\([^)\n]+\)/g, (_, a) => { const alt = a.trim(); return alt && alt !== '配图' ? ` ${alt} ` : ' [图] '; })
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => `\u0000M${maths.push(t.trim()) - 1}\u0000`)
    .replace(/\$([^\$\n]+?)\$/g, (_, t) => `\u0000M${maths.push(t.trim()) - 1}\u0000`);
  s = s.split('\n').map(l => l.replace(/^\s*>\s*\[!\w+\]\s*/, '').replace(/^\s*(?:[-*]|\d+[.)]|#{1,4}|>)\s+(?:\[[ xX]\]\s+)?/, '').replace(/^\s*\|?[\s:|-]+\|?\s*$/, '')).join(' ')
    .replace(/\{\{([\s\S]+?)\}\}/g, '$1').replace(/`([^`\n]+)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/==([^=]+)==/g, '$1').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1$2')
    .replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
  const re = /\u0000M(\d+)\u0000/g; let out = '', used = 0, last = 0, m;
  while ((m = re.exec(s)) !== null) {
    if (m.index > last) {
      const seg = s.slice(last, m.index);
      if (used + seg.length > maxLen) { out += esc(seg.slice(0, Math.max(0, maxLen - used))) + '…'; used = maxLen; break; }
      out += esc(seg); used += seg.length;
    }
    const expr = maths[+m[1]], vis = Math.max(1, prettyTexFallback(expr).length);
    if (used > 0 && used + vis > maxLen + 6) { out += '…'; used = maxLen; break; }
    out += tex(expr, false); used += vis; last = re.lastIndex;
  }
  if (used < maxLen && last < s.length) {
    const rest = s.slice(last);
    out += used + rest.length > maxLen ? esc(rest.slice(0, Math.max(0, maxLen - used))) + '…' : esc(rest);
  }
  if (ck) { PREVC.set(ck, out); if (PREVC.size > 400) PREVC.delete(PREVC.keys().next().value); }
  return out;
}
