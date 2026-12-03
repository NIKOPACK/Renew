// 类型检查（试行，尚未加入 npm test）：对拼接后的 App 脚本跑 tsc --checkJs，报错位置换算回源文件
// 用法：node scripts/typecheck.mjs          按文件汇总错误数
//       node scripts/typecheck.mjs --all    逐条列出
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, segments, join, locator } from './sources.mjs';

const OUT = path.join(ROOT, 'build/typecheck');
fs.mkdirSync(OUT, { recursive: true });
const segs = segments('app');
fs.writeFileSync(path.join(OUT, 'app.js'), join(segs));
// 页面另外加载的库，以及运行环境注入到 window 上的对象
fs.writeFileSync(path.join(OUT, 'externals.d.ts'), `declare const katex: any;
declare const pdfjsLib: any;
declare const mammoth: any;
declare const Capacitor: any;
interface Window { claude?: any; Anthropic?: any; pdfjsLib?: any; mammoth?: any; Capacitor?: any; }
`);
fs.writeFileSync(path.join(OUT, 'tsconfig.json'), JSON.stringify({
  compilerOptions: { allowJs: true, checkJs: true, noEmit: true, strict: false, skipLibCheck: true, target: 'ES2022', lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: [] },
  files: ['app.js', 'externals.d.ts'],
}, null, 2));

let out = '';
try { execFileSync(path.join(ROOT, 'node_modules/.bin/tsc'), ['-p', OUT, '--pretty', 'false'], { encoding: 'utf8', stdio: 'pipe' }); }
catch (e) { out = (e.stdout || '') + (e.stderr || ''); }

const at = locator(segs), rows = [];
for (const l of out.split('\n')) {
  const m = l.match(/^.*app\.js\((\d+),(\d+)\): error (TS\d+): (.*)$/);
  if (m) rows.push({ ...at(+m[1]), col: +m[2], code: m[3], msg: m[4] });
  else if (/error TS/.test(l)) rows.push({ file: '(其他)', line: 0, col: 0, code: '', msg: l });
}
if (process.argv.includes('--all')) for (const r of rows) console.log(`${r.file}:${r.line}:${r.col}  ${r.code} ${r.msg}`);
const byFile = new Map(), byCode = new Map();
for (const r of rows) { byFile.set(r.file, (byFile.get(r.file) || 0) + 1); byCode.set(r.code, (byCode.get(r.code) || 0) + 1); }
console.log([...byFile].sort((a, b) => b[1] - a[1]).map(([f, n]) => `${String(n).padStart(5)}  ${f}`).join('\n'));
console.log('\n按错误类型：' + [...byCode].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([c, n]) => `${c}×${n}`).join('  '));
console.log(`\n类型检查：${rows.length} 个错误`);
