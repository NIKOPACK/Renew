// 拼接顺序：构建（build.mjs）和检查（lint.mjs）共用，保证检查的就是实际打包的那份脚本
//   "use strict" → 协议文本 LEGAL → 平台文件 → src/js 按文件名排序（late 文件插在启动模块之前）
// 所有文件拼成一个普通脚本，共享同一个全局作用域：任何文件的顶层名字其他文件都能直接用
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const r = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

export const TARGETS = {
  app: { platform: ['src/platform/common.js', 'src/ai/clients.js', 'src/platform/device.js'], late: ['src/ai/settings.js', 'src/ai/models.js'] },
  artifact: { platform: ['src/platform/common.js', 'src/platform/claude.js', 'src/ai/clients.js'], late: ['src/ai/settings.js', 'src/ai/models.js'] },
};

// 隐私政策与用户协议：docs/ 下的 Markdown 是唯一来源，构建时嵌入 App；ver 取两份文件中较新的更新日期，变了就在 App 里重新征求同意
function legal() {
  const doc = f => r('docs/' + f).replace(/^# .*\n+/, '');
  const privacy = doc('privacy.md'), terms = doc('terms.md');
  const ver = [privacy, terms].map(s => (s.match(/更新日期：(\d{4}-\d{2}-\d{2})/) || [])[1]).sort().pop();
  if (!ver) throw new Error('docs/privacy.md、docs/terms.md 缺少「更新日期：YYYY-MM-DD」');
  return `const LEGAL = ${JSON.stringify({ ver, privacy, terms })};`;
}

// 按拼接顺序返回 [{file, code}]
export function segments(target) {
  const t = TARGETS[target];
  if (!t) throw new Error('未知目标：' + target);
  const core = fs.readdirSync(path.join(ROOT, 'src/js')).filter(f => f.endsWith('.js')).sort().map(f => 'src/js/' + f);
  const files = [...t.platform];
  for (const f of core) { if (f.endsWith('-boot.js')) files.push(...t.late); files.push(f); }
  return [{ file: '(开头)', code: '"use strict";' }, { file: 'docs/*.md（LEGAL）', code: legal() }, ...files.map(file => ({ file, code: r(file) }))];
}

export const join = segs => segs.map(s => s.code).join('\n');

// 拼接后的行号 → 源文件和文件内行号
export function locator(segs) {
  const starts = []; let line = 1;
  for (const s of segs) { starts.push(line); line += s.code.split('\n').length; }
  return ln => { let i = starts.length - 1; while (i > 0 && starts[i] > ln) i--; return { file: segs[i].file, line: ln - starts[i] + 1 }; };
}
