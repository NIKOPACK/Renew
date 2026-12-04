// 构建脚本：同一份源码生成两个目标
//   app       Capacitor App / 普通浏览器使用的 www/ 目录（依赖全部本地化，可离线）
//   artifact  可发布到 claude.ai Artifact 的单文件网页（dist/artifact/，使用 claude.ai 提供的存储与 AI）
// 用法：node scripts/build.mjs [app|artifact|all]
// 课程内容：编译 content/ 下的课程；环境变量 RENEW_CONTENT 可以追加其他目录（用系统路径分隔符分隔），
//          例如把私有课程放在仓库外：RENEW_CONTENT=../my-courses npm run build
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { build as esbuild } from 'esbuild';
import { segments, join } from './sources.mjs';
import { lintTarget, report } from './lint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'build', 'data');
const target = process.argv[2] || 'all';
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const r = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const cp = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
const copyData = to => { for (const f of fs.readdirSync(DATA)) cp(path.join(DATA, f), path.join(to, f)); };

function buildContent() {
  const dirs = [path.join(ROOT, 'content'), ...(process.env.RENEW_CONTENT || '').split(path.delimiter).filter(Boolean).map(d => path.resolve(d))];
  const py = process.platform === 'win32' ? 'python' : 'python3';
  process.stdout.write(execFileSync(py, [path.join(ROOT, 'scripts/build_content.py'), DATA, ...dirs], { encoding: 'utf8' }));
}

const css = r('src/css/app.css'), body = r('src/body.html').trim();
/* claude.ai 版从 CDN 加载的第三方库：网址里的版本号和完整性校验值（SRI）都按 node_modules 里的同一份文件生成
   （CDN 上的文件和 npm 包逐字节相同），升级依赖后自动跟着变；CDN 上的文件被改动时浏览器拒绝执行。
   源码里写 __CDN(包名/文件)__ 和 __SRI(包名/文件)__，拼接时替换（见 src/platform/claude.js） */
const NM = path.join(ROOT, 'node_modules');
const ver = name => JSON.parse(fs.readFileSync(path.join(NM, name, 'package.json'), 'utf8')).version;
const sri = file => 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(path.join(NM, file))).digest('base64');
const cdn = file => { const [name, ...rest] = file.split('/'); return `https://cdn.jsdelivr.net/npm/${name}@${ver(name)}/${rest.join('/')}`; };
// KaTeX 样式：只保留 woff2 字体（所有现代浏览器都支持）；inline 为 true 时把字体转成 data URI
const KX = path.join(ROOT, 'node_modules/katex/dist');
function katexCSS(inline) {
  return fs.readFileSync(path.join(KX, 'katex.min.css'), 'utf8').replace(/src:url\(fonts\/([\w-]+)\.woff2\) format\("woff2"\)(,url\([^)]*\) format\("[\w]+"\))*/g, (_, f) =>
    `src:url(${inline ? 'data:font/woff2;base64,' + fs.readFileSync(path.join(KX, 'fonts', f + '.woff2')).toString('base64') : 'fonts/' + f + '.woff2'}) format("woff2")`);
}
// 拼接源文件（顺序见 sources.mjs）。拼接前先检查：两个文件定义了同名的顶层函数 / 变量时，后一个会悄悄覆盖前一个，直接让构建失败
function script(target) {
  const segs = segments(target);
  const bad = lintTarget(target, segs, { onlyRedeclare: true });
  if (bad.length) {
    report(bad, { oneTarget: true });
    console.error(`\n${target}：${bad.some(p => p.fatal) ? '有语法错误' : '上面这些顶层名字重复定义了（拼接后后一个会覆盖前一个）'}，构建中止`);
    process.exit(1);
  }
  const b64 = f => 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'resources', f)).toString('base64');
  const brand = b64('brand-mark.png'), brandDark = b64('brand-mark-dark.png');
  return join(segs).replace(/__CDN\(([\w./-]+)\)__/g, (_, f) => cdn(f)).replace(/__SRI\(([\w./-]+)\)__/g, (_, f) => sri(f)).replaceAll('__VERSION__', pkg.version).replaceAll('__BRAND_MARK_DARK__', brandDark).replaceAll('__BRAND_MARK__', brand);
}

