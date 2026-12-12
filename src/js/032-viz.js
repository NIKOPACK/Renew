/* ============ 内置作图：函数图像、流程图/关系图、树、数组与链表 ============ */
/* Markdown 代码块的语言名决定图的种类，渲染成跟随主题配色的 SVG（离线可用，不执行任何外部代码）：
   ```plot   函数曲线、数据折线、柱状图、参考线
   ```graph  流程图、有向图、无向带权图（自动分层布局；全是无向边时环形布局）
   ```tree   树、二叉树（缩进表示父子，- 表示空孩子）
   ```cells  数组、链表、栈、指令格式、指针标注
   语法见 docs/content-format.md。解析出错时退回显示源文本。 */
const Viz = (() => {
  let uid = 0, czCtx = null;
  const FS = 13;
  const stripCz = s => String(s).replace(/\{\{([\s\S]+?)\}\}/g, '$1');
  const cjk = c => /[⺀-鿿豈-﫿＀-￯　-〿]/.test(c);
  const tw = (s, fs = FS) => [...stripCz(s)].reduce((w, c) => w + (cjk(c) ? fs : /[A-Z0-9mwMW@%]/.test(c) ? fs * .64 : fs * .55), 0);
  const X = s => esc(s);
  const r1 = n => Math.round(n * 10) / 10;
  const COLORS = ['var(--accent)', 'var(--bad)', 'var(--good)', 'var(--warn)', '#7654bd', '#20759c'];
  const svg = (w, h, body, cls) => `<svg class="vz ${cls}" viewBox="-8 -6 ${r1(w + 16)} ${r1(h + 12)}" width="${r1(w + 16)}" height="${r1(h + 12)}" style="max-width:100%;height:auto" role="img" xmlns="http://www.w3.org/2000/svg" font-size="${FS}">${body}</svg>`;
  const arrowDef = id => `<defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1L10 5L0 9z" fill="var(--ink-2)"/></marker></defs>`;
  const label = (x, y, s, o = {}) => {
    const raw = String(s);
    if (czCtx && /\{\{([\s\S]+?)\}\}/.test(raw)) {
      const clean = stripCz(raw), i = czCtx.next(); czCtx.count++;
      const on = czCtx.revealAll || !!czCtx.revealed?.has(i);
      const fs = o.fs || FS, w = Math.max(26, tw(clean, fs) + 12), hh = fs + 8, a = o.a || 'middle';
      const rx = a === 'start' ? x - 4 : a === 'end' ? x - w + 4 : x - w / 2, ry = y - hh / 2;
      return `<g class="vz-cz${on ? ' on' : ''}" data-vcz="${i}"${czCtx.card ? ' data-cz-card="1"' : ''} role="button" tabindex="0" aria-label="点击查看答案"><rect class="vz-cz-m" x="${r1(rx)}" y="${r1(ry)}" width="${r1(w)}" height="${r1(hh)}" rx="5"/><text class="vz-cz-q" x="${r1(rx + w / 2)}" y="${r1(y)}" text-anchor="middle" dominant-baseline="central" font-size="${r1(Math.max(10, fs - 1))}">?</text><text class="vz-cz-t" x="${r1(x)}" y="${r1(y)}" text-anchor="${a}" dominant-baseline="${o.b || 'central'}"${o.fs ? ` font-size="${o.fs}"` : ''}>${X(clean)}</text></g>`;
    }
    return `<text x="${r1(x)}" y="${r1(y)}" text-anchor="${o.a || 'middle'}" dominant-baseline="${o.b || 'central'}"${o.cls ? ` class="${o.cls}"` : ''}${o.fs ? ` font-size="${o.fs}"` : ''}${o.fill ? ` fill="${o.fill}"` : ''}>${X(raw)}</text>`;
  };

  /* ---------- 安全的表达式解析（不使用 eval） ----------
     compile(src, ctx) 得到 f(x, s)：x 是自变量（也可以写 n、t），s 是滑块参数的当前取值。
     ctx.vars：允许出现的参数名；ctx.curves：已定义的曲线，可写 f1(u) 求第 1 条曲线在 u 处的值、
     f1'(u) 求它的导数、I1(a,b) 求它在 [a,b] 上的定积分；ctx.used 记录用到了哪些参数 */
  const FN = Object.assign(Object.create(null), { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, exp: Math.exp, ln: Math.log, log: Math.log10, lg: Math.log10, log2: Math.log2, log10: Math.log10, sqrt: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round, min: Math.min, max: Math.max, pow: Math.pow, sign: Math.sign, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh });
  const CONST = Object.assign(Object.create(null), { pi: Math.PI, e: Math.E });
  const RESERVED = n => n in FN || n in CONST || /^(x|n|t|[fI]\d+)$/.test(n);
  /* 复合辛普森求积；被积函数无定义的点按 0 计 */
  function integ(f, a, b, s) {
    if (!isFinite(a) || !isFinite(b)) return NaN; if (a === b) return 0;
    const n = 200, h = (b - a) / n, v = x => { const y = f(x, s); return isFinite(y) ? y : 0; };
    let sum = v(a) + v(b); for (let i = 1; i < n; i++) sum += v(a + i * h) * (i % 2 ? 4 : 2);
    return sum * h / 3;
  }
  function compile(src, ctx = {}) {
    const t = String(src).replace(/×|·/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi').replace(/\*\*/g, '^').replace(/[’′]/g, "'").match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-zA-Z_]\w*|[-+*/^(),']/g) || [];
    let i = 0; const peek = () => t[i], next = () => t[i++];
    const need = c => { if (next() !== c) throw new Error('表达式有误：' + src); };
    const startsPrimary = c => c && (c === '(' || /^[a-zA-Z_\d.]/.test(c));
    const args = () => { need('('); const a = [expr()]; while (peek() === ',') { next(); a.push(expr()); } need(')'); return a; };
    function expr() { let a = term(); while (peek() === '+' || peek() === '-') { const op = next(), b = term(), l = a; a = op === '+' ? (x, s) => l(x, s) + b(x, s) : (x, s) => l(x, s) - b(x, s); } return a; }
    function term() { let a = unary(); for (;;) { if (peek() === '*' || peek() === '/') { const op = next(), b = unary(), l = a; a = op === '*' ? (x, s) => l(x, s) * b(x, s) : (x, s) => l(x, s) / b(x, s); } else if (startsPrimary(peek())) { const b = unary(), l = a; a = (x, s) => l(x, s) * b(x, s); } else return a; } }
    function unary() { if (peek() === '-') { next(); const a = unary(); return (x, s) => -a(x, s); } if (peek() === '+') { next(); return unary(); } return power(); }
    function power() { const a = primary(); if (peek() === '^') { next(); const b = unary(); return (x, s) => Math.pow(a(x, s), b(x, s)); } return a; }
    function primary() {
      const c = next(); if (c == null) throw new Error('表达式不完整：' + src);
      if (c === '(') { const a = expr(); need(')'); return a; }
      if (/^[\d.]/.test(c)) { const v = parseFloat(c); return () => v; }
      if (c === 'x' || c === 'n' || c === 't') return x => x;
      if (ctx.vars?.has(c)) { ctx.used?.add(c); return (x, s) => s[c]; }
      if (c in CONST) { const v = CONST[c]; return () => v; }
      if (c in FN) { const f = FN[c], a = args(); return (x, s) => f(...a.map(g => g(x, s))); }
      const m = /^([fI])(\d+)$/.exec(c);
      if (m && ctx.curves) {
        const k = +m[2] - 1, cv = ctx.curves[k];
        if (!cv || (ctx.self != null && k >= ctx.self)) throw new Error(`${c} 只能引用前面已经写出的曲线`);
        cv.used.forEach(u => ctx.used?.add(u));
        if (m[1] === 'I') { const a = args(); if (a.length !== 2) throw new Error(`${c}(a,b) 需要两个参数`); return (x, s) => integ(cv.at, a[0](x, s), a[1](x, s), s); }
        const der = peek() === "'" ? (next(), true) : false, [a] = args();
        if (der) return (x, s) => { const u = a(x, s), h = 1e-4 * Math.max(1, Math.abs(u)); return (cv.at(u + h, s) - cv.at(u - h, s)) / (2 * h); };
        return (x, s) => cv.at(a(x, s), s);
      }
      throw new Error('不认识的符号：' + c);
    }
    const f = expr(); if (i < t.length) throw new Error('表达式有误：' + src); return f;
  }
  const num = s => { const v = compile(s)(0); if (!isFinite(v)) throw new Error('数值有误：' + s); return v; };
  function ticks(a, b, n = 5) {
    if (!isFinite(a) || !isFinite(b)) return [];
    if (b < a) [a, b] = [b, a];
    if (a === b) return [a];
    const span = b - a, raw = span / Math.max(1, n), p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    const step = (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
    if (!isFinite(step) || step <= 0) return [a, b];
    const out = [], start = Math.ceil(a / step - 1e-9) * step;
    for (let i = 0; i < 64; i++) {
      const v = start + i * step;
      if (v > b + step * 1e-6) break;
      if (out.length && v <= out[out.length - 1]) break;
      out.push(Math.abs(v) < 1e15 ? +v.toFixed(10) : v);
    }
    return out.length ? out : [a, b];
  }
  const fmtN = v => Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v) ? v.toExponential(0) : String(+v.toFixed(3));
  /* 括号里的坐标对 (a, b)：支持嵌套括号和函数调用，如 (k, f1(k))；返回坐标表达式和剩下的文字 */
  function pairs(str) {
    const out = []; let rest = '', i = 0;
    while (i < str.length) {
      if (str[i] !== '(') { rest += str[i++]; continue; }
      let d = 0, j = i, cut = -1;
      for (; j < str.length; j++) { const c = str[j]; if (c === '(') d++; else if (c === ')' && --d === 0) break; else if (c === ',' && d === 1 && cut < 0) cut = j; }
      if (j >= str.length || cut < 0) { rest += str.slice(i); break; }
      out.push([str.slice(i + 1, cut).trim(), str.slice(cut + 1, j).trim()]); i = j + 1;
    }
    return { pts: out, rest: rest.trim() };
  }
  const range = s => { const r = String(s).match(/^\s*(.+?)\s*\.\.\s*(.+?)\s*$/); if (!r) throw new Error('范围写法：a..b'); return [r[1], r[2]]; };
  const bang = s => { const t = s.trim(), on = /[!！]$/.test(t); return { text: on ? t.slice(0, -1).trim() : t, warn: on }; };

  /* ---------- plot：先解析成规格（两遍：先收集滑块参数和曲线，再编译引用它们的表达式），再按参数取值画 ---------- */
  function parsePlot(src) {
    const P = { series: [], refs: [], notes: [], pts: [], segs: [], fills: [], bands: [], sliders: [], vals: [], hints: [], rev: 0, xr: null, yr: null, xl: '', yl: '', bars: null, grid: true, xt: null, yt: true };
    const rows = [];
    for (const raw of String(src).split('\n')) {
      const line = raw.trim(); if (!line || line.startsWith('#')) continue;
      const m = line.match(/^(\w+)\s*[:：]?\s*(.*)$/); if (!m) continue;
      if (m[1] === 'slider') {
        const q = m[2].match(/^([a-zA-Z]\w*)\s+(.+?)\s*\.\.\s*(\S+?)(?:\s*=\s*(\S+?))?\s*(?:\|\s*(.*))?$/);
        if (!q) throw new Error('滑块写法：slider k 0..10 = 2 | 说明');
        if (RESERVED(q[1])) throw new Error('滑块名不能用 ' + q[1]);
        if (P.sliders.length >= 3) throw new Error('一张图最多 3 个滑块');
        const a = num(q[2]), b = num(q[3]); if (!(b > a)) throw new Error('滑块范围要从小到大');
        P.sliders.push({ name: q[1], a, b, v: q[4] ? Math.min(b, Math.max(a, num(q[4]))) : (a + b) / 2, label: (q[5] || '').trim() });
      } else rows.push([m[1], m[2]]);
    }
    const vars = new Set(P.sliders.map(s => s.name)), curves = [];
    const C = (e, self) => { const used = new Set(), fn = compile(e, { vars, curves, self, used }); fn.dyn = used.size > 0; fn.used = used; return fn; };
    // 第一遍按顺序编译曲线（曲线只能引用前面的曲线），记下每个 fill 前面是哪条曲线；第二遍再编译点、读数等，它们可以引用任何一条曲线
    const later = [];
    for (const [k, rest] of rows) {
      if (k === 'fill') { const fm = rest.match(/^f(\d+)\b\s*/); later.push([k, fm ? rest : (curves.length ? `f${curves.length} ${rest}` : rest)]); continue; }
      if (k !== 'f' && k !== 'p' && k !== 's' && k !== 'x' && k !== 'y') { later.push([k, rest]); continue; }
      if (k === 'x' || k === 'y') { const r = rest.match(/^(\S+?)\s*\.\.\s*(\S+)\s*(.*)$/); if (!r) throw new Error('范围写法：x 0..10 标签'); const v = [num(r[1]), num(r[2])]; if (k === 'x') { P.xr = v; P.xl = r[3]; } else { P.yr = v; P.yl = r[3]; } }
      else if (k === 'f') {
        const q = rest.includes('|') ? rest.split('|') : (rest.match(/^(.+?)\s+([^\x00-\x7f].*)$/) || ['', rest, '']).slice(1);
        let ex = q[0], dom = null; const dm = ex.match(/@\s*(\S+?)\s*\.\.\s*(\S+)\s*$/); if (dm) { dom = [num(dm[1]), num(dm[2])]; ex = ex.slice(0, dm.index); }
        const name = (q[1] || '').trim(), prev = P.series[P.series.length - 1], fn = C(ex, curves.length);
        const at = (u, s) => dom && (u < dom[0] - 1e-9 || u > dom[1] + 1e-9) ? NaN : fn(u, s);
        const sr = { kind: 'f', fn, dom, name: name === '-' ? '' : name, hide: name === '-', cont: !!(dom && !name && prev && prev.kind === 'f' && prev.dom), at, used: fn.used };
        P.series.push(sr); curves.push(sr);
      }
      else if (k === 'p' || k === 's') { const pts = [...rest.matchAll(/\(?\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)?/g)].map(q => [+q[1], +q[2]]); const name = rest.replace(/\(?\s*-?[\d.]+\s*,\s*-?[\d.]+\s*\)?/g, '').trim(); P.series.push({ kind: k, pts, name }); }
    }
    for (const [k, rest] of later) {
      if (k === 'h' || k === 'v') { const [a, ...nm] = rest.split(/\s+/); P.refs.push({ k, fn: C(a), name: nm.join(' ') }); }
      else if (k === 't') { const { pts: [p], rest: s } = pairs(rest); if (p && s) P.notes.push({ x: C(p[0]), y: C(p[1]), s }); }
      else if (k === 'pt') { const { pts: [p], rest: s } = pairs(rest); if (!p) throw new Error('点的写法：pt (x, y) 名称'); const b = bang(s), x = C(p[0]), y = C(p[1]); P.pts.push({ x, y, s: b.text, warn: b.warn, dyn: x.dyn || y.dyn }); }
      else if (k === 'seg') { const { pts: q, rest: s } = pairs(rest); if (q.length < 2) throw new Error('线段写法：seg (x1, y1) (x2, y2)'); P.segs.push({ q: q.slice(0, 2).map(p => [C(p[0]), C(p[1])]), s }); }
      else if (k === 'fill') { const fm = rest.match(/^f(\d+)\b\s*/), cv = fm ? curves[+fm[1] - 1] : curves[curves.length - 1], rr = fm ? rest.slice(fm[0].length) : rest; if (!cv) throw new Error('fill 要写在曲线 f 的后面，或写成 fill f1 0..k'); const r = rr.trim() ? range(rr).map(e => C(e)) : null; P.fills.push({ cv, r }); }
      else if (k === 'band') { const [rg, ...tx] = rest.split('|'), r = range(rg), b = bang(tx.join('|')); P.bands.push({ a: C(r[0]), b: C(r[1]), s: b.text, warn: b.warn }); }
      else if (k === 'val') { const j = rest.lastIndexOf('='); if (j < 1) throw new Error('读数写法：val 名称 = 表达式'); P.vals.push({ label: rest.slice(0, j).trim(), fn: C(rest.slice(j + 1)) }); }
      else if (k === 'hint') { const [rg, ...tx] = rest.split('|'), r = range(rg); P.hints.push({ a: num(r[0]), b: num(r[1]), s: tx.join('|').trim() }); }
      else if (k === 'rev') { const n = parseInt(rest, 10) || 1; if (!curves[n - 1]) throw new Error('rev 要写在曲线 f 的后面'); P.rev = n; }
      else if (k === 'bar') { P.bars = rest.split(/[|，]|\s+(?![^(]*\))/).map(x => x.trim()).filter(Boolean).map(x => { const i = Math.max(x.lastIndexOf(':'), x.lastIndexOf('：')); if (i < 1) throw new Error('柱状图写法：bar 名称:数值 | 名称:数值'); return { l: x.slice(0, i).trim(), v: num(x.slice(i + 1)) }; }); }
      else if (k === 'xt') P.xt = /^(off|no|0)$/i.test(rest) ? [] : rest.split(/\s*[|，]\s*|\s*,\s*(?![^(]*\))/).map(s => { const i = s.indexOf(':'); return i > 0 ? { at: num(s.slice(0, i)), s: s.slice(i + 1).trim() } : { s }; });
      else if (k === 'grid') P.grid = !/^(off|no|0)$/i.test(rest);
      else if (k === 'yt') P.yt = !/^(off|no|0)$/i.test(rest);
    }
    return P;
  }
  const plotVals = P => Object.fromEntries(P.sliders.map(s => [s.name, s.v]));
  const plotX = P => { const xs = []; P.series.forEach(s => s.pts && s.kind !== 'f' && s.pts.forEach(p => xs.push(p[0]))); return P.xr || (xs.length ? [Math.min(...xs), Math.max(...xs)] : [0, 10]); };
  const safe = (f, s, x = 0) => { try { const v = f(x, s); return isFinite(v) ? v : NaN; } catch { return NaN; } };

  function drawPlot(P, s = plotVals(P)) {
    const { series, refs, bars } = P, xl = P.xl, yl = P.yl;
    const W = 340, H = 220, L = 44, R = 14, T = yl || bars ? 30 : 16, B = 38, pw = W - L - R, ph = H - T - B, id = 'vz' + (++uid);
    if (bars) {
      const min = Math.min(...bars.map(b => b.v), 0), max = Math.max(...bars.map(b => b.v), 0);
      const autoY0 = min < 0 ? min * 1.12 : 0, autoY1 = max > 0 ? max * 1.12 : (min < 0 ? 0 : 1);
      const [y0, y1] = P.yr || [autoY0, autoY1], bw = pw / bars.length;
      const Y = v => T + ph - (v - y0) / (y1 - y0 || 1) * ph;
      const base = Math.min(Math.max(0, y0), y1), baseY = Y(base);
      let g = ticks(y0, y1).map(v => `<line x1="${L}" x2="${W - R}" y1="${r1(Y(v))}" y2="${r1(Y(v))}" class="vz-grid"/>${label(L - 6, Y(v), fmtN(v), { a: 'end', cls: 'vz-tk' })}`).join('');
      g += bars.map((b, i) => {
        const x = L + i * bw + bw * .18, w = bw * .64, vy = Y(b.v);
        const ry = Math.min(vy, baseY), rh = Math.max(0, Math.abs(baseY - vy));
        const ly = b.v < base ? vy + 11 : vy - 8;
        return `<rect x="${r1(x)}" y="${r1(ry)}" width="${r1(w)}" height="${r1(rh)}" rx="3" fill="${b.v < base ? COLORS[1] : COLORS[0]}" opacity=".85"/>${label(x + w / 2, ly, fmtN(b.v), { cls: 'vz-tk' })}${label(x + w / 2, T + ph + 14, b.l, { cls: 'vz-tk' })}`;
      }).join('');
      g += `<line x1="${L}" x2="${W - R}" y1="${r1(baseY)}" y2="${r1(baseY)}" class="vz-ax"/>` + (yl ? label(L, 10, yl, { a: 'start', cls: 'vz-lb' }) : '');
      return svg(W, H, g, 'vz-plot');
    }
    const xr0 = plotX(P), xs = [...xr0]; refs.filter(r => r.k === 'v').forEach(r => xs.push(safe(r.fn, s)));
    const [x0, x1] = P.xr || [Math.min(...xs.filter(isFinite)), Math.max(...xs.filter(isFinite))];
    const samp = sr => { const out = [], [a, b] = sr.dom || [x0, x1]; for (let i = 0; i <= 240; i++) { const x = a + (b - a) * i / 240; out.push([x, safe(sr.fn, s, x)]); } return out; };
    const shown = series.filter(sr => !sr.hide), lines = shown.map(sr => ({ sr, pts: sr.kind === 'f' ? samp(sr) : sr.pts }));
    const pts = P.pts.map(p => ({ ...p, X: safe(p.x, s), Y: safe(p.y, s) })).filter(p => isFinite(p.X) && isFinite(p.Y));
    let ys = []; lines.forEach(l => l.pts.forEach(p => isFinite(p[1]) && ys.push(p[1]))); refs.filter(r => r.k === 'h').forEach(r => ys.push(safe(r.fn, s))); pts.forEach(p => ys.push(p.Y)); ys = ys.filter(isFinite);
    let [y0, y1] = P.yr || (ys.length ? [Math.min(...ys), Math.max(...ys)] : [0, 10]);
    if (!P.yr) { const pad = (y1 - y0) * .08 || 1; y0 = y0 >= 0 && y0 - pad < 0 ? 0 : y0 - pad; y1 += pad; }
    const Xp = x => L + (x - x0) / (x1 - x0 || 1) * pw, Yp = y => T + ph - (y - y0) / (y1 - y0 || 1) * ph;
    const cx = x => Math.max(L, Math.min(W - R, Xp(x))), cy = y => Math.max(T, Math.min(T + ph, Yp(y)));
    let g = `<defs><clipPath id="${id}c"><rect x="${L}" y="${T}" width="${pw}" height="${ph}"/></clipPath></defs>`;
    // 区间底色（如「此处无定义」）画在最下层
    P.bands.forEach(b => { const a = safe(b.a, s), z = safe(b.b, s); if (!isFinite(a) || !isFinite(z)) return; const l = cx(Math.min(a, z)), r = cx(Math.max(a, z)); if (r - l < .5) return; g += `<rect x="${r1(l)}" y="${T}" width="${r1(r - l)}" height="${ph}" class="vz-band${b.warn ? ' warn' : ''}"/>`; });
    const xtk = ticks(x0, x1, 6), ytk = ticks(y0, y1, 5), xtc = P.xt?.length && P.xt.every(t => t.at != null);
    const xgrid = xtc ? P.xt.map(t => t.at) : xtk;
    if (P.grid) g += ytk.map(v => `<line x1="${L}" x2="${W - R}" y1="${r1(Yp(v))}" y2="${r1(Yp(v))}" class="vz-grid"/>`).join('') + xgrid.filter(v => v >= x0 && v <= x1).map(v => `<line y1="${T}" y2="${T + ph}" x1="${r1(Xp(v))}" x2="${r1(Xp(v))}" class="vz-grid"/>`).join('');
    // 曲线下方的填充（可以随滑块变化，演示定积分的累积）
    P.fills.forEach(f => {
      const [da, db] = f.cv.dom || [x0, x1]; let a = da, b = db;
      if (f.r) { a = Math.max(da, Math.min(safe(f.r[0], s), safe(f.r[1], s))); b = Math.min(db, Math.max(safe(f.r[0], s), safe(f.r[1], s))); }
      if (!(b > a)) return; let d = '', run = [];
      const flush = () => { if (run.length > 1) d += `M${r1(Xp(run[0][0]))} ${r1(cy(0))}` + run.map(([x, y]) => `L${r1(Xp(x))} ${r1(cy(y))}`).join('') + `L${r1(Xp(run[run.length - 1][0]))} ${r1(cy(0))}Z`; run = []; };
      for (let i = 0; i <= 160; i++) { const x = a + (b - a) * i / 160, y = safe(f.cv.fn, s, x); if (isFinite(y)) run.push([x, y]); else flush(); }
      flush(); if (d) g += `<path d="${d}" class="vz-fill" clip-path="url(#${id}c)"/>`;
    });
    const ax = Math.min(Math.max(0, y0), y1), ay = Math.min(Math.max(0, x0), x1);
    g += `<line x1="${L}" x2="${W - R + 4}" y1="${r1(Yp(ax))}" y2="${r1(Yp(ax))}" class="vz-ax" marker-end="url(#${id}a)"/><line x1="${r1(Xp(ay))}" x2="${r1(Xp(ay))}" y1="${T + ph}" y2="${T - 6}" class="vz-ax" marker-end="url(#${id}a)"/>`;
    const xt = P.xt;
    g += (xt && !xt.length ? [] : xtc ? xt.filter(t => t.at >= x0 - 1e-9 && t.at <= x1 + 1e-9).map(t => label(Xp(t.at), T + ph + 13, t.s, { cls: 'vz-tk' })) : xt ? xt.map((t, i) => label(Xp(x0 + i * (x1 - x0) / Math.max(1, xt.length - 1)), T + ph + 13, t.s, { cls: 'vz-tk' })) : xtk.map(v => label(Xp(v), T + ph + 13, fmtN(v), { cls: 'vz-tk' }))).join('');
    if (P.yt) g += ytk.map(v => label(L - 6, Yp(v), fmtN(v), { a: 'end', cls: 'vz-tk' })).join('');
    if (xl) g += label(W - R, H - 6, xl, { a: 'end', cls: 'vz-lb' });
    if (yl) g += label(L - 2, 10, yl, { a: 'start', cls: 'vz-lb' });
    const rv = refs.map(r => ({ ...r, v: safe(r.fn, s) })).filter(r => isFinite(r.v));
    rv.forEach(r => { g += r.k === 'h' ? `<line x1="${L}" x2="${W - R}" y1="${r1(Yp(r.v))}" y2="${r1(Yp(r.v))}" class="vz-ref"/>` : `<line y1="${T}" y2="${T + ph}" x1="${r1(Xp(r.v))}" x2="${r1(Xp(r.v))}" class="vz-ref"/>`; });
    let leg = '', ly = T + 4, ci = -1, lw = 0;
    lines.forEach(({ sr, pts: sp }) => {
      if (!sr.cont) ci++; const c = COLORS[ci % COLORS.length]; let d = '', pen = false;
      const q = sr.kind === 's' ? sp.flatMap((p, j) => j ? [[p[0], sp[j - 1][1]], p] : [p]) : sp;
      for (const [x, y] of q) { if (!isFinite(y) || Math.abs(y) > 1e9) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${r1(Xp(x))} ${r1(Yp(y))}`; pen = true; }
      g += `<path d="${d}" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" clip-path="url(#${id}c)"/>`;
      if (sr.kind === 'p') g += sp.map(([x, y]) => `<circle cx="${r1(Xp(x))}" cy="${r1(Yp(y))}" r="3" fill="${c}"/>`).join('');
      if (sr.name) { lw = Math.max(lw, tw(sr.name, 12) + 30); leg += `<line x1="${W - R - 8 - tw(sr.name, 12) - 20}" x2="${W - R - 8 - tw(sr.name, 12) - 6}" y1="${ly}" y2="${ly}" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/>${label(W - R - 6, ly, sr.name, { a: 'end', fs: 12 })}`; ly += 17; }
    });
    // 线段（如随滑块移动的截面线）和点
    P.segs.forEach(sg => { const [[ax1, ay1], [ax2, ay2]] = sg.q.map(([a, b]) => [safe(a, s), safe(b, s)]); if (![ax1, ay1, ax2, ay2].every(isFinite)) return; g += `<line x1="${r1(Xp(ax1))}" y1="${r1(Yp(ay1))}" x2="${r1(Xp(ax2))}" y2="${r1(Yp(ay2))}" class="vz-seg" clip-path="url(#${id}c)"/>`; if (sg.s) g += label((Xp(ax1) + Xp(ax2)) / 2 + 6, (Yp(ay1) + Yp(ay2)) / 2, sg.s, { a: 'start', cls: 'vz-rlb', fs: 11 }); });
    const dense = l => { const q = (l.sr.kind === 's' ? l.pts.flatMap((p, j) => j ? [[p[0], l.pts[j - 1][1]], p] : [p]) : l.pts).filter(p => isFinite(p[1])).map(p => [Xp(p[0]), Yp(p[1])]); return q.flatMap((p, j) => j ? Array.from({ length: 8 }, (_, k) => [q[j - 1][0] + (p[0] - q[j - 1][0]) * (k + 1) / 8, q[j - 1][1] + (p[1] - q[j - 1][1]) * (k + 1) / 8]) : [p]); };
    const curvePts = lines.flatMap(dense), refBoxes = [], refPts = [];
    let refLabels = '';
    rv.forEach(r => {
      if (!r.name) return;
      if (r.k === 'h') {
        const ry = Yp(r.v), yy = ry - 8 < T + 8 ? ry + 10 : ry - 8, w = tw(r.name, 11);
        refLabels += label(W - R - 2, yy, r.name, { a: 'end', cls: 'vz-rlb', fs: 11 });
        refBoxes.push([W - R - 2 - w, yy - 7, W - R - 2, yy + 7]);
        refPts.push([W - R - 2 - w / 2, yy]);
      } else {
        const vx = Xp(r.v), w = tw(r.name, 11), right = vx + 4 + w <= W - R - 2;
        const lx = right ? vx + 4 : vx - 4, al = right ? 'start' : 'end', bx0 = right ? lx : lx - w, bx1 = bx0 + w;
        // 候选位置会被比较多次：每个 y 只算一次；曲线上的点先按标签的 x 范围筛一遍
        const col = curvePts.filter(([px]) => px >= bx0 - 4 && px <= bx1 + 4);
        const memo = new Map(), score = y => { let v = memo.get(y); if (v === undefined) { v = score0(y); memo.set(y, v); } return v; };
        const score0 = y => {
          let hits = 0; for (const [, py] of col) if (py >= y - 9 && py <= y + 9) hits++;
          const overlap = refBoxes.some(([ax0, ay0, ax1, ay1]) => bx0 - 4 <= ax1 && bx1 + 4 >= ax0 && y - 9 <= ay1 && y + 9 >= ay0) ? 100 : 0;
          return hits + overlap;
        };
        const vy = [T + 12, T + 28, T + ph * .42, T + ph * .62, T + ph - 30, T + ph - 14].reduce((best, y) => score(y) < score(best) ? y : best);
        refLabels += label(lx, vy, r.name, { a: al, cls: 'vz-rlb', fs: 11 });
        refBoxes.push([bx0, vy - 7, bx1, vy + 7]);
        refPts.push([bx0, vy], [bx0 + w / 2, vy], [bx1, vy]);
      }
    });
    // 区间说明文字放在区间中部；点的名字放在点的上方（贴近顶边时放到下方）
    P.bands.forEach(b => { if (!b.s) return; const a = safe(b.a, s), z = safe(b.b, s); if (!isFinite(a) || !isFinite(z)) return; const mx = (cx(a) + cx(z)) / 2; String(b.s).split(/\\n|\n/).forEach((ln, i, arr) => { refLabels += label(mx, T + ph * .42 + (i - (arr.length - 1) / 2) * 15, ln, { cls: 'vz-blb' + (b.warn ? ' warn' : ''), fs: 11.5 }); }); });
    pts.forEach(p => {
      const px = Xp(p.X), py = Yp(p.Y); if (px < L - 1 || px > W - R + 1 || py < T - 1 || py > T + ph + 1) return;
      g += `<circle cx="${r1(px)}" cy="${r1(py)}" r="4.2" class="vz-pt${p.warn ? ' warn' : p.dyn ? ' dyn' : ''}"/>`;
      if (p.s) { const w = tw(p.s, 11.5), lx = Math.max(L + w / 2, Math.min(W - R - w / 2, px)), up = py - 14 > T + 4; refLabels += label(lx, up ? py - 13 : py + 14, p.s, { cls: 'vz-plb' + (p.warn ? ' warn' : ''), fs: 11.5 }); }
    });
    P.notes.forEach(n => { const x = safe(n.x, s), y = safe(n.y, s); if (isFinite(x) && isFinite(y)) g += label(Xp(x), Yp(y), n.s, { cls: 'vz-note', fs: 12 }); });
    g += refLabels;
    if (leg) { // 图例放到曲线和标注最少的角落
      const bh = ly - T + 2, lp = curvePts.concat(refPts, pts.map(p => [Xp(p.X), Yp(p.Y)]));
      const spots = [T - 6, T + ph * .3, T + ph * .55, T + ph - bh - 12].flatMap(y => [[W - R - lw - 6, y], [L + 8, y]]);
      /** @type {Map<number[], number>} */
      const cm = new Map();
      /** @type {(p: number[]) => number} */
      const cnt = sp => { let v = cm.get(sp); if (v === undefined) { const [x, y] = sp; v = 0; for (const [px, py] of lp) if (px >= x - 4 && px <= x + lw + 10 && py >= y - 4 && py <= y + bh + 4) v++; cm.set(sp, v); } return v; }; // 每个候选位置只数一次
      const [bx, by] = spots.reduce((b, sp) => cnt(sp) < cnt(b) ? sp : b), dx = bx - (W - R - lw - 6), dy = by - (T - 6);
      leg = `<g transform="translate(${r1(dx)} ${r1(dy)})"><rect x="${r1(W - R - lw - 6)}" y="${T - 6}" width="${r1(lw + 6)}" height="${bh}" rx="6" class="vz-leg"/>${leg}</g>`;
    }
    return svg(W, H, arrowDef(id + 'a') + g + leg, 'vz-plot');
  }
  const plot = src => drawPlot(parsePlot(src));

  /* ---------- 绕 x 轴旋转体（canvas 画 3D 曲面，手指拖动旋转）---------- */
  function draw3D(cv, P, s, view) {
    const sr = P.series[P.rev - 1]; if (!sr) return;
    const box = cv.parentElement, Wc = box.clientWidth; if (!Wc) return;
    const Hc = Math.round(Math.min(340, Wc * .66)), dpr = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(Wc * dpr) || cv.height !== Math.round(Hc * dpr)) { cv.width = Math.round(Wc * dpr); cv.height = Math.round(Hc * dpr); cv.style.height = Hc + 'px'; }
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, Wc, Hc);
    const cs = getComputedStyle(box), col = v => cs.getPropertyValue(v).trim();
    const rgb = c => { ctx.fillStyle = '#000'; ctx.fillStyle = c; const m = ctx.fillStyle.match(/^#(\w\w)(\w\w)(\w\w)/); return m ? m.slice(1).map(h => parseInt(h, 16)) : (ctx.fillStyle.match(/[\d.]+/g) || [80, 120, 220]).slice(0, 3).map(Number); };
    const acc = rgb(col('--accent') || '#3461f0').map(v => v * .72 + 255 * .28), warn = col('--warn') || '#e0a100', ink2 = col('--ink-2') || '#888', sep = col('--sep') || '#ccc';
    const [x0, x1] = plotX(P), [a, b] = sr.dom || [x0, x1], N = 72, M = 36;
    const xsN = Array.from({ length: N + 1 }, (_, i) => a + (b - a) * i / N), rs = xsN.map(x => { const r = safe(sr.fn, s, x); return isFinite(r) ? Math.abs(r) : NaN; });
    const maxR = Math.max(1e-6, ...rs.filter(isFinite)), Lw = 2.4, sx = Lw / (b - a || 1), sR = maxR * sx < .42 ? .42 / maxR : sx, mid = (a + b) / 2;
    const cyw = Math.cos(view.yaw), syw = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    const rot = (X, Y, Z) => { const x1r = X * cyw + Z * syw, z1 = -X * syw + Z * cyw; return [x1r, Y * cp - z1 * sp, Y * sp + z1 * cp]; };
    const sc = Math.min(Wc / (Lw * 1.3), Hc / (Lw * .95)) * (view.zoom || 1), D = 4.5;
    /** @type {(p: number[]) => number[]} */
    const prj = ([X, Y, Z]) => { const f = D / (D - Z); return [Wc / 2 + X * f * sc, Hc / 2 - Y * f * sc, Z]; };
    const W3 = (x, r, th) => rot((x - mid) * sx, r * sR * Math.cos(th), r * sR * Math.sin(th));
    // 曲面：四边形按深度从远到近画（画家算法），按法线明暗着色
    const quads = [], th = j => j / M * Math.PI * 2, Lv = [-.35, .62, .7], ln = Math.hypot(...Lv);
    for (let i = 0; i < N; i++) {
      if (!isFinite(rs[i]) || !isFinite(rs[i + 1])) continue;
      for (let j = 0; j < M; j++) {
        const p = [W3(xsN[i], rs[i], th(j)), W3(xsN[i + 1], rs[i + 1], th(j)), W3(xsN[i + 1], rs[i + 1], th(j + 1)), W3(xsN[i], rs[i], th(j + 1))];
        const u = p[1].map((v, k) => v - p[0][k]), w = p[3].map((v, k) => v - p[0][k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], nl = Math.hypot(...n) || 1;
        let lam = (n[0] * Lv[0] + n[1] * Lv[1] + n[2] * Lv[2]) / nl / ln; if (n[2] < 0) lam = -lam * .5;
        quads.push({ z: (p[0][2] + p[1][2] + p[2][2] + p[3][2]) / 4, q: p.map(prj), sh: Math.max(0, lam) });
      }
    }
    quads.sort((m, n) => m.z - n.z);
    // 整体居中：按曲面投影的外框平移画布（转到任何角度都不偏到一边）
    let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9; quads.forEach(({ q }) => q.forEach(([px, py]) => { bx0 = Math.min(bx0, px); bx1 = Math.max(bx1, px); by0 = Math.min(by0, py); by1 = Math.max(by1, py); }));
    if (quads.length) ctx.translate(Wc / 2 - (bx0 + bx1) / 2, Hc / 2 - (by0 + by1) / 2 - 8);
    // 坐标轴（虚线）：先画一遍，曲面画完再淡淡地画一遍，像透过曲面看到轴
    const axL = prj(rot(-Lw / 2 - .3, 0, 0)), axR = prj(rot(Lw / 2 + .35, 0, 0));
    const drawAxis = alpha => { ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = ink2; ctx.lineWidth = 1.4; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(axL[0], axL[1]); ctx.lineTo(axR[0], axR[1]); ctx.stroke(); ctx.restore(); };
    drawAxis(.9);
    for (const { q, sh } of quads) {
      // 漫反射（主题强调色按明暗缩放）+ 一点柔和高光，深浅主题下都有立体感
      const hl = Math.pow(sh, 6) * 70, c = `rgba(${acc.map(v => Math.round(Math.min(255, v * (.5 + .55 * sh) + hl))).join(',')},.95)`;
      ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = .7; ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let k = 1; k < 4; k++) ctx.lineTo(q[k][0], q[k][1]); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    drawAxis(.55);
    // 刻度：写在旋转体下方
    ctx.fillStyle = ink2; ctx.font = '12px ' + (cs.getPropertyValue('--ui') || 'system-ui'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tk = P.xt?.length && P.xt.every(t => t.at != null) ? P.xt.filter(t => t.at >= a && t.at <= b) : ticks(a, b, 4).map(v => ({ at: v, s: fmtN(v) }));
    // 刻度贴着旋转体下沿写（该处半径 + 一点间距），转到哪个角度都跟着曲面走
    tk.forEach(t => { const r = safe(sr.fn, s, t.at), y = -(isFinite(r) ? Math.abs(r) * sR : 0) - .16; const [px, py] = prj(rot((t.at - mid) * sx, y * cp, -y * sp)); ctx.fillText(t.s, px, py); });
    if (P.xl) { const [px, py] = prj(rot(Lw / 2 + .5, 0, 0)); ctx.fillText('x', px, py); }
    // 随第一个滑块移动的截面圆
    const k = P.sliders[0] && s[P.sliders[0].name], rk = k != null && k >= a && k <= b ? safe(sr.fn, s, k) : NaN;
    if (isFinite(rk)) {
      const ring = Array.from({ length: 65 }, (_, j) => prj(W3(k, Math.abs(rk), j / 64 * Math.PI * 2)));
      ctx.beginPath(); ring.forEach(([px, py], j) => j ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.closePath();
      ctx.save(); ctx.globalAlpha = .28; ctx.fillStyle = warn; ctx.fill(); ctx.restore();
      ctx.strokeStyle = warn; ctx.lineWidth = 2.6; ctx.setLineDash([]); ctx.stroke();
    }
    void sep;
  }

  /* ---------- graph ---------- */
  function parseNode(tok, nodes) {
    const m = tok.trim().match(/^([^\s\[\(\{]+)\s*(\(\((.*)\)\)|\[(.*)\]|\((.*)\)|\{(.*)\})?\s*(\*)?$/);
    if (!m) throw new Error('节点写法有误：' + tok);
    const id = m[1], n = nodes.get(id) || { id, label: id, shape: 'box', order: nodes.size };
    if (m[3] != null) Object.assign(n, { label: m[3], shape: 'circle' }); else if (m[4] != null) Object.assign(n, { label: m[4], shape: 'box' }); else if (m[5] != null) Object.assign(n, { label: m[5], shape: 'round' }); else if (m[6] != null) Object.assign(n, { label: m[6], shape: 'diamond' });
    if (m[7]) n.hl = true;
    nodes.set(id, n); return id;
  }
  // 按连线符号切分，括号里的文字（如 [p->next]）不切
  function splitOps(str) {
    const out = []; let depth = 0, cur = '', i = 0;
    while (i < str.length) {
      const c = str[i];
      if ('[({'.includes(c)) depth++; else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
      if (!depth) { const m = str.slice(i).match(/^\s*(<->|-\.->|->|--)\s*/); if (m && (str[i] === ' ' || str[i] === '-' || str[i] === '<')) { out.push(cur.trim(), m[1]); cur = ''; i += m[0].length; continue; } }
      cur += c; i++;
    }
    out.push(cur.trim()); return out;
  }
  function graph(src) {
    const nodes = new Map(), edges = []; let dir = 'TB', layout = '';
    for (const raw of src.split('\n')) {
      const line = raw.replace(/\s+#.*$/, '').trim(); if (!line || line.startsWith('#')) continue;
      let m;
      if ((m = line.match(/^dir(?:ection)?\s*[:：]?\s*(LR|TB|RL|BT)$/i))) { dir = m[1].toUpperCase(); continue; }
      if ((m = line.match(/^layout\s*[:：]?\s*(\w+)$/i))) { layout = m[1].toLowerCase(); continue; }
      // 边上的文字：取第一个「左边已经有连线符号」的冒号之后的全部内容（文字里也可以有冒号）
      let lab = '', body = line;
      for (const m of line.matchAll(/\s*[:：]\s*/g)) { const left = line.slice(0, m.index); if (/(-\.?->|<->|--|->)/.test(left) && !/[\[\(\{][^\]\)\}]*$/.test(left)) { lab = line.slice(m.index + m[0].length).trim(); body = left; break; } }
      const parts = splitOps(body);
      if (parts.length === 1) { parseNode(parts[0], nodes); continue; }
      for (let i = 0; i + 2 < parts.length; i += 2) {
        const a = parseNode(parts[i], nodes), op = parts[i + 1], b = parseNode(parts[i + 2], nodes);
        edges.push({ a, b, dir: op !== '--', both: op === '<->', dash: op === '-.->', label: lab });
      }
    }
    if (!nodes.size) throw new Error('没有节点');
    const N = [...nodes.values()], PAD = 12;
    N.forEach(n => { const w = tw(n.label); n.w = n.shape === 'circle' ? Math.max(34, w + 14) : n.shape === 'diamond' ? Math.max(70, w * 1.5 + 24) : Math.max(40, w + 2 * PAD); n.h = n.shape === 'circle' ? n.w : n.shape === 'diamond' ? Math.max(42, n.w * .5) : 34; });
    const undirected = edges.length && edges.every(e => !e.dir);
    if (layout === 'circle' || (undirected && layout !== 'layer')) {
      const k = N.length, maxW = Math.max(...N.map(n => n.w)), R = Math.max(78, (k * (maxW + 56)) / (2 * Math.PI));
      N.forEach((n, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / k; n.x = R + maxW / 2 + 10 + R * Math.cos(a); n.y = R + 30 + R * Math.sin(a); });
    } else {
      // 分层：沿 DFS 求最长路径分层（回边不参与），跨层的边在中间各层放占位点，把中间层的结点推开
      const out = new Map(N.map(n => [n.id, []])), back = new Set(), seen = new Map();
      edges.forEach((e, i) => out.get(e.a).push(i));
      const dfs = v => { seen.set(v, 1); for (const i of out.get(v)) { const w = edges[i].b; if (seen.get(w) === 1) back.add(i); else if (!seen.get(w)) dfs(w); } seen.set(v, 2); };
      N.forEach(n => { if (!seen.get(n.id)) dfs(n.id); });
      const rank = new Map(N.map(n => [n.id, 0]));
      back.forEach(i => edges[i].back = true);
      for (let it = 0; it < N.length; it++) edges.forEach((e, i) => { if (!back.has(i) && e.a !== e.b && rank.get(e.b) < rank.get(e.a) + 1) rank.set(e.b, rank.get(e.a) + 1); });
      const horiz = dir === 'LR' || dir === 'RL';
      const all = [...N], segs = [];
      edges.forEach(e => {
        e.span = Math.abs(rank.get(e.b) - rank.get(e.a)); e.via = [];
        if (e.a === e.b) return;
        const ra = rank.get(e.a), rb = rank.get(e.b), st = rb > ra ? 1 : -1;
        let prev = e.a;
        for (let r = ra + st; r !== rb && e.span > 1; r += st) {
          const lw = e.label && r === ra + st * Math.floor(e.span / 2) ? tw(e.label, 12) + 14 : 0;
          const d = { id: '\u0000' + all.length, dummy: true, w: horiz ? 12 : Math.max(16, lw), h: horiz ? Math.max(14, lw ? 20 : 0) : 12, lab: !!lw };
          rank.set(d.id, r); all.push(d); e.via.push(d); segs.push([prev, d.id]); prev = d.id;
        }
        if (e.span >= 1) segs.push([prev, e.b]);
      });
      const layers = []; all.forEach(n => (layers[rank.get(n.id)] ||= []).push(n));
      const pos = new Map(); const setPos = () => layers.forEach(l => l.forEach((n, i) => pos.set(n.id, i)));
      setPos();
      for (let pass = 0; pass < 6; pass++) layers.forEach((l, r) => { const up = pass % 2 === 0, rr = up ? r - 1 : r + 1; if (rr < 0 || rr >= layers.length) return;
        const nb = n => segs.filter(([u, v]) => (u === n.id && rank.get(v) === rr) || (v === n.id && rank.get(u) === rr)).map(([u, v]) => pos.get(u === n.id ? v : u));
        l.forEach(n => { const v = nb(n); n.bc = v.length ? v.reduce((a, b) => a + b, 0) / v.length : pos.get(n.id); }); l.sort((a, b) => a.bc - b.bc); setPos(); });
      const labW = Math.max(0, ...edges.filter(e => e.label && e.span <= 1).map(e => tw(e.label, 12) + 24)), GAPR = horiz ? Math.max(64, labW) : Math.max(58, edges.some(e => e.label && e.span <= 1) ? 64 : 0), GAPI = horiz ? 22 : 26;
      let off = 0; const span = l => l.reduce((s, n) => s + (horiz ? n.h : n.w), 0) + l.reduce((s, n, i) => s + (i ? (n.dummy || l[i - 1].dummy ? 14 : GAPI) : 0), 0), maxSpan = Math.max(...layers.map(span));
      layers.forEach(l => { const th = Math.max(...l.map(n => horiz ? n.w : n.h)); let c = (maxSpan - span(l)) / 2; l.forEach((n, i) => { if (i) c += n.dummy || l[i - 1].dummy ? 14 : GAPI; const s = horiz ? n.h : n.w; if (horiz) { n.x = off + th / 2; n.y = c + s / 2; } else { n.y = off + th / 2; n.x = c + s / 2; } c += s; }); off += th + GAPR; });
      if (dir === 'RL' || dir === 'BT') { const mx = Math.max(...all.map(n => horiz ? n.x : n.y)); all.forEach(n => horiz ? (n.x = mx - n.x) : (n.y = mx - n.y)); }
    }
    const id = 'vz' + (++uid), bx = [Math.min(...N.map(n => n.x - n.w / 2)), Math.max(...N.map(n => n.x + n.w / 2))], by = [Math.min(...N.map(n => n.y - n.h / 2)), Math.max(...N.map(n => n.y + n.h / 2))];
    const grow = (x, y) => { bx[0] = Math.min(bx[0], x); bx[1] = Math.max(bx[1], x); by[0] = Math.min(by[0], y); by[1] = Math.max(by[1], y); };
    const border = (n, dx, dy) => { // 从中心沿 (dx,dy) 方向到边框的距离比例
      if (!dx && !dy) return 0; const hw = n.w / 2, hh = n.h / 2;
      if (n.shape === 'circle' || n.shape === 'round') { const t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh)); return n.shape === 'round' ? Math.min(t, Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9))) : t; }
      if (n.shape === 'diamond') return 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
      return Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9));
    };
    let ge = '', gl = '', side = 0;
    const pairs = new Map(); edges.forEach(e => { const k = [e.a, e.b].sort().join('\u0000'); e.pi = pairs.get(k) || 0; pairs.set(k, e.pi + 1); });
    edges.forEach(e => {
      const A = nodes.get(e.a), Bn = nodes.get(e.b);
      if (A === Bn) { const x = A.x + A.w / 2, y = A.y; ge += `<path d="M${r1(x)} ${r1(y - 6)}c22 -18 22 30 0 12" class="vz-edge" fill="none"${e.dir ? ` marker-end="url(#${id})"` : ''}/>`; if (e.label) gl += pill(x + 24 + (tw(e.label, 12) + 10) / 2, y, e.label); return; }
      if (e.via && e.via.length) {
        const pts = [A, ...e.via, Bn].map(n => [n.x, n.y]);
        const ta = border(A, pts[1][0] - A.x, pts[1][1] - A.y), k = pts.length - 2, tb = border(Bn, pts[k][0] - Bn.x, pts[k][1] - Bn.y);
        pts[0] = [A.x + (pts[1][0] - A.x) * ta, A.y + (pts[1][1] - A.y) * ta]; pts[k + 1] = [Bn.x + (pts[k][0] - Bn.x) * tb, Bn.y + (pts[k][1] - Bn.y) * tb];
        let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
        for (let i = 1; i < pts.length - 1; i++) { const [x, y] = pts[i], [nx, ny] = pts[i + 1], mx = i === pts.length - 2 ? nx : (x + nx) / 2, my = i === pts.length - 2 ? ny : (y + ny) / 2; d += `Q${r1(x)} ${r1(y)} ${r1(mx)} ${r1(my)}`; grow(x, y); }
        ge += `<path d="${d}" class="vz-edge${e.dash ? ' dash' : ''}" fill="none"${e.dir ? ` marker-end="url(#${id})"` : ''}${e.both ? ` marker-start="url(#${id})"` : ''}/>`;
        if (e.label) { const L = e.via.find(v => v.lab) || e.via[Math.floor(e.via.length / 2)]; gl += pill(L.x, L.y, e.label); }
        return;
      }
      const dx = Bn.x - A.x, dy = Bn.y - A.y, ta = border(A, dx, dy), tb = border(Bn, -dx, -dy);
      const x1 = A.x + dx * ta, y1 = A.y + dy * ta, x2 = Bn.x - dx * tb, y2 = Bn.y - dy * tb;
      const cnt = pairs.get([e.a, e.b].sort().join('\u0000')), bend = cnt > 1 ? (e.pi - (cnt - 1) / 2) * 36 * (e.a < e.b ? 1 : -1) : e.back ? (side++ % 2 ? -1 : 1) * 34 : 0;
      const mx = (x1 + x2) / 2 - dy / Math.hypot(dx, dy) * bend, my = (y1 + y2) / 2 + dx / Math.hypot(dx, dy) * bend; grow(mx, my);
      ge += `<path d="M${r1(x1)} ${r1(y1)}Q${r1(mx)} ${r1(my)} ${r1(x2)} ${r1(y2)}" class="vz-edge${e.dash ? ' dash' : ''}" fill="none"${e.dir ? ` marker-end="url(#${id})"` : ''}${e.both ? ` marker-start="url(#${id})"` : ''}/>`;
      if (e.label) gl += pill(mx, my, e.label);
    });
    function pill(x, y, s) { const w = tw(s, 12) + 10; grow(x - w / 2, y - 10); grow(x + w / 2, y + 10); return `<rect x="${r1(x - w / 2)}" y="${r1(y - 9)}" width="${r1(w)}" height="18" rx="9" class="vz-pill"/>${label(x, y, s, { fs: 12, cls: 'vz-el' })}`; }
    const gn = N.map(n => {
      const cls = 'vz-node' + (n.hl ? ' hl' : ''), x = n.x - n.w / 2, y = n.y - n.h / 2;
      const shape = n.shape === 'circle' ? `<circle cx="${r1(n.x)}" cy="${r1(n.y)}" r="${r1(n.w / 2)}" class="${cls}"/>` : n.shape === 'diamond' ? `<path d="M${r1(n.x)} ${r1(y)}L${r1(n.x + n.w / 2)} ${r1(n.y)}L${r1(n.x)} ${r1(y + n.h)}L${r1(x)} ${r1(n.y)}z" class="${cls}"/>` : `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(n.w)}" height="${r1(n.h)}" rx="${n.shape === 'round' ? n.h / 2 : 7}" class="${cls}"/>`;
      return shape + label(n.x, n.y + .5, n.label);
    }).join('');
    const ox = 10 - bx[0], oy = 10 - by[0];
    return svg(bx[1] - bx[0] + 20, by[1] - by[0] + 20, arrowDef(id) + `<g transform="translate(${r1(ox)} ${r1(oy)})">` + ge + gn + gl + '</g>', 'vz-graph');
  }

  /* ---------- tree ---------- */
  function tree(src) {
    const lines = src.split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
    const root = { kids: [], depth: -1 }, stack = [{ n: root, ind: -1 }];
    for (const l of lines) {
      const ind = l.match(/^\s*/)[0].replace(/\t/g, '  ').length; let t = l.trim(), el = '';
      const em = t.match(/^<([^>]*)>\s*(.*)$/); if (em) { el = em[1]; t = em[2]; }
      const hl = /\s\*$/.test(t) || t.endsWith(' *'); t = t.replace(/\s\*$/, '');
      while (stack.length > 1 && stack[stack.length - 1].ind >= ind) stack.pop();
      const parent = stack[stack.length - 1].n, n = { label: t, empty: t === '-' || t === '∅', hl, el, kids: [], depth: parent.depth + 1 };
      parent.kids.push(n); stack.push({ n, ind });
    }
    const roots = root.kids; if (!roots.length) throw new Error('树是空的');
    const all = []; const walk = n => { all.push(n); n.kids.forEach(walk); }; roots.forEach(walk);
    const maxLab = Math.max(...all.filter(n => !n.empty).map(n => tw(n.label)));
    const circle = maxLab <= 26, NW = circle ? 34 : maxLab + 20, NH = circle ? 34 : 30, GX = circle ? 12 : 14, GY = 52;
    let slot = 0; const place = n => { if (!n.kids.length) { n.x = slot++ * (NW + GX); return; } n.kids.forEach(place); n.x = (n.kids[0].x + n.kids[n.kids.length - 1].x) / 2; };
    roots.forEach(r => { place(r); slot += .5; });
    // 二叉树只有一个孩子时，按 - 占位区分左右：已由占位节点占位实现
    let ge = '', gn = '';
    all.forEach(n => { n.cx = n.x + NW / 2 + 10; n.cy = n.depth * (NH + GY) + NH / 2 + 10; });
    all.forEach(n => n.kids.forEach(k => { if (k.empty) return; const dx = k.cx - n.cx, dy = k.cy - n.cy, d = Math.hypot(dx, dy), s = circle ? NW / 2 : NH / 2 + 2;
      ge += `<line x1="${r1(n.cx + dx / d * s)}" y1="${r1(n.cy + dy / d * s)}" x2="${r1(k.cx - dx / d * s)}" y2="${r1(k.cy - dy / d * s)}" class="vz-edge"/>`;
      if (k.el) gn += label((n.cx + k.cx) / 2 + (dx < 0 ? -8 : dx > 0 ? 8 : 10), (n.cy + k.cy) / 2, k.el, { fs: 12, cls: 'vz-el' }); }));
    all.forEach(n => { if (n.empty) return; const cls = 'vz-node' + (n.hl ? ' hl' : '');
      gn += (circle ? `<circle cx="${r1(n.cx)}" cy="${r1(n.cy)}" r="${NW / 2}" class="${cls}"/>` : `<rect x="${r1(n.cx - NW / 2)}" y="${r1(n.cy - NH / 2)}" width="${NW}" height="${NH}" rx="8" class="${cls}"/>`) + label(n.cx, n.cy + .5, n.label); });
    const W = Math.max(...all.map(n => n.cx)) + NW / 2 + 10, H = Math.max(...all.map(n => n.cy)) + NH / 2 + 10;
    return svg(W, H, ge + gn, 'vz-tree');
  }

  /* ---------- cells ---------- */
  function cells(src) {
    const rows = []; let last = null;
    const splitCells = s => s.split('|').map(x => x.trim()).filter((x, i, a) => x !== '' || (i > 0 && i < a.length - 1));
    const cell = c => { const w = c.match(/^(.*?)@(\d+(?:\.\d+)?)$/); let t = (w ? w[1] : c).trim(), note = ''; const n = t.match(/^(.*?)\s*=>\s*(.*)$/); if (n) { t = n[1]; note = n[2]; } return { t: t.replace(/\s\*$/, ''), hl: /\s\*$/.test(t), w: w ? +w[2] : 0, note }; };
    for (const raw of src.split('\n')) {
      const line = raw.trim(); if (!line || line.startsWith('#')) continue;
      const m = line.match(/^(arr|list|stack|col|idx|ptr|text)\s*(?:\[([^\]]*)\])?\s*[:：]?\s*(.*)$/); if (!m) throw new Error('cells 每行以 arr / list / stack / col / idx / ptr / text 开头');
      let [, k, title, rest] = m; let note = ''; const nm = rest.match(/^(.*?)\s*>>\s*(.*)$/); if (nm) { rest = nm[1]; note = nm[2]; }
      if (['arr', 'list', 'stack', 'col'].includes(k)) { last = { k, title: (title || '').trim(), note, cells: splitCells(rest).map(cell), idx: null, ptr: [] }; rows.push(last); }
      else if (k === 'idx' && last) last.idx = /^auto$/i.test(rest) || !rest ? last.cells.map((_, i) => String(i)) : splitCells(rest).length > 1 ? splitCells(rest) : rest.split(/\s+/);
      else if (k === 'ptr' && last) last.ptr.push(...splitCells(rest).flatMap(p => p.split(/[;；]/)).map(p => p.trim().match(/^(\d+)\s*[=＝:：]\s*(.+)$/)).filter(Boolean).map(p => ({ i: +p[1], s: p[2] })));
      else if (k === 'text') { rows.push({ k: 'text', t: rest }); last = null; }
    }
    if (!rows.length) throw new Error('没有内容');
    const id = 'vz' + (++uid); let g = '', y = 10, W = 0; const CH = 34;
    const titleW = Math.max(0, ...rows.filter(r => r.title).map(r => tw(r.title, 12) + 12));
    // 带 @ 宽度的格子全图共用一个单位宽度，各行按位数对齐；太窄的格子缩小字号
    const need = rows.flatMap(r => (r.cells || []).filter(c => c.w && c.t !== '~').map(c => (tw(c.t) + 10) / c.w));
    const rowW = Math.max(1, ...rows.map(r => (r.cells || []).reduce((s, c) => s + (c.w || 0), 0))), unit = need.length ? Math.min(Math.max(...need, 34), 380 / rowW) : 0;
    const fit = (t, w) => { const n = tw(t); return n > w - 6 ? Math.max(8.5, FS * (w - 6) / n) : 0; };
    const txt = (x, y, t, w) => { const f = fit(t, w); return label(x, y, t, f ? { fs: r1(f) } : {}); };
    // 所有格子行的格数和宽度都相同、没有右侧注释时，按表格紧贴排列（如页面置换的过程表）
    const arrs = rows.filter(r => r.k === 'arr'), sig = r => r.cells.map(c => c.w).join(','), gridMode = arrs.length > 1 && arrs.every(r => !r.note && r.cells.every(c => c.w) && sig(r) === sig(arrs[0]));
    rows.forEach((r, ri) => {
      if (r.k === 'text') { g += label(10, y + 9, r.t, { a: 'start', cls: 'vz-tk' }); y += 24; W = Math.max(W, 20 + tw(r.t, 12)); return; }
      if (r.k === 'stack' || r.k === 'col') {
        const cw = Math.max(70, ...r.cells.map(c => tw(c.t) + 24)), x = 10 + titleW, y0 = y;
        if (r.title) g += label(10 + titleW - 10, y + CH / 2, r.title, { a: 'end', cls: 'vz-tk' });
        let nw = 0;
        r.cells.forEach((c, i) => { g += `<rect x="${x}" y="${y}" width="${cw}" height="${CH}" class="vz-cell${c.hl ? ' hl' : ''}"/>` + label(x + cw / 2, y + CH / 2 + .5, c.t);
          const n = c.note || (r.k === 'stack' && i === 0 ? '← 栈顶' : ''); if (n) { g += label(x + cw + 10, y + CH / 2, n, { a: 'start', cls: 'vz-tk' }); nw = Math.max(nw, tw(n, 12) + 16); } y += CH; });
        if (r.k === 'stack') g += `<path d="M${x - 6} ${y0 - 6}V${y + 4}H${x + cw + 6}V${y0 - 6}" fill="none" class="vz-ax"/>`;
        W = Math.max(W, x + cw + nw + 10); y += 16; return;
      }
      const list = r.k === 'list';
      const ws = r.cells.map(c => c.w ? c.w * unit : Math.max(list ? 44 : 34, tw(c.t) + 18)), GAP = list ? 30 : 0;
      let x = 10 + titleW; const xs = [];
      if (r.title) g += label(10 + titleW - 10, y + CH / 2, r.title, { a: 'end', cls: 'vz-tk' });
      r.cells.forEach((c, i) => { xs.push(x); const nul = list && /^(null|nil|∧|\^|∅)$/i.test(c.t);
        if (c.t === '~') { x += ws[i] + GAP; return; }
        if (nul) g += label(x + 4, y + CH / 2, c.t === '^' ? '∧' : c.t, { a: 'start', cls: 'vz-tk' });
        else { g += `<rect x="${r1(x)}" y="${y}" width="${r1(ws[i])}" height="${CH}" rx="${list ? 6 : 0}" class="vz-cell${c.hl ? ' hl' : ''}"/>` + txt(x + ws[i] / 2, y + CH / 2 + .5, c.t, ws[i]);
          if (list && i < r.cells.length - 1) g += `<line x1="${r1(x + ws[i])}" y1="${y + CH / 2}" x2="${r1(x + ws[i] + GAP - 2)}" y2="${y + CH / 2}" class="vz-edge" marker-end="url(#${id})"/>`; }
        x += ws[i] + GAP; });
      if (r.note) g += label(x - GAP + 12, y + CH / 2, r.note, { a: 'start', cls: 'vz-tk' });
      W = Math.max(W, x - GAP + (r.note ? tw(r.note, 12) + 20 : 10));
      y += CH;
      if (r.idx) { r.idx.forEach((s, i) => { if (xs[i] != null && s) g += label(xs[i] + ws[i] / 2, y + 10, s, { cls: 'vz-tk', fs: 11 }); }); y += 18; }
      if (r.ptr.length) { const by = y + 4; r.ptr.forEach(p => { if (xs[p.i] == null) return; const cx = xs[p.i] + ws[p.i] / 2; g += `<line x1="${r1(cx)}" y1="${by + 20}" x2="${r1(cx)}" y2="${by + 2}" class="vz-ptr" marker-end="url(#${id}p)"/>` + label(cx, by + 30, p.s, { cls: 'vz-pl', fs: 12 }); W = Math.max(W, cx + tw(p.s, 12) / 2 + 10); }); y += 42; }
      // 连续的、没有标题注释的格子行紧贴在一起（如 IP 首部），否则留出间距
      const nx = rows[ri + 1], tight = nx && nx.k === r.k && !r.note && !r.idx && !r.ptr.length && ((!r.title && !nx.title) || (r.k === 'arr' && gridMode));
      if (!tight) y += 12;
    });
    const defs = arrowDef(id) + `<defs><marker id="${id}p" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1L10 5L0 9z" fill="var(--accent)"/></marker></defs>`;
    return svg(W + 10, y, defs + g, 'vz-cells');
  }


  /* ---------- seq：时序图 ---------- */
  function seq(src) {
    const parts = [], steps = [];
    const P = n => { n = n.trim(); if (!parts.includes(n)) parts.push(n); return parts.indexOf(n); };
    for (const raw of src.split('\n')) {
      const line = raw.trim(); if (!line || line.startsWith('#')) continue; let m;
      if ((m = line.match(/^(?:participant|参与者)\s+(.+)$/))) { P(m[1]); continue; }
      if ((m = line.match(/^-{2,}\s*(.*?)\s*-*$/))) { steps.push({ k: 'div', s: m[1] }); continue; }
      if ((m = line.match(/^note\s+([^:：]+)[:：]\s*(.+)$/i))) { steps.push({ k: 'note', p: P(m[1]), s: m[2] }); continue; }
      if ((m = line.match(/^(.+?)\s*(-->|->)\s*(.+?)\s*(?:[:：]\s*(.*))?$/))) { steps.push({ k: 'msg', a: P(m[1]), b: P(m[3]), dash: m[2] === '-->', s: m[4] || '' }); continue; }
      throw new Error('时序图每行写成：甲 -> 乙 : 消息');
    }
    if (!parts.length) throw new Error('没有参与者');
    const gap = Math.max(96, ...steps.filter(s => s.k === 'msg' && s.a !== s.b).map(s => (tw(s.s, 12) + 30) / Math.abs(s.a - s.b)), ...parts.map(p => tw(p) + 30));
    const cx = i => 12 + Math.max(tw(parts[0]) + 24, 60) / 2 + i * gap, id = 'vz' + (++uid);
    let y = 56, g = '', noteR = 0;
    const body = steps.map(st => {
      let out = '';
      if (st.k === 'msg') {
        const x1 = cx(st.a), x2 = cx(st.b);
        if (st.a === st.b) { out = `<path d="M${r1(x1)} ${y}h30v18h-30" fill="none" class="vz-edge" marker-end="url(#${id})"/>` + label(x1 + 36, y + 9, st.s, { a: 'start', fs: 12 }); y += 34; return out; }
        out = label((x1 + x2) / 2, y - 8, st.s, { fs: 12 }) + `<line x1="${r1(x1)}" y1="${y}" x2="${r1(x2 + (x2 > x1 ? -2 : 2))}" y2="${y}" class="vz-edge${st.dash ? ' dash' : ''}" marker-end="url(#${id})"/>`; y += 34; return out;
      }
      if (st.k === 'note') { const w = tw(st.s, 12) + 14, x0 = Math.max(4, cx(st.p) - w / 2); noteR = Math.max(noteR, x0 + w); out = `<rect x="${r1(x0)}" y="${y - 12}" width="${r1(w)}" height="22" rx="6" class="vz-pill"/>` + label(x0 + w / 2, y - 1, st.s, { fs: 12 }); y += 30; return out; }
      const x0 = cx(0) - 30, x1 = cx(parts.length - 1) + 30;
      out = `<line x1="${r1(x0)}" x2="${r1(x1)}" y1="${y - 4}" y2="${y - 4}" class="vz-ref"/>` + (st.s ? `<rect x="${r1((x0 + x1) / 2 - tw(st.s, 12) / 2 - 8)}" y="${y - 14}" width="${r1(tw(st.s, 12) + 16)}" height="20" rx="10" class="vz-pill"/>` + label((x0 + x1) / 2, y - 4, st.s, { fs: 12, cls: 'vz-el' }) : ''); y += 28; return out;
    }).join('');
    const H = y + 6;
    parts.forEach((p, i) => { const w = Math.max(tw(p) + 24, 60); g += `<line x1="${r1(cx(i))}" x2="${r1(cx(i))}" y1="30" y2="${H - 4}" class="vz-life"/><rect x="${r1(cx(i) - w / 2)}" y="4" width="${r1(w)}" height="26" rx="7" class="vz-node"/>` + label(cx(i), 17.5, p); });
    const W = Math.max(noteR + 8, cx(parts.length - 1) + Math.max(tw(parts[parts.length - 1]) + 24, 60) / 2 + 12 + Math.max(0, ...steps.filter(s => s.k === 'msg' && s.a === s.b).map(s => tw(s.s, 12) + 40)));
    return svg(W, H, arrowDef(id) + g + body, 'vz-seq');
  }

  /* ---------- 兼容 Mermaid：AI 常写的流程图、时序图、饼图，转换成内置写法 ---------- */
  function fromMermaid(src) {
    const lines = src.split('\n').map(l => l.replace(/%%.*$/, '').replace(/;\s*$/, '').trim()).filter(Boolean);
    const head = lines[0] || '';
    const unq = s => s.replace(/^["'`]|["'`]$/g, '').replace(/<br\s*\/?>/gi, ' ');
    if (/^sequenceDiagram/i.test(head)) {
      const alias = {}, out = [];
      for (const l of lines.slice(1)) { let m;
        if ((m = l.match(/^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i))) { alias[m[1]] = unq(m[2] || m[1]); out.push('participant ' + alias[m[1]]); continue; }
        const A = n => alias[n.trim()] || unq(n.trim());
        if ((m = l.match(/^note\s+(?:over|left of|right of)\s+([^:,]+)(?:,[^:]+)?\s*:\s*(.+)$/i))) { out.push(`note ${A(m[1])} : ${m[2]}`); continue; }
        if ((m = l.match(/^(alt|else|opt|loop|par|critical|break|rect)\b\s*(.*)$/i))) { if (m[2] && !/^rgb/.test(m[2])) out.push(`--- ${m[2]} ---`); continue; }
        if (/^(end|activate|deactivate|autonumber|title)\b/i.test(l)) continue;
        if ((m = l.match(/^(.+?)\s*(-->>|->>|-->|->|--x|-x|--\)|-\))\s*[+-]?\s*(.+?)\s*:\s*(.*)$/))) { out.push(`${A(m[1])} ${m[2].startsWith('--') ? '-->' : '->'} ${A(m[3])} : ${m[4]}`); continue; }
      }
      return { lang: 'seq', code: out.join('\n') };
    }
    if (/^pie\b/i.test(head)) {
      const parts = lines.slice(1).map(l => l.match(/^["']?(.+?)["']?\s*:\s*([\d.]+)$/)).filter(Boolean).map(m => `${m[1]}:${m[2]}`);
      const t = (head.match(/title\s+(.+)$/) || lines.find(l => /^title\s/.test(l))?.match(/^title\s+(.+)$/) || [])[1] || '';
      return { lang: 'plot', code: `bar ${parts.join(' | ')}${t ? `\ny 0..${Math.max(...parts.map(p => +p.split(':').pop())) * 1.15} ${t}` : ''}` };
    }
    const dm = head.match(/^(?:graph|flowchart)\s*(TD|TB|LR|RL|BT)?/i), out = [];
    if (dm) out.push('dir ' + ((dm[1] || 'TB').toUpperCase() === 'TD' ? 'TB' : (dm[1] || 'TB').toUpperCase()));
    for (let l of dm ? lines.slice(1) : lines) {
      if (/^(classDef|class|style|linkStyle|subgraph|end|direction|click)\b/i.test(l)) continue;
      l = l.replace(/:::\w+/g, '');
      let lab = '';
      l = l.replace(/(<?)(--|==|-\.)\s*([^-=>.|][^>|]*?)\s*(-->|==>|\.->)/, (_, lt, a, t) => { lab = unq(t.trim()); return lt ? ' <-> ' : a === '-.' ? ' -.-> ' : ' -> '; });
      l = l.replace(/(<?-{2,3}>|<?={2,3}>|-\.+->|-{3,}|<-->)\s*\|([^|]*)\|/g, (_, a, t) => { lab = unq(t.trim()); return a; });
      l = l.replace(/<-{2,3}>|<={2,3}>/g, '<->').replace(/-\.+->/g, '-.->').replace(/={2,3}>/g, '->').replace(/-{2,3}>/g, '->').replace(/-{3,}/g, '--');
      l = l.replace(/\(\[([^\]]*)\]\)/g, '($1)').replace(/\[\[([^\]]*)\]\]/g, '[$1]').replace(/\[\(([^)]*)\)\]/g, '[$1]').replace(/(\w)\{\{([^}]*)\}\}/g, '$1{$2}').replace(/(\w)>([^\]>]*)\]/g, '$1[$2]').replace(/\[\/([^\]]*)\/\]/g, '[$1]').replace(/\[\\([^\]]*)\\\]/g, '[$1]');
      l = l.replace(/([\[\(\{])\s*"([^"]*)"\s*([\]\)\}])/g, '$1$2$3').replace(/&\s*/g, '');
      out.push(lab ? `${l} : ${lab}` : l);
    }
    return { lang: 'graph', code: out.join('\n') };
  }
  const looksMermaid = (lang, src) => lang === 'mermaid' || (lang === 'graph' && /^\s*(graph|flowchart)\s*(TD|TB|LR|RL|BT)?\s*;?\s*$/im.test(src.split('\n').find(l => l.trim()) || '')) || (lang === 'graph' && /-->|==>/.test(src)) || (lang === 'seq' && /->>|^\s*sequenceDiagram/m.test(src));

  /* ---------- 分步演进：用 === 标题 分隔多个画面 ---------- */
  function splitSteps(code) {
    const lines = String(code).replace(/\r/g, '').split('\n');
    if (!lines.some(l => /^===\s*/.test(l.trim()))) return null;
    const frames = []; let cur = null;
    for (const l of lines) {
      const m = l.trim().match(/^===\s*(.*)$/);
      if (m) { cur = { title: m[1].trim(), lines: [] }; frames.push(cur); }
      else if (cur) cur.lines.push(l);
      else if (l.trim()) { cur = { title: '', lines: [l] }; frames.push(cur); }
    }
    const out = frames.map(f => ({ title: f.title, code: f.lines.join('\n').trim() })).filter(f => f.code);
    return out.length >= 2 ? out : null;
  }

  const KINDS = { plot, graph, tree, cells, seq };
  const renderOne = (lang, code) => {
    if (looksMermaid(lang, code)) ({ lang, code } = fromMermaid(code));
    if (!(lang in KINDS)) throw new Error('暂不支持这种图');
    return KINDS[lang](code);
  };
  /* ---------- 可交互的函数图像：滑块、实时读数、2D / 旋转体 3D 切换（交互逻辑见 033-vizview.js 的 VizIP）---------- */
  const fmtV = v => !isFinite(v) ? '—' : Math.abs(v) >= 1e4 ? v.toExponential(2) : String(+v.toFixed(Math.abs(v) >= 10 ? 1 : 3));
  const stepOf = sl => { const r = sl.b - sl.a, p = Math.pow(10, Math.floor(Math.log10(r / 200))); return +(p).toPrecision(1); };
  const plotHint = (P, s) => { const sl = P.sliders[0]; if (!sl) return ''; const v = s[sl.name]; return P.hints.find(h => v >= h.a - 1e-9 && v <= h.b + 1e-9)?.s || ''; };
  const plotReadouts = (P, s) => P.vals.map(v => fmtV(safe(v.fn, s)));
  function ipHTML(P, code) {
    const s = plotVals(P), rd = plotReadouts(P, s), hint = plotHint(P, s);
    const mode = P.rev ? `<div class="seg vz-mode"><button aria-pressed="true" data-vm="2d">平面图像</button><button aria-pressed="false" data-vm="3d">绕 x 轴旋转体</button></div>` : '';
    const vals = P.vals.length ? `<div class="vz-vals">${P.vals.map((v, i) => `<span>${esc(v.label)} = <b class="num" data-vv="${i}">${rd[i]}</b></span>`).join('')}</div>` : '';
    const ctl = P.sliders.map((sl, i) => `<div class="vz-ctl"><div class="vz-ctl-h"><span class="vz-ctl-l">${esc(sl.label || sl.name)}</span>${i === 0 && P.hints.length ? `<span class="vz-hint" data-vh>${esc(hint)}</span>` : ''}</div><div class="vz-ctl-r"><button class="vz-play" data-vplay="${i}" aria-label="自动演示">${ico('play', '', 'fill')}</button><input type="range" min="${sl.a}" max="${sl.b}" step="${stepOf(sl)}" value="${sl.v}" data-vsl="${i}" aria-label="${esc(sl.label || sl.name)}"><output class="vz-out num" data-vo="${i}">${fmtV(sl.v)}</output></div></div>`).join('');
    return `<figure class="viz vz-ip" data-ip="${esc(code)}" title="拖动滑块观察变化">${mode}${vals}<div class="vz-stage">${drawPlot(P, s)}</div>${ctl}<span class="vz-zoom" aria-hidden="true">${ico('grow')}</span></figure>`;
  }
  return {
    has: lang => lang in KINDS || lang === 'mermaid',
    parsePlot, drawPlot, draw3D, plotVals, plotHint, plotReadouts, fmtV,
    render(lang, code, opt = {}) {
      czCtx = { card: !!opt.cloze, next: opt.nextCz || (() => czCtx.n++), n: 0, count: 0, revealAll: !!opt.revealAll, revealed: opt.revealed || null };
      try {
        const steps = splitSteps(code);
        const eyeBtn = () => czCtx.count && !czCtx.card ? `<button class="vz-eye" data-vcz-all aria-label="显示或隐藏全部填空">${ico('eye')}</button>` : '';
        if (steps) {
          const frs = steps.map((st, i) => `<div class="vz-fr" data-ft="${esc(st.title)}"${i ? ' hidden' : ''}>${renderOne(lang, st.code)}</div>`).join('');
          const dots = steps.map((_, i) => `<button class="vz-dot${i ? '' : ' on'}" data-vdot="${i}" aria-label="第 ${i + 1} 步"></button>`).join('');
          return `<figure class="viz viz-steps" data-vsi="0" title="点开放大查看"><div class="vz-frames">${frs}</div><div class="vz-bar"><button class="vz-sb" data-vs="-1" aria-label="上一步" disabled>${ico('back')}</button><div class="vz-sc"><span class="vz-sd">${dots}</span><span class="vz-sn num">1/${steps.length}</span>${steps[0].title ? `<span class="vz-st">${esc(steps[0].title)}</span>` : '<span class="vz-st" hidden></span>'}</div><button class="vz-sb" data-vs="1" aria-label="下一步">${ico('chev')}</button></div>${eyeBtn()}<span class="vz-zoom" aria-hidden="true">${ico('grow')}</span></figure>`;
        }
        if (lang === 'plot') { const P = parsePlot(code); if ((P.sliders.length || P.rev) && !P.bars) return ipHTML(P, code); }
        const out = renderOne(lang, code);
        return `<figure class="viz" title="点开放大查看">${out}${eyeBtn()}<span class="vz-zoom" aria-hidden="true">${ico('grow')}</span></figure>`;
      }
      catch (e) { return `<pre class="fig"><code>${esc(code)}</code></pre><p class="small" style="color:var(--bad)">图示无法绘制：${esc(e.message || e)}</p>`; }
      finally { czCtx = null; }
    },
    compile
  };
})();
