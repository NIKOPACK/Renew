// 构建脚本：生成 Capacitor App / 独立网页版使用的 www/ 目录（依赖全部本地化，可离线）
// 用法：node scripts/build.mjs
// 课程内容：编译 content/ 下的课程；环境变量 RENEW_CONTENT 可以追加其他目录（用系统路径分隔符分隔），
//          例如把私有课程放在仓库外：RENEW_CONTENT=../my-courses npm run build
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { build as esbuild, transform as esTransform } from 'esbuild';
import { segments, join } from './sources.mjs';
import { lintTarget, report } from './lint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'build', 'data');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const r = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const cp = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
const copyData = to => fs.cpSync(DATA, to, { recursive: true });

function buildContent() {
  const dirs = [path.join(ROOT, 'content'), ...(process.env.RENEW_CONTENT || '').split(path.delimiter).filter(Boolean).map(d => path.resolve(d))];
  const py = process.platform === 'win32' ? 'python' : 'python3';
  process.stdout.write(execFileSync(py, [path.join(ROOT, 'scripts/build_content.py'), DATA, ...dirs], { encoding: 'utf8' }));
}

const css = r('src/css/app.css'), body = r('src/body.html').trim();
const NM = path.join(ROOT, 'node_modules');
// KaTeX 样式：只保留 woff2 字体（所有现代浏览器都支持）
const KX = path.join(NM, 'katex/dist');
function katexCSS() {
  return fs.readFileSync(path.join(KX, 'katex.min.css'), 'utf8')
    .replace(/font-display:block/g, 'font-display:swap')
    .replace(/src:url\(fonts\/([\w-]+)\.woff2\) format\("woff2"\)(,url\([^)]*\) format\("[\w]+"\))*/g, (_, f) =>
      `src:url(fonts/${f}.woff2) format("woff2")`);
}
// 拼接源文件（顺序见 sources.mjs）。拼接前先检查：两个文件定义了同名的顶层函数 / 变量时，后一个会悄悄覆盖前一个，直接让构建失败
function script() {
  const segs = segments('app');
  const bad = lintTarget('app', segs, { onlyRedeclare: true });
  if (bad.length) {
    report(bad);
    console.error(`\napp：${bad.some(p => p.fatal) ? '有语法错误' : '上面这些顶层名字重复定义了（拼接后后一个会覆盖前一个）'}，构建中止`);
    process.exit(1);
  }
  const b64 = f => 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'resources', f)).toString('base64');
  const brand = b64('brand-mark.png'), brandDark = b64('brand-mark-dark.png');
  return join(segs).replaceAll('__VERSION__', pkg.version).replaceAll('__BRAND_MARK_DARK__', brandDark).replaceAll('__BRAND_MARK__', brand);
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
  const rawJs = script();
  // 压缩空白与语法但保留顶层全局标识符（跨拼接脚本、调试与 e2e 直接访问全局名）
  const [jsRes, cssRes] = await Promise.all([
    esTransform(rawJs, { loader: 'js', charset: 'utf8', minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, legalComments: 'none', target: ['es2020', 'safari15'] }),
    esTransform(css, { loader: 'css', charset: 'utf8', minify: true, target: ['chrome90', 'safari15'] }),
  ]);
  const js = jsRes.code, minCss = cssRes.code;
  w(path.join(WWW, 'app.js'), js);
  w(path.join(WWW, 'app.css'), minCss);
  w(path.join(WWW, 'index.html'), `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="format-detection" content="telephone=no">
<meta name="theme-color" content="#f5f4f0" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#141414" media="(prefers-color-scheme: dark)">
<title>温新 Renew</title>
<meta name="description" content="像刷帖子一样学习的开源记忆卡片 App（FSRS 间隔复习 + 互动可视化 + 自带 Key 的 AI 制卡与答疑）">
<meta property="og:title" content="温新 Renew">
<meta property="og:description" content="像刷帖子一样学习的开源记忆卡片 App（FSRS 间隔复习 + 互动可视化 + 自带 Key 的 AI 制卡与答疑）">
<meta property="og:type" content="website">
<link rel="icon" type="image/png" href="favicon-64.png">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
${['KaTeX_Main-Regular', 'KaTeX_Math-Italic', 'KaTeX_Main-Bold', 'KaTeX_Size1-Regular', 'KaTeX_Size2-Regular'].map(f => `<link rel="preload" as="font" type="font/woff2" href="vendor/katex/fonts/${f}.woff2" crossorigin>`).join('\n')}
<link rel="stylesheet" href="vendor/katex/katex.min.css">
<link rel="stylesheet" href="app.css">
</head>
<body>
${body}
<script defer src="vendor/katex.min.js"></script>
<script defer src="app.js"></script>
</body>
</html>
`);
  cp(path.join(NM, 'katex/dist/katex.min.js'), path.join(WWW, 'vendor/katex.min.js'));
  w(path.join(WWW, 'vendor/katex/katex.min.css'), katexCSS());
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
await buildApp();
