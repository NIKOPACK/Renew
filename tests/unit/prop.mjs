// 零依赖属性测试（Property-Based Testing）辅助模块：可复现随机生成器 + 源码上下文加载
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../../scripts/sources.mjs';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(seed = 20261209) {
    this.seed = seed >>> 0;
    this.next = mulberry32(this.seed);
  }
  float(min = 0, max = 1) { return min + this.next() * (max - min); }
  int(min, max) { return Math.floor(this.float(min, max + 1)); }
  bool(p = 0.5) { return this.next() < p; }
  pick(arr) { return arr[this.int(0, arr.length - 1)]; }
  shuffle(arr) {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
}

const SAFE_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
const EXT_ID_CHARS = SAFE_CHARS + '.中文αβ';
const BAD_ID_CHARS = ['"', "'", '<', '>', '&', '\\', '`', '\x00', '\n', '\r', '\t', '\x1f', '\x7f'];

export const arb = {
  int: (min, max) => r => r.int(min, max),
  float: (min, max) => r => r.float(min, max),
  bool: (p = 0.5) => r => r.bool(p),
  pick: arr => r => r.pick(arr),
  oneOf: (...gens) => r => gens[r.int(0, gens.length - 1)](r),
  array: (gen, min = 0, max = 8) => r => {
    const n = r.int(min, max);
    return Array.from({ length: n }, () => gen(r));
  },
  string: (chars = SAFE_CHARS, min = 1, max = 20) => r => {
    const n = r.int(min, max);
    let s = '';
    for (let i = 0; i < n; i++) s += chars[r.int(0, chars.length - 1)];
    return s;
  },
  safeId: (min = 1, max = 24) => arb.string(SAFE_CHARS, min, max),
  appId: (min = 1, max = 120) => arb.string(EXT_ID_CHARS, min, max),
  badId: () => r => {
    const prefix = arb.string(SAFE_CHARS, 0, 8)(r);
    const bad = r.pick(BAD_ID_CHARS);
    const suffix = arb.string(SAFE_CHARS, 0, 8)(r);
    return `${prefix}${bad}${suffix}`;
  },
  xssPayload: () => r => r.pick([
    '<img src=x onerror=alert(1)>',
    '"><svg onload=alert(1)>',
    '<script>alert(1)</script>',
    'javascript:alert(1)',
    '  JaVaScRiPt:alert(document.cookie)',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:text/html,<script>alert(1)</script>',
    '../../etc/passwd',
    'red;background:url(javascript:alert(1))',
    'a" onclick="alert(1)" x="',
  ]),
  record: shape => r => {
    const out = {};
    for (const [k, g] of Object.entries(shape)) out[k] = typeof g === 'function' ? g(r) : g;
    return out;
  },
};

function formatVal(v) {
  try { return JSON.stringify(v, (_, x) => (x instanceof Uint8Array ? `<Uint8Array(${x.length})>` : x))?.slice(0, 400); }
  catch { return String(v); }
}

export function forAll(gen, prop, { runs = 80, seed = Number(process.env.PROP_SEED || 20261209) } = {}) {
  const rng = new Rng(seed);
  for (let i = 0; i < runs; i++) {
    const input = gen(rng);
    try {
      const ok = prop(input, i);
      if (ok === false) throw new Error('property returned false');
    } catch (err) {
      err.message = `[Property failed at run ${i + 1}/${runs}, seed=${seed}] input=${formatVal(input)}\n${err.message}`;
      throw err;
    }
  }
}

export async function forAllAsync(gen, prop, { runs = 60, seed = Number(process.env.PROP_SEED || 20261209) } = {}) {
  const rng = new Rng(seed);
  for (let i = 0; i < runs; i++) {
    const input = gen(rng);
    try {
      const ok = await prop(input, i);
      if (ok === false) throw new Error('property returned false');
    } catch (err) {
      err.message = `[Async property failed at run ${i + 1}/${runs}, seed=${seed}] input=${formatVal(input)}\n${err.message}`;
      throw err;
    }
  }
}

// 加载任意 src/ 下源文件（支持 src/js/*、src/platform/*、src/ai/*）
export function loadSrc(files, stubs = {}) {
  const ctxObj = {
    console,
    structuredClone,
    setTimeout: (...a) => globalThis.setTimeout(...a),
    clearTimeout: (...a) => globalThis.clearTimeout(...a),
  };
  Object.defineProperties(ctxObj, Object.getOwnPropertyDescriptors(stubs));
  const ctx = vm.createContext(ctxObj);
  const code = '"use strict";\n' + files.map(f => {
    const full = f.startsWith('src/') ? path.join(ROOT, f) : path.join(ROOT, 'src/js', f);
    return fs.readFileSync(full, 'utf8');
  }).join('\n');
  vm.runInContext(code, ctx, { filename: files.join('+') });
  return new Proxy({}, {
    get: (_, k) => vm.runInContext(String(k), ctx),
    set: (_, k, v) => { ctx[k] = v; return true; },
  });
}
