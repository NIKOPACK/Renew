// 代码检查：对实际打包的那份拼接脚本跑 ESLint（App 和 claude.ai 两个目标各一次），报错位置换算回源文件
// 用法：node scripts/lint.mjs            检查全部规则，有问题时退出码为 1
//       build.mjs 只用其中的「重复定义」检查（onlyRedeclare），有问题就中止构建
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import globals from 'globals';
import { segments, join, locator } from './sources.mjs';

// 页面里用 <script> 另外加载、或由运行环境注入的全局变量
const EXTERNAL = {
  katex: 'readonly', pdfjsLib: 'readonly', mammoth: 'readonly', Capacitor: 'readonly', AnthropicSDK: 'readonly',
};

// 只挑能抓到真问题的规则，不管代码风格
const RULES = {
  'no-redeclare': ['error', { builtinGlobals: false }],      // 两个文件定义了同名函数 / 变量：后一个悄悄覆盖前一个
  'no-undef': 'error',                                          // 名字拼错、用了已删掉的函数
  'no-unused-vars': ['error', { vars: 'all', args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_' }], // 没人用的死代码
  'no-dupe-keys': 'error', 'no-dupe-args': 'error', 'no-duplicate-case': 'error', 'no-dupe-else-if': 'error',
  'no-const-assign': 'error', 'no-func-assign': 'error', 'no-class-assign': 'error', 'no-import-assign': 'error',
  'no-self-assign': 'error', 'no-unreachable': 'error', 'no-unsafe-finally': 'error', 'no-unsafe-negation': 'error',
  'use-isnan': 'error', 'valid-typeof': 'error', 'no-compare-neg-zero': 'error', 'no-sparse-arrays': 'error',
  'no-loss-of-precision': 'error', 'no-setter-return': 'error', 'getter-return': 'error', 'no-async-promise-executor': 'error',
  'constructor-super': 'error', 'no-this-before-super': 'error', 'no-new-native-nonconstructor': 'error', 'no-obj-calls': 'error',
};

const linter = new Linter();

// 返回 [{target, file, line, column, rule, message, fatal}]
// onlyRedeclare：构建时用，只报重名和语法错误（源码里给别的规则写的 eslint-disable 注释不算问题）
export function lintTarget(target, segs = segments(target), { onlyRedeclare = false } = {}) {
  const code = join(segs), at = locator(segs);
  const rules = onlyRedeclare ? { 'no-redeclare': RULES['no-redeclare'] } : RULES;
  const msgs = linter.verify(code, {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: { ...globals.browser, ...EXTERNAL } },
    linterOptions: { reportUnusedDisableDirectives: onlyRedeclare ? 'off' : 'error' },
    rules,
  }, { filename: `${target}.js` });
  return msgs.filter(m => !onlyRedeclare || m.fatal || m.ruleId === 'no-redeclare')
    .map(m => ({ target, ...at(m.line), column: m.column, rule: m.fatal ? '语法错误' : m.ruleId || 'eslint-disable 注释', message: m.message, fatal: !!m.fatal }));
}

// oneTarget：只检查了一个目标（构建时），不标「仅 app / 仅 artifact」
export function report(list, { oneTarget = false } = {}) {
  // 两个目标共用的文件会报两次，合并成一条
  const seen = new Map();
  for (const p of list) {
    const k = `${p.file}:${p.line}:${p.column}:${p.rule}:${p.message}`;
    if (seen.has(k)) seen.get(k).targets.add(p.target); else seen.set(k, { ...p, targets: new Set([p.target]) });
  }
  const rows = [...seen.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  for (const p of rows) console.error(`${p.file}:${p.line}:${p.column}  ${p.message}  (${p.rule}${!oneTarget && p.targets.size < 2 ? '，仅 ' + [...p.targets][0] : ''})`);
  return rows.length;
}

const real = p => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  const n = report([...lintTarget('app'), ...lintTarget('artifact')]);
  if (n) { console.error(`\n代码检查：${n} 个问题`); process.exit(1); }
  console.log('代码检查通过');
}
