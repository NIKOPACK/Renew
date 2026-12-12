// 原型：把若干 src/js 文件按拼接顺序放进一个 vm 上下文，返回其中的顶层名字
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../../scripts/sources.mjs';
export function load(files, stubs = {}) {
  const ctx = vm.createContext({ console, structuredClone, setTimeout: (...a) => globalThis.setTimeout(...a), clearTimeout: (...a) => globalThis.clearTimeout(...a), ...stubs }); // 转发，mock.timers 才能接管
  const code = '"use strict";\n' + files.map(f => fs.readFileSync(path.join(ROOT, 'src/js', f), 'utf8')).join('\n');
  vm.runInContext(code, ctx, { filename: files.join('+') });
  return new Proxy({}, { get: (_, k) => vm.runInContext(String(k), ctx) }); // const/let 在同一上下文的后续脚本里可见
}
