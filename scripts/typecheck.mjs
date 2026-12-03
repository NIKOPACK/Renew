// 类型检查：对拼接后的脚本跑 tsc --checkJs（App 和 claude.ai 两个目标各一次），报错位置换算回源文件
// 类型定义在 src/types/：data.d.ts 是存下来的数据结构，globals.d.ts 是平台接口和外部库
// 用法：node scripts/typecheck.mjs          有错误时逐条列出，退出码为 1
//       node scripts/typecheck.mjs --sum    只按文件汇总错误数
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, segments, join, locator } from './sources.mjs';

const TYPES = fs.readdirSync(path.join(ROOT, 'src/types')).filter(f => f.endsWith('.d.ts')).map(f => path.join(ROOT, 'src/types', f));
// 用当前的 node 直接运行 tsc 入口脚本：不依赖 .bin 里的 shell 脚本 / .cmd，Windows 上也能用
const TSC = path.join(ROOT, 'node_modules/typescript/bin/tsc');

function check(target) {
  const OUT = path.join(ROOT, 'build/typecheck', target), segs = segments(target);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'script.js'), join(segs));
  fs.writeFileSync(path.join(OUT, 'tsconfig.json'), JSON.stringify({
    // 不开 strict：先管住数据结构和明显的类型错误，不要求处处标注
    compilerOptions: { allowJs: true, checkJs: true, noEmit: true, strict: false, skipLibCheck: true, target: 'ES2022', lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: [] },
    files: ['script.js', ...TYPES.map(f => path.relative(OUT, f))],
  }, null, 2));
  const r = spawnSync(process.execPath, [TSC, '-p', OUT, '--pretty', 'false'], { encoding: 'utf8' });
  if (r.error) throw r.error;
  const out = (r.stdout || '') + (r.stderr || '');
  const at = locator(segs), rows = [];
  for (const l of out.split('\n')) {
    const m = l.match(/script\.js\((\d+),(\d+)\): error (TS\d+): (.*)$/);
    if (m) rows.push({ target, ...at(+m[1]), col: +m[2], code: m[3], msg: m[4] });
    else if (/error TS/.test(l)) rows.push({ target, file: l.replace(/\(.*$/, ''), line: 0, col: 0, code: '', msg: l });
  }
  // tsc 没正常跑完（缺少原生包、配置错误等）却没有解析出错误：原样报出来，不能当成通过
  if (r.status !== 0 && !rows.length) rows.push({ target, file: '(tsc 没能运行)', line: 0, col: 0, code: `exit ${r.status}`, msg: out.trim() || '没有输出' });
  return rows;
}

const all = [...check('app'), ...check('artifact')];
// 两个目标共用的文件会报两次，合并成一条
const seen = new Map();
for (const r of all) { const k = `${r.file}:${r.line}:${r.col}:${r.code}:${r.msg}`; if (seen.has(k)) seen.get(k).targets.add(r.target); else seen.set(k, { ...r, targets: new Set([r.target]) }); }
const rows = [...seen.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
if (process.argv.includes('--sum')) {
  const byFile = new Map();
  for (const r of rows) byFile.set(r.file, (byFile.get(r.file) || 0) + 1);
  console.log([...byFile].sort((a, b) => b[1] - a[1]).map(([f, n]) => `${String(n).padStart(5)}  ${f}`).join('\n'));
} else for (const r of rows) console.error(`${r.file}:${r.line}:${r.col}  ${r.code} ${r.msg}${r.targets.size < 2 ? `（仅 ${[...r.targets][0]}）` : ''}`);
if (rows.length) { console.error(`\n类型检查：${rows.length} 个错误`); process.exit(1); }
console.log('类型检查通过');