function buildArtifact() {
  const js = script('artifact');
  const html = `<title>温新</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&display=swap">
<style>
${katexCSS(true)}
${css}</style>

${body}

<script src="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/${ver('katex')}/katex.min.js" integrity="${sri('katex/dist/katex.min.js')}" crossorigin="anonymous"></script>
<script>
${js}</script>
`;
  const OUT = path.join(ROOT, 'dist/artifact');
  fs.rmSync(OUT, { recursive: true, force: true });
  w(path.join(OUT, 'index.html'), html); copyData(path.join(OUT, 'data'));
  console.log(`artifact: ${(html.length / 1024).toFixed(0)} KB -> dist/artifact/`);
}

/* App 的内容安全策略：脚本只能来自 App 自带的文件（不许内联脚本和 eval），万一有内容混进页面也执行不了。
   图片、网络请求要放开 https/http：笔记里的网络图片、链接预览、自定义的 AI 服务地址都可能在任意域名上；
   样式要 'unsafe-inline'（界面大量用 style 属性），字体允许 Google Fonts（「思源黑体/宋体」选项）。
   Capacitor 的原生桥脚本在本策略之前注入（或由 WebView 在文档开始时注入），不受影响。
   iOS 上页面来自自定义协议 capacitor://localhost，不依赖 'self' 对自定义协议的匹配，显式写上（Android 是 https://localhost，'self' 即可）。 */
const SELF = "'self' capacitor://localhost";
const CSP = [
  `default-src ${SELF}`, `script-src ${SELF}`, `style-src ${SELF} 'unsafe-inline' https://fonts.googleapis.com`,
  `font-src ${SELF} data: https://fonts.gstatic.com`, `img-src ${SELF} data: blob: https: http:`, `media-src ${SELF} data: blob: https: http:`,
  `connect-src ${SELF} data: blob: https: http:`, `worker-src ${SELF} blob:`, "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');
async function buildApp() {
  const WWW = path.join(ROOT, 'www');
  fs.rmSync(WWW, { recursive: true, force: true });
  const js = script('app');
  w(path.join(WWW, 'app.js'), js);
  w(path.join(WWW, 'app.css'), css);
  w(path.join(WWW, 'index.html'), `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="format-detection" content="telephone=no">
<meta name="theme-color" content="#f5f4f0" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#141414" media="(prefers-color-scheme: dark)">
<title>温新</title>
<link rel="icon" type="image/png" href="favicon-64.png">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="stylesheet" href="vendor/katex/katex.min.css">
<link rel="stylesheet" href="app.css">
</head>
<body>
${body}
<script src="vendor/katex.min.js"></script>
<script src="app.js"></script>
</body>
</html>
`);
  cp(path.join(NM, 'katex/dist/katex.min.js'), path.join(WWW, 'vendor/katex.min.js'));
  w(path.join(WWW, 'vendor/katex/katex.min.css'), katexCSS(false));
  for (const f of fs.readdirSync(path.join(KX, 'fonts')).filter(f => f.endsWith('.woff2'))) cp(path.join(KX, 'fonts', f), path.join(WWW, 'vendor/katex/fonts', f));
  cp(path.join(NM, 'pdfjs-dist/build/pdf.min.js'), path.join(WWW, 'vendor/pdf.min.js'));
  cp(path.join(NM, 'pdfjs-dist/build/pdf.worker.min.js'), path.join(WWW, 'vendor/pdf.worker.min.js'));
  cp(path.join(NM, 'mammoth/mammoth.browser.min.js'), path.join(WWW, 'vendor/mammoth.browser.min.js'));
  await esbuild({ entryPoints: [path.join(ROOT, 'src/sdk-entry.mjs')], bundle: true, minify: true, format: 'iife', platform: 'browser', target: ['es2020', 'safari15'], outfile: path.join(WWW, 'vendor/anthropic-sdk.js'), logLevel: 'warning' });
  copyData(path.join(WWW, 'data'));
  for (const f of fs.readdirSync(path.join(ROOT, 'resources/web'))) cp(path.join(ROOT, 'resources/web', f), path.join(WWW, f)); // 图标由 scripts/make_icons.py 生成
  const size = d => fs.readdirSync(d, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
  console.log(`app: www/ ${(size(WWW) / 1048576).toFixed(1)} MB (app.js ${(js.length / 1024).toFixed(0)} KB)`);
}

buildContent();
if (target === 'artifact' || target === 'all') buildArtifact();
if (target === 'app' || target === 'all') await buildApp();
