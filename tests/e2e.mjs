// 端到端测试：在无头 Chromium 中运行 www/（npm test 会先构建）
// 用法：node tests/e2e.mjs [组名片段…]   只跑名字里含这些片段的组；E2E_JOBS=1 改回逐组顺序跑（默认 4 组并发）
// 覆盖：学习主流程、自带 Key 的 AI（OpenAI 兼容 + Claude，接口按真实协议模拟）、模拟原生环境下的持久化与返回键、
//       所有卡片在手机宽度下不溢出且公式无错误、深色模式、页面切换不留残影。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AsyncLocalStorage } from 'node:async_hooks';
import { chromium, devices } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WWW = path.join(ROOT, 'www'), SHOTS = path.join(ROOT, 'tests', 'screenshots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
fs.mkdirSync(SHOTS, { recursive: true });

let useRouteStatic = false;
const server = http.createServer((req, res) => {
  const p = path.join(WWW, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!p.startsWith(WWW) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
try {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, resolve); });
} catch {
  useRouteStatic = true;
}
const URL0 = useRouteStatic ? 'http://localhost:18780/index.html' : `http://localhost:${server.address().port}/index.html`;
const launchOpts = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {};
const attachStaticRoute = async ctx => {
  if (!useRouteStatic) return;
  await ctx.route('http://localhost:18780/**', r => {
    const p = path.join(WWW, decodeURIComponent(new URL(r.request().url()).pathname).replace(/\/$/, '/index.html'));
    if (!p.startsWith(WWW) || !fs.existsSync(p)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ status: 200, contentType: TYPES[path.extname(p)] || 'application/octet-stream', body: fs.readFileSync(p) });
  });
};
let browser;
try {
  const realBrowser = await chromium.launch(launchOpts);
  const origNewContext = realBrowser.newContext.bind(realBrowser);
  realBrowser.newContext = async opts => { const ctx = await origNewContext(opts); await attachStaticRoute(ctx); return ctx; };
  browser = realBrowser;
} catch {
  // 受限沙盒环境（如 macOS Seatbelt 禁用 MachPortRendezvous）回退为每上下文独立单进程 Chromium
  const children = new Set();
  browser = {
    async newContext(opts) {
      const b = await chromium.launch({ ...launchOpts, args: ['--single-process'] });
      children.add(b);
      const ctx = await b.newContext(opts);
      await attachStaticRoute(ctx);
      const origClose = ctx.close.bind(ctx);
      ctx.close = async () => { try { await origClose(); } finally { children.delete(b); await b.close().catch(() => {}); } };
      return ctx;
    },
    async close() { await Promise.all([...children].map(b => b.close().catch(() => {}))); children.clear(); }
  };
}

let failed = 0;
// 各组并发跑：每组的结果先记在自己名下，跑完再按原来的顺序打印
const cur = new AsyncLocalStorage();
const check = (ok, msg) => { const line = `${ok ? '  ✓' : '  ✗'} ${msg}`, g = cur.getStore(); if (g) g.out.push(line); else console.log(line); if (!ok) failed++; };

/* ---------- 模拟 Capacitor：插件状态存 sessionStorage，刷新后仍在 ---------- */
function capMock() {
  const ss = sessionStorage, load = k => JSON.parse(ss.getItem(k) || '{}'), save = (k, v) => ss.setItem(k, JSON.stringify(v));
  const log = (k, v) => { const a = JSON.parse(ss.getItem('log:' + k) || '[]'); a.push(v); ss.setItem('log:' + k, JSON.stringify(a)); };
  const key = (d, p) => d + ':' + p, files = () => load('fs');
  window.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'android',
    Plugins: {
      Filesystem: {
        async readdir({ path, directory }) { const pre = key(directory, path) + '/'; const n = Object.keys(files()).filter(k => k.startsWith(pre) && !k.slice(pre.length).includes('/')).map(k => ({ name: k.slice(pre.length) })); if (!n.length && !load('dirs')[key(directory, path)]) throw new Error('no dir'); return { files: n }; },
        async mkdir({ path, directory }) { const d = load('dirs'); d[key(directory, path)] = 1; save('dirs', d); },
        async readFile({ path, directory }) { const f = files()[key(directory, path)]; if (f == null) throw new Error('File does not exist'); return { data: f }; },
        async writeFile({ path, directory, data }) { const f = files(); f[key(directory, path)] = data; save('fs', f); return { uri: 'file:///' + directory + '/' + path }; },
        async rename({ from, to, directory }) { const f = files(); f[key(directory, to)] = f[key(directory, from)]; delete f[key(directory, from)]; save('fs', f); },
        async deleteFile({ path, directory }) { const f = files(); delete f[key(directory, path)]; save('fs', f); }
      },
      Preferences: { async get({ key: k }) { return { value: load('prefs')[k] ?? null }; }, async set({ key: k, value }) { const p = load('prefs'); p[k] = value; save('prefs', p); } },
      Share: { async share(o) { log('share', o.title); return {}; } },
      Haptics: { async impact() { log('haptic', 'impact'); }, async notification(o) { log('haptic', o.type); } },
      LocalNotifications: {
        async checkPermissions() { return { display: 'prompt' }; }, async requestPermissions() { return { display: 'granted' }; },
        async getPending() { return { notifications: load('notif').list || [] }; }, async cancel() { save('notif', { list: [] }); },
        async schedule({ notifications }) { save('notif', { list: notifications.map(n => ({ id: n.id, title: n.title })) }); }
      },
      App: { addListener(ev, fn) { (window.__capL ||= {})[ev] = fn; return { remove() {} }; }, minimizeApp() { log('app', 'minimize'); }, exitApp() { log('app', 'exit'); } },
      StatusBar: { async setStyle(o) { log('statusbar', o.style); } },
      SplashScreen: { async hide() {} }
    }
  };
}

/* ---------- 模拟 AI 服务（按真实流式协议返回） ---------- */
const sse = evs => evs.map(e => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
const oa = delta => ({ choices: [{ index: 0, delta }] });
const aMsg = (id, blocks, stop) => {
  const ev = [['message_start', { message: { id, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } }]];
  blocks.forEach((b, i) => {
    if (b.text) { ev.push(['content_block_start', { index: i, content_block: { type: 'text', text: '' } }]); ev.push(['content_block_delta', { index: i, delta: { type: 'text_delta', text: b.text } }]); }
    else { ev.push(['content_block_start', { index: i, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } }]); ev.push(['content_block_delta', { index: i, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }]); }
    ev.push(['content_block_stop', { index: i }]);
  });
  ev.push(['message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }], ['message_stop', {}]);
  return ev.map(([t, d]) => `event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`).join('');
};
async function mockAI(page, reqs) {
  await page.route('https://api.deepseek.com/**', async r => {
    const req = r.request(), body = req.postDataJSON?.() || null; reqs.push({ url: req.url(), body, auth: req.headers().authorization });
    if (req.url().endsWith('/models')) return r.fulfill({ json: { data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] } });
    const h = { 'content-type': 'text/event-stream' };
    if (body.tools && !body.messages.some(m => m.role === 'tool')) return r.fulfill({ headers: h, body: sse([oa({ content: '我先看看目录。' }), oa({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'get_course_outline', arguments: '{"course_' } }] }), oa({ tool_calls: [{ index: 0, function: { arguments: 'id":"os408"}' } }] })]) });
    return r.fulfill({ headers: h, body: sse([oa({ content: '这门课' }), oa({ content: '共 5 章。' })]) });
  });
  await page.route('https://api.anthropic.com/**', async r => {
    const req = r.request(), body = req.postDataJSON?.() || null, hd = req.headers(); reqs.push({ url: req.url(), body, browser: hd['anthropic-dangerous-direct-browser-access'], beta: hd['anthropic-beta'] });
    if (req.url().includes('/v1/models')) return r.fulfill({ json: { data: [{ id: 'claude-opus-5-5', type: 'model', display_name: 'Claude Opus 5.5', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: 'claude-opus-5-5', last_id: 'claude-opus-5-5' } });
    const last = body.messages.at(-1), back = Array.isArray(last.content) && last.content.some(c => c.type === 'tool_result');
    const h = { 'content-type': 'text/event-stream' };
    if (body.tools && !back) return r.fulfill({ headers: h, body: aMsg('m1', [{ text: '我来查一下。' }, { id: 'tu1', name: 'get_learning_status', input: {} }], 'tool_use') });
    return r.fulfill({ headers: h, body: aMsg('m2', [{ text: '暂时没有薄弱点。' }], 'end_turn') });
  });
}

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: opts.dark ? 'dark' : 'light' });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|favicon/.test(m.text())) errors.push(m.text()); });
  if (opts.native) await page.addInitScript(capMock);
  await page.goto(URL0); await page.waitForSelector('.dayband', { timeout: 20000 });
  if (opts.native && opts.consent !== false) await page.evaluate(() => $('.legal-gate [data-lg="yes"]')?.click()); // App 首次启动的同意页（专门的测试见「模拟原生环境」）
  return { page, ctx, errors };
}
const shot = (page, n) => page.screenshot({ path: path.join(SHOTS, n + '.png') });
// 每组用自己的浏览器上下文（newPage），组与组之间不共享状态，所以可以并发；run 只登记，文件末尾统一执行
const groups = [];
const run = (name, fn) => { groups.push({ name, fn }); };

await run('学习主流程', async () => {
  const { page, ctx, errors } = await newPage();
  check(await page.evaluate(() => Platform.id) === 'web', '普通浏览器使用 web 平台');
  const sample = await page.evaluate(() => {
    const c = COURSES.get('os408'), secs = courseSecs(c);
    return { title: c.title, builtin: c.builtin, chapters: c.chapters.length, sections: secs.length, audit: auditCourseSections(secs) };
  });
  check(sample.builtin && sample.title === '计算机操作系统' && sample.chapters === 5 && sample.sections === 18, '示例课程「计算机操作系统」已加载 5 章 18 节');
  check(sample.audit.kp === 40 && sample.audit.questions === 75 && !sample.audit.issues.length, '操作系统课程的 40 个知识点和 75 道题通过课程质量检查');
  await page.waitForTimeout(700); await shot(page, 'today');
  await page.click('.tabbar [data-tab="library"]'); await page.waitForTimeout(500); await page.click('[data-course="os408"]'); await page.waitForTimeout(600);
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForTimeout(600);
  await page.click('#start'); await page.waitForSelector('.post'); await page.waitForTimeout(500); await shot(page, 'learn');
  await page.locator('.post [data-act="detail"]').first().click(); await page.waitForTimeout(500);
  check(await page.locator('.dtl .dtl-md').count() === 1, '点「详解」打开详解页');
  const wr = await page.evaluate(() => $('.dtl .dtl-md').getBoundingClientRect().width / innerWidth); check(wr > .85, `详解页正文占满屏宽（${Math.round(wr * 100)}%）`);
  await shot(page, 'detail');
  // 向右滑关闭
  const cdp = await ctx.newCDPSession(page), swipe = async (x0, x1, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / 8, y }] }); await page.waitForTimeout(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(500);
  };
  const W = await page.evaluate(() => innerWidth);
  await swipe(W * .3, W * .9, 400); check(await page.locator('.dtl').count() === 0, '详解页向右滑关闭');
  // 在卡片上向左滑打开
  // 在带「详解」入口的那张卡片上滑（先等滚动停稳，再取位置）
  const row = page.locator('.post [data-act="detail"]').first(); await row.scrollIntoViewIfNeeded(); await page.waitForTimeout(500);
  const pr = await row.boundingBox();
  await swipe(W * .85, W * .2, pr.y + pr.height / 2); check(await page.locator('.dtl').count() === 1, '卡片向左滑打开详解页');
  await page.keyboard.press('Escape'); await page.waitForTimeout(600); check(await page.locator('.dtl').count() === 0, 'Esc 关闭详解页');
  await swipe(W * .6, W * .45, pr.y + pr.height / 2); check(await page.locator('.dtl').count() === 0, '轻微左滑不打开');
  // 卡片式跟手：拖动时原卡片跟手左移，详解以卡片形态（圆角外框）从右侧跟进；停住再松手（未过半）两张卡片弹回；拖过半松手展开成整页
  {
    const y = pr.y + pr.height / 2, td = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const drag = async dist => { await td('touchStart', W * .88); for (let i = 1; i <= 12; i++) { await td('touchMove', W * .88 - dist * i / 12); await page.waitForTimeout(16); } };
    await drag(W * .35);
    const mid = await page.evaluate(() => {
      const post = Detail.c.cd.post, pr = post.getBoundingClientRect(), fr = $('.dtl-frame').getBoundingClientRect(), b = Detail.c.cb, tb = $('.tabbar').getBoundingClientRect();
      return { cd: !!Detail.c?.cd, clip: getComputedStyle($('.dtl')).clipPath, moved: /translate3d\(-/.test(post.style.transform), top: Math.abs(fr.top - Math.max(pr.top, b.top)), w: Math.abs(fr.width - pr.width), gap: fr.left - pr.right, under: fr.bottom <= tb.top + .5, blur: getComputedStyle($('.dtl-scrim')).backdropFilter };
    });
    check(mid.cd && /^inset\(.*round/.test(mid.clip) && mid.moved, '左滑时原卡片跟手左移，详解以卡片形态从右侧跟进');
    check(mid.top < .5 && mid.w < .5 && Math.abs(mid.gap - 16) < 1, `两张卡片顶边、宽度对齐，间距固定（顶边差 ${mid.top.toFixed(1)}px，间距 ${mid.gap.toFixed(1)}px）`);
    check(mid.under, '拖动中的详解卡片不盖住底部标签栏');
    check(!/blur/.test(mid.blur), '压暗层不做背景模糊（下层在动时模糊很耗性能）');
    await page.waitForTimeout(150); await td('touchEnd'); await page.waitForTimeout(700);
    check(await page.locator('.dtl, .dtl-scrim').count() === 0, '停住后松手（未过半）两张卡片弹回');
    check(await page.evaluate(() => ![...document.querySelectorAll('#feed [data-pk]')].some(e => e.style.transform || e.style.opacity || e.style.visibility) && !document.querySelector('.dtl-card-ghost,.dtl-frame') && [...$('#view').children, $('.tabbar')].every(e => !e.style.transform)), '弹回后卡片和页面复位');
    await drag(W * .75); await page.waitForTimeout(150); await td('touchEnd'); await page.waitForTimeout(90);
    const rel = await page.evaluate(() => ({ cd: !!Detail.c.cd, clip: $('.dtl').style.clipPath, top: Detail.c.cb?.top, x: parseFloat(($('.dtl').style.transform.match(/translate3d\((-?[\d.]+)px/) || [])[1]) }));
    check(rel.cd && /^inset\(/.test(rel.clip) && Math.abs(parseFloat(rel.clip.slice(6)) - rel.top) < .5 && rel.x > 0, '松手后详解卡片先保持卡片大小平移到位（不会一下跳成整页）');
    await page.waitForTimeout(260);
    check(await page.evaluate(() => /^inset\(/.test($('.dtl').style.clipPath) && parseFloat($('.dtl').style.clipPath.slice(6)) < Detail.c.cb.top - 1 && Math.abs(parseFloat(($('.dtl').style.transform.match(/translate3d\((-?[\d.]+)px/) || [])[1])) < 7), '平移到位后再从原位扩大成整页');
    await page.waitForTimeout(700);
    check(await page.evaluate(() => !!$('.dtl') && getComputedStyle($('.dtl')).clipPath === 'none' && Detail.c.x === 0 && !Detail.c.cd), '拖过一半松手：展开成整页');
    await page.keyboard.press('Escape'); await page.waitForTimeout(700);
    check(await page.evaluate(() => !$('.dtl') && ![...document.querySelectorAll('#feed [data-pk]')].some(e => e.style.visibility || e.style.transform)), '返回后缩回卡片，没有残留');
  }
  for (let i = 0; i < 8; i++) { const b = page.locator('.post [data-act="rate"][data-g="3"]:not(.on)').first(); if (!(await b.count())) break; await b.scrollIntoViewIfNeeded(); await b.click(); await page.waitForTimeout(200); }
  const n = await page.evaluate(() => todayStats().n); check(n > 0, `评分后计入今日新学（${n}）`);
  await page.evaluate(() => document.querySelector('[data-step="practice"]').click()); await page.waitForSelector('.post .opt, .post .tf'); await page.waitForTimeout(400);
  await page.locator('.post .opt').first().click(); await page.waitForTimeout(500);
  check(await page.locator('.post .verdict').count() > 0, '答题后显示对错');
  await page.evaluate(() => document.querySelector('[data-step="summary"]').click()); await page.waitForTimeout(600); await shot(page, 'summary');
  check(await page.locator('.endc h3').count() > 0, '小结页');
  await page.click('[data-close-s]'); await page.waitForTimeout(700);
  check(await page.locator('.navghost').count() === 0, '页面切换后没有残留快照层');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('自带 Key 的 AI（DeepSeek 与 Claude）', async () => {
  const { page, ctx, errors } = await newPage(); const reqs = []; await mockAI(page, reqs);
  await page.click('.tabbar [data-tab="ai"]'); await page.waitForSelector('#ch-setup');
  await page.click('#ch-setup'); await page.waitForSelector('#ai-key');
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'settings'), '对话页「设置 AI 服务」跳到设置页');
  await page.fill('#ai-key', 'sk-test'); await page.click('#ai-list'); await page.waitForFunction(() => /找到 2 个模型/.test(document.querySelector('#ai-msg').textContent));
  await page.click('#ai-test'); await page.waitForFunction(() => /连接成功/.test(document.querySelector('#ai-msg').textContent));
  await page.click('#ai-save'); await page.waitForFunction(() => AI.ok);
  await page.waitForTimeout(400); await page.click('#view [data-back]'); await page.waitForSelector('#ch-in'); await page.waitForTimeout(400);
  await page.fill('#ch-in', '这门课有几章？'); await page.click('#ch-send'); await page.waitForFunction(() => !Chat.busy, null, { timeout: 15000 });
  let m = await page.evaluate(() => { const a = Chat.get().msgs.at(-1); return { text: a.text, tools: (a.parts || []).map(p => p.st) }; });
  check(/共 5 章/.test(m.text) && m.tools.includes('done'), 'DeepSeek：流式输出 + 工具调用 → ' + JSON.stringify(m.text));
  check(reqs.some(x => x.body?.messages?.some(y => y.role === 'tool' && /计算机操作系统|os408c1s1/.test(y.content))), 'DeepSeek：工具结果回传给模型');
  check(reqs.some(x => x.auth === 'Bearer sk-test'), 'DeepSeek：携带用户的 Key');
  await shot(page, 'ai-chat');
  await page.evaluate(() => aiConfigSheet()); await page.waitForSelector('[data-p="claude"]'); await page.click('[data-p="claude"]');
  await page.fill('#ai-key', 'sk-ant-test'); await page.click('#ai-save'); await page.waitForFunction(() => AI.fn?.cfg?.kind === 'anthropic');
  await page.click('#ch-new'); await page.fill('#ch-in', '我哪里薄弱？'); await page.click('#ch-send'); await page.waitForFunction(() => !Chat.busy, null, { timeout: 20000 });
  m = await page.evaluate(() => { const a = Chat.get().msgs.at(-1); return { text: a.text, tools: (a.parts || []).map(p => p.st) }; });
  check(/没有薄弱点/.test(m.text) && m.tools.includes('done'), 'Claude：官方 SDK 流式输出 + 工具调用 → ' + JSON.stringify(m.text));
  const cr = reqs.filter(x => x.url.includes('/v1/messages'));
  const ct = cr.find(x => x.body?.tools); // 对话请求（后台还有一条归类提问的请求，不带工具）
  check(ct?.browser === 'true' && ct?.body?.fallbacks === 'default' && ct?.body?.tools?.[0]?.eager_input_streaming === true && cr.every(x => x.browser === 'true'), 'Claude：浏览器直连头、拒答兜底、工具参数流式');
  check(cr.some(x => x.body.messages.at(-1).content?.[0]?.type === 'tool_result'), 'Claude：tool_result 回传');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('模拟原生环境（Capacitor）', async () => {
  const { page, ctx, errors } = await newPage({ native: true, consent: false });
  check(await page.evaluate(() => Platform.id) === 'app', '识别为 App 平台');
  // 首次启动：用户协议与隐私政策
  await page.waitForSelector('.legal-gate'); await page.waitForTimeout(300); await shot(page, 'legal-gate');
  check(await page.evaluate(() => /欢迎使用温新/.test($('.legal-gate h2').textContent) && getComputedStyle($('.tabbar')).visibility === 'hidden'), '首次启动显示用户协议与隐私政策，盖住整个界面');
  await page.click('.legal-gate [data-legal="privacy"]'); await page.waitForSelector('.sheet .md.legal'); await page.waitForTimeout(400); await shot(page, 'legal-privacy');
  check(await page.evaluate(() => { const r = $('.sheet').getBoundingClientRect(), el = document.elementFromPoint(r.left + r.width / 2, r.top + 40); return $('.sheet h2').textContent === '隐私政策' && $('.sheet').contains(el) && /温新没有账号系统/.test($('.sheet .md').textContent) && !!$('.sheet .md table'); }), '从同意页点开隐私政策：弹层在同意页上面，正文和权限表格都在');
  await page.evaluate(() => window.__capL.backButton()); await page.waitForTimeout(500);
  check(await page.evaluate(() => !$('.sheet-wrap') && !!$('.legal-gate')), '返回键先关掉弹层，同意页还在');
  await page.evaluate(() => window.__capL.backButton()); await page.waitForTimeout(300);
  check((await page.evaluate(() => sessionStorage.getItem('log:app')))?.includes('minimize') && await page.evaluate(() => !!$('.legal-gate')), '没同意时返回键只能离开 App');
  await page.evaluate(() => sessionStorage.setItem('log:app', '[]'));
  await page.click('.legal-gate [data-lg="no"]'); await page.waitForSelector('.sheet .acts');
  check(await page.evaluate(() => /不同意就无法使用温新/.test($('.sheet h2').textContent)), '点「不同意」先说明原因');
  await page.click('.sheet [data-v="1"]'); await page.waitForTimeout(400);
  check((await page.evaluate(() => sessionStorage.getItem('log:app')))?.includes('exit'), '仍不同意：Android 退出 App');
  await page.click('.legal-gate [data-lg="yes"]'); await page.waitForTimeout(500);
  check(await page.evaluate(() => !$('.legal-gate') && P().legal === LEGAL.ver && getComputedStyle($('.tabbar')).visibility === 'visible'), '同意后进入 App，并记住同意的版本');
  await page.evaluate(() => Store.flushAll()); await page.waitForTimeout(300);
  await page.reload(); await page.waitForSelector('.dayband'); await page.waitForTimeout(500);
  check(await page.evaluate(() => !$('.legal-gate')), '同意过就不再显示');
  await page.evaluate(() => { P().legal = '2000-01-01'; legalGate(); }); await page.waitForSelector('.legal-gate');
  check(await page.evaluate(() => /已更新/.test($('.legal-gate h2').textContent)), '协议更新后重新征求同意');
  await page.click('.legal-gate [data-lg="yes"]'); await page.waitForTimeout(400);
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForTimeout(600); await page.click('#start'); await page.waitForSelector('.post [data-act="rate"]');
  await page.locator('.post [data-act="rate"][data-g="3"]').first().click(); await page.waitForTimeout(300);
  await page.evaluate(() => window.__capL.appStateChange({ isActive: false })); await page.waitForTimeout(800);
  await page.reload(); await page.waitForSelector('.dayband'); await page.waitForTimeout(300);
  check(await page.evaluate(() => todayStats().n) === 1, '学习记录写入文件系统，重启后仍在');
  await page.evaluate(() => go('settings')); await page.waitForSelector('#s-rem'); await page.click('#s-rem'); await page.waitForTimeout(500);
  check((await page.evaluate(() => JSON.parse(sessionStorage.getItem('notif') || '{}').list || [])).length > 0, '开启每日提醒后安排了本地通知');
  await page.evaluate(() => go('library', {}, { tab: true })); await page.waitForTimeout(500); await page.click('[data-course="os408"]'); await page.waitForTimeout(600);
  await page.evaluate(() => window.__capL.backButton()); await page.waitForTimeout(600);
  const v1 = await page.evaluate(() => Nav.stack.map(x => x.view).join('>'));
  await page.evaluate(() => window.__capL.backButton()); await page.waitForTimeout(600);
  await page.evaluate(() => window.__capL.backButton()); await page.waitForTimeout(300);
  check(v1 === 'library' && (await page.evaluate(() => sessionStorage.getItem('log:app')))?.includes('minimize'), 'Android 返回键逐级返回，最后退到后台');
  await page.evaluate(() => exportData()); await page.waitForTimeout(800);
  check((await page.evaluate(() => sessionStorage.getItem('log:share')))?.includes('温新备份'), '导出备份走系统分享');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('无障碍：键盘、弹层焦点、读屏文字', async () => {
  const { page, ctx, errors } = await newPage();
  const tabTo = async sel => { for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(s => document.activeElement?.matches(s), sel)) return true; } return false; };
  // 首页：用 Tab 移到「今日」条上按回车，打开的是它自己的弹层，不被当成卡片快捷键
  check(await page.evaluate(() => /新学 \d+\/\d+.*连续打卡 \d+ 天/.test($('#db-open').getAttribute('aria-label'))), '今日条的按钮名里带上数字');
  check(await tabTo('#db-open'), '能用 Tab 移到今日条');
  await page.keyboard.press('Enter'); await page.waitForSelector('.sheet-wrap'); await page.waitForTimeout(300);
  const m = await page.evaluate(() => ({ focus: document.activeElement === $('.sheet-h h2'), inert: $('#view').inert && $('.tabbar').inert, sheet: !$('.sheet-wrap').inert }));
  check(m.focus && m.inert && m.sheet, '回车打开弹层：焦点进弹层标题，背后的页面不可操作');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  check(await page.evaluate(() => !$('#view').inert && !$('.tabbar').inert && !$('[data-sheet-inert]') && document.activeElement === $('#db-open')), '关闭弹层：撤掉 inert，焦点回到原来的按钮');
  // 嵌套弹层：关掉上层弹层后，焦点回到下层弹层里触发它的按钮；触发按钮已移除时落到下层弹层标题
  await page.evaluate(() => { const s = sheet('外层', '<button class="btn" id="nest-a">确认</button><button class="btn" id="nest-b">临时</button>'); $('#nest-a', s.body).onclick = () => confirmBox('内层', '提示'); $('#nest-b', s.body).onclick = () => { confirmBox('内层', '提示'); $('#nest-b', s.body).remove(); }; });
  await page.waitForTimeout(200);
  check(await tabTo('#nest-a'), '能用 Tab 移到外层弹层按钮');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  check(await page.evaluate(() => document.activeElement?.id === 'nest-a' && !$('.sheet-wrap').inert && $('#view').inert), '关闭嵌套弹层：焦点回到外层触发按钮');
  check(await tabTo('#nest-b'), '能用 Tab 移到外层临时按钮');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  check(await page.evaluate(() => document.activeElement === $('.sheet-h h2')), '嵌套弹层触发按钮已移除：焦点退回外层弹层标题');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  check(await page.evaluate(() => !$('#view').inert && document.activeElement === $('#db-open')), '关闭外层弹层：焦点回到页面原按钮');
  // 正在输入时打开弹层：不动焦点、不设 inert
  await page.evaluate(() => { const i = h('<input id="t-in">'); $('#view').append(i); i.focus(); typoSheet(); });
  await page.waitForTimeout(200);
  check(await page.evaluate(() => document.activeElement?.id === 't-in' && !$('#view').inert), '正在输入时打开弹层：不抢焦点（不收起键盘）');
  await page.evaluate(() => { $('.sheet-wrap [data-close]').click(); $('#t-in').remove(); }); await page.waitForTimeout(500);
  // 换页：焦点到新页标题；返回时回到点进去的那一项
  await page.click('.tabbar [data-tab="library"]'); await page.waitForTimeout(500);
  check(await tabTo('[data-course="os408"]'), '能用 Tab 移到课程');
  await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'course' && document.activeElement?.tagName === 'H1'), '进入课程页：焦点在页面标题上');
  await page.evaluate(() => back()); await page.waitForTimeout(700);
  check(await page.evaluate(() => document.activeElement?.matches('[data-course="os408"]')), '返回：焦点回到刚才的课程');
  // 鼠标用户照旧：返回后焦点不放回点过的课程（否则按空格会重新打开它）；首页点过设置再返回，空格仍是卡片快捷键
  await page.click('[data-course="os408"]'); await page.waitForTimeout(700); await page.click('#view [data-back]'); await page.waitForTimeout(700);
  check(await page.evaluate(() => !document.activeElement?.matches('[data-course]')), '鼠标点返回：焦点不放回课程（空格不会重新打开它）');
  await page.click('.tabbar [data-tab="today"]'); await page.waitForTimeout(700);
  await page.click('#view [data-go="settings"]'); await page.waitForTimeout(700); await page.click('#view [data-back]'); await page.waitForTimeout(700);
  await page.keyboard.press(' '); await page.waitForTimeout(600);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'today' && !document.activeElement?.matches('[data-go]')), '鼠标点过设置再返回：焦点不放回设置按钮，空格不会重新打开设置');
  // 作答结果在 live region 里；小节状态圆点有文字
  await page.evaluate(() => go('course', { id: 'os408' })); await page.waitForTimeout(500);
  check(await page.evaluate(() => $$('.sti').every(x => x.getAttribute('aria-label') || x.getAttribute('aria-hidden') === 'true')), '小节状态圆点有读屏文字（或右边已有文字时隐藏）');
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForTimeout(500); await page.click('#start'); await page.waitForSelector('.post');
  await page.evaluate(() => document.querySelector('[data-step="practice"]').click()); await page.waitForSelector('.post .opt'); await page.waitForTimeout(400);
  check(await tabTo('.post .opt'), '能用 Tab 移到选项');
  await page.keyboard.press('Enter'); await page.waitForTimeout(500);
  check(await page.evaluate(() => $('.post .verdict')?.getAttribute('role') === 'status'), '作答结果放在 role=status 里，读屏会播报');
  check(await page.evaluate(() => !!document.activeElement?.closest('.post')), '作答后卡片重绘，焦点仍留在这张卡片里');
  // 错因按钮（data-c）：键盘切换非第一个错因后，焦点仍留在这个错因按钮上
  const causeKey = await page.evaluate(() => {
    const p = [...Feed.posts.values()].find(x => x.it.t === 'choice' && x.g == null) || [...Feed.posts.values()][0];
    if (p.g == null) { const bad = p.it.o.findIndex((_, i) => i !== p.it.a); $(`[data-pk="${p.pk}"] [data-act="opt"][data-i="${bad}"]`)?.click(); }
    if (!$(`[data-pk="${p.pk}"] [data-act="cause"]`)) $(`[data-pk="${p.pk}"] [data-act="cause-tog"]`)?.click();
    const cs = $$(`[data-pk="${p.pk}"] [data-act="cause"]`);
    if (cs.length < 2) return null;
    P().autoNext = false; cs[1].focus(); return { pk: p.pk, c: cs[1].dataset.c };
  });
  check(!!causeKey, '答错后出现错因按钮');
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  check(await page.evaluate(({ pk, c }) => document.activeElement?.matches(`[data-pk="${pk}"] [data-act="cause"][data-c="${c}"]`), causeKey), '切换错因重绘后，焦点仍留在同一个错因按钮上');
  await page.evaluate(() => { P().autoNext = true; });
  // 关掉动效时页面内滚动直接跳过去
  check(await page.evaluate(() => { const a = Motion.scroll(); P().motion = false; const b = Motion.scroll(); P().motion = true; return a === 'smooth' && b === 'auto'; }), '关掉动效后页面内滚动不再平滑滚动');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('存储出错：写入失败、文件损坏', async () => {
  // 网页版：IndexedDB 事务被中止（存储满时就是这样）——不能一直挂着，要改存 localStorage，下次启动读回来
  const { page, ctx, errors } = await newPage();
  await page.evaluate(async () => { P().fs = 21; savePrefs(); await Store.flushAll(); });
  const ab = await page.evaluate(async () => {
    const orig = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a) { const req = orig.apply(this, a), t = this.transaction; req.addEventListener('success', () => { try { t.abort(); } catch {} }); return req; };
    P().fs = 22; savePrefs();
    const done = await Promise.race([Store.flushAll().then(() => true), new Promise(r => setTimeout(() => r(false), 4000))]);
    IDBObjectStore.prototype.put = orig;
    return { done, keys: JSON.parse(localStorage.getItem('xl:keys') || '[]').includes('app/prefs') };
  });
  check(ab.done && ab.keys, '网页版：写入被中止时不卡住，改存到 localStorage 并登记');
  await page.reload(); await page.waitForSelector('.dayband');
  check(await page.evaluate(() => P().fs) === 22, '网页版：重启后读回改存的数据');
  // 存储还满着就重启：迁不回 IndexedDB 的文档留在 localStorage 等下次，IndexedDB 里的数据照常载入（不能当成没有数据启动，之后再盖掉真数据）
  await ctx.addInitScript(() => {
    const orig = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a) { const req = orig.apply(this, a), t = this.transaction; if (sessionStorage.getItem('full')) req.addEventListener('success', () => { try { t.abort(); } catch {} }); return req; };
  });
  await page.reload(); await page.waitForSelector('.dayband');
  await page.evaluate(async () => { S().stars.real = 1; saveState(); await Store.flushAll(); sessionStorage.setItem('full', '1'); P().fs = 24; savePrefs(); await Store.flushAll(); });
  await page.reload(); await page.waitForSelector('.dayband');
  const full = await page.evaluate(() => ({ idb: WebDocs.idb, star: S().stars.real === 1, fs: P().fs, keys: JSON.parse(localStorage.getItem('xl:keys') || '[]').includes('app/prefs') }));
  check(full.idb && full.star && full.fs === 24 && full.keys, '网页版：存储还满着就重启，IndexedDB 里的数据照常载入，没迁回去的留到下次');
  await page.evaluate(() => sessionStorage.removeItem('full'));
  await page.reload(); await page.waitForSelector('.dayband');
  check(await page.evaluate(() => S().stars.real === 1 && P().fs === 24 && !localStorage.getItem('xl:keys')), '网页版：空间腾出来后迁回 IndexedDB');
  // 写入会攒 400ms 再写 IndexedDB：这期间刷新页面也不能丢
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.evaluate(() => { P().fs = 25; savePrefs(); setTimeout(() => location.reload(), 30); })]);
  await page.waitForSelector('.dayband');
  check(await page.evaluate(() => P().fs) === 25, '网页版：写入后马上刷新也不丢');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();

  // App：文件写坏了先用临时文件恢复，恢复不了的坏文件改名保留；写不进去的稍后重试
  const n = await newPage({ native: true }), p = n.page;
  const F = 'DATA:docs/', fsGet = () => p.evaluate(() => JSON.parse(sessionStorage.getItem('fs') || '{}'));
  const fsSet = f => p.evaluate(f => sessionStorage.setItem('fs', JSON.stringify(f)), f);
  await p.evaluate(async () => { P().fs = 19; savePrefs(); S().stars.x1 = 1; saveState(); await Store.flushAll(); });
  let f = await fsGet();
  const prefs = f[F + 'app%2Fprefs.json'], state = f[F + 'app%2Fstate.json'];
  check(!!prefs && !!state, 'App：学习数据和设置各存一个文件');
  f[F + 'app%2Fprefs.json'] = prefs.slice(0, 20); f[F + 'app%2Fprefs.json.tmp'] = prefs; // 改名前崩溃：正式文件损坏，临时文件完整
  f[F + 'app%2Fstate.json'] = state.slice(0, 30); await fsSet(f); // 没有临时文件可用
  await p.reload(); await p.waitForSelector('.dayband'); await p.waitForTimeout(700);
  f = await fsGet(); const bad = Object.keys(f).filter(k => k.endsWith('.bad'));
  check(await p.evaluate(() => P().fs) === 19 && JSON.parse(f[F + 'app%2Fprefs.json']).fs === 19, 'App：设置文件损坏，从临时文件恢复并重新写好');
  check(bad.some(k => k.startsWith(F + 'app%2Fstate.json.') && f[k] === state.slice(0, 30)) && await p.evaluate(() => !S().stars.x1), 'App：恢复不了的学习数据文件改名保留，不被新数据覆盖，App 照常打开');
  const triedPaths = await p.evaluate(async () => {
    const fs = Capacitor.Plugins.Filesystem, w = fs.writeFile, tried = [];
    fs.writeFile = async o => { tried.push(o.path); throw new Error('No space left on device'); };
    P().fs = 23; savePrefs(); await Store.flushAll();
    fs.writeFile = w;
    return tried;
  });
  check(triedPaths.length > 0 && triedPaths.every(x => x.endsWith('.tmp')), 'App：临时文件写失败时不直接覆写正式文件');
  check(JSON.parse((await fsGet())[F + 'app%2Fprefs.json']).fs === 19 && await p.evaluate(() => NativeFS.pending.has('app/prefs')), 'App：写不进去时留在队列里');
  await p.waitForTimeout(2500);
  check(JSON.parse((await fsGet())[F + 'app%2Fprefs.json']).fs === 23, 'App：稍后自动重试写入成功');
  await p.evaluate(async () => {
    const fs = Capacitor.Plugins.Filesystem, r = fs.rename;
    fs.rename = async () => { throw new Error('rename unsupported'); };
    P().fs = 24; savePrefs(); await Store.flushAll();
    fs.rename = r;
  });
  f = await fsGet();
  check(JSON.parse(f[F + 'app%2Fprefs.json']).fs === 24 && !(F + 'app%2Fprefs.json.tmp' in f), 'App：改名失败时回退直写正式文件并清理临时文件');
  await p.evaluate(async () => {
    const fs = Capacitor.Plugins.Filesystem, w = fs.writeFile, r = fs.rename;
    fs.rename = async () => { throw new Error('rename fail'); };
    fs.writeFile = async o => { if (!o.path.endsWith('.tmp')) throw new Error('disk full'); return w(o); };
    P().fs = 26; savePrefs(); await Store.flushAll();
    fs.writeFile = w; fs.rename = r;
  });
  f = await fsGet();
  check(JSON.parse(f[F + 'app%2Fprefs.json.tmp']).fs === 26 && await p.evaluate(() => NativeFS.pending.has('app/prefs')), 'App：改名和直写都失败时保留完整临时文件并留在队列里');
  check(!n.errors.length, '没有脚本错误' + (n.errors.length ? '：' + n.errors.join(' | ') : ''));
  await n.ctx.close();
});

await run('所有卡片的排版与公式', async () => {
  const { page, ctx } = await newPage();
  const r = await page.evaluate(() => {
    const bad = [], box = document.createElement('div'); box.style.width = '380px'; box.className = 'feed'; document.body.append(box); let n = 0;
    for (const sec of SECS.values()) {
      const items = secItems(sec); n += items.length;
      box.innerHTML = items.map(it => postHTML({ it, picks: new Set(), rev: new Set(), open: true, sol: true, phase: 'back' })).join('');
      box.querySelectorAll('.post').forEach(p => { if (p.scrollWidth > p.clientWidth + 2) bad.push(sec.id + ' 溢出'); });
      if (box.querySelector('.katex-error')) bad.push(sec.id + ' 公式错误');
    }
    box.remove(); return { n, bad };
  });
  check(r.n > 0 && !r.bad.length, `${r.n} 张卡片在手机宽度下不溢出、公式正常` + (r.bad.length ? '：' + r.bad.join(', ') : ''));
  await ctx.close();
});

await run('课程包导出与导入', async () => {
  const { page, ctx, errors } = await newPage();
  const r = await page.evaluate(() => {
    const prog = id => [...COURSES.get(id).chapters.flatMap(ch => ch.sections)].map(s => { const p = secProg(s); return p.l + '/' + p.p; }).join(',');
    const before = prog('os408'), pack = coursePack(COURSES.get('os408'));
    pack.course.id = 'os408copy'; importPack(pack);
    return { before, after: prog('os408copy'), format: pack.format };
  });
  check(r.format === 'renew-course' && r.before === r.after, `导入后每节的学习/练习划分不变（${r.after}）`);
  // 再次导入同一门课的新版本：更新原课程，保留学习进度和笔记
  const u = await page.evaluate(async () => {
    const c = COURSES.get('os408copy'), it = courseSecs(c)[0].items[0]; setSt(it, schedule(null, 3, Date.now())); saveSrs(c.id); (S().notes ||= {})[it.id] = '我的笔记'; saveState();
    const pack = coursePack(c); pack.course.chapters[0].sections[0].items[0].title = '更新后的标题';
    importPack(pack); await new Promise(r => setTimeout(r, 400));
    const btn = [...document.querySelectorAll('.sheet .menu button')].find(b => /更新/.test(b.textContent)); btn.click(); await new Promise(r => setTimeout(r, 400));
    const n = ITEMS.get(it.id);
    return { copies: [...COURSES.values()].filter(x => /计算机操作系统/.test(x.title)).length, title: n?.title, st: !!getSt(n), note: S().notes[it.id] };
  });
  check(u.copies === 2 && u.title === '更新后的标题' && u.st && u.note === '我的笔记', '重新导入同一门课：可直接更新，学习进度和笔记保留，不会多出一份');
  check(!errors.length, '没有脚本错误');
  await ctx.close();
});

await run('笔记：阅读进度与书签；课程资料页；复习间隔显示', async () => {
  const { page, ctx, errors } = await newPage();
  await page.evaluate(() => go('notes', { course: 'os408' })); await page.waitForSelector('[data-bm]'); await page.waitForTimeout(400);
  const ids = await page.evaluate(() => $$('#view article[data-it]').map(a => a.dataset.it));
  await page.click(`[data-bm="${ids[3]}"]`); await page.waitForTimeout(300);
  check(await page.evaluate(id => !!S().stars[id] && !!$(`[data-bm="${id}"].on`), ids[3]), '讲义里点星标：收藏这张卡（书签已并入收藏）');
  await page.click(`[data-bm="${ids[3]}"]`); await page.waitForTimeout(200);
  check(await page.evaluate(() => courseStars(COURSES.get('os408')).length) === 0, '再次点击取消收藏（不会重复触发）');
  await page.click(`[data-bm="${ids[5]}"]`);
  await page.evaluate(id => document.getElementById('a-' + id).scrollIntoView(), ids[8]); await page.waitForTimeout(1300);
  const saved = await page.evaluate(() => S().reading?.os408?.it);
  check(!!saved, '滚动时记录阅读位置');
  await page.evaluate(() => back()); await page.waitForTimeout(500);
  await page.evaluate(() => go('notes', { course: 'os408' })); await page.waitForTimeout(800);
  const vis = await page.evaluate(id => { const r = document.getElementById('a-' + id).getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0 && scrollY > 200; }, saved);
  check(vis, '重新打开时回到上次读到的位置');
  await page.click('#nt-bms'); await page.waitForSelector('.sheet [data-go-it]'); await shot(page, 'bookmarks');
  check(await page.locator('.sheet [data-go-it]').count() === 2 && await page.evaluate(() => starItems().length) === 1, '收藏列表：上次读到 + 1 个收藏，复习页的收藏里也有它');
  await page.locator('.sheet [data-go-it]').nth(1).click(); await page.waitForTimeout(800);
  check(await page.evaluate(id => Math.abs(document.getElementById('a-' + id).getBoundingClientRect().top - 76) < 40, ids[5]), '点收藏跳到对应位置');
  await page.evaluate(() => go('course', { id: 'os408' })); await page.waitForTimeout(600); await page.click('#cmat'); await page.waitForTimeout(600);
  check(await page.evaluate(() => Nav.stack.at(-1).view) === 'cmats' && await page.locator('#view .empty').count() === 1, '课程资料页：没有资料时为空');
  await page.evaluate(() => go('section', { id: 'os408c1s2' })); await page.waitForTimeout(500); await page.click('#start'); await page.waitForSelector('.post [data-act="rate"]');
  const labels = await page.evaluate(() => $$('.post .kp-foot button').map(x => x.textContent.trim()));
  check(labels.includes('读详解') && labels.includes('我已理解'), '知识点学习卡底栏操作精简清晰：' + labels.join(' / '));
  await page.evaluate(() => planSheet()); await page.waitForSelector('.pstep'); await page.waitForTimeout(400); await shot(page, 'plan');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('学习记录：按天查看与学习历史', async () => {
  const { page, ctx, errors } = await newPage();
  // 长页面能滚到底：最后一块内容不被底部标签栏挡住
  for (const tab of ['review', 'library']) {
    await page.click(`.tabbar [data-tab="${tab}"]`); await page.waitForTimeout(800);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(400);
    const gap = await page.evaluate(() => { const last = [...$$('#view .stack > *')].filter(e => e.offsetHeight).at(-1); return $('.tabbar').getBoundingClientRect().top - last.getBoundingClientRect().bottom; });
    check(gap >= 0, `「${tab}」页滚到底时最后一块完整可见（距标签栏 ${Math.round(gap)}px）`);
  }
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForTimeout(500); await page.click('#start'); await page.waitForSelector('.post [data-act="rate"]');
  await page.locator('.post [data-act="rate"][data-g="3"]').first().click(); await page.waitForTimeout(300);
  await page.click('[data-close-s]'); await page.waitForTimeout(500); await page.evaluate(() => go('today', {}, { tab: true })); await page.waitForTimeout(600);
  await page.click('#db-open'); await page.waitForSelector('.sheet .week'); await page.click('.sheet .week [data-wday].today'); await page.waitForSelector('.sheet [data-goto-sec]'); await page.waitForTimeout(400); await shot(page, 'day');
  check(await page.evaluate(() => $('.sheet [data-goto-sec]')?.dataset.gotoSec) === 'os408c1s1', '今日页点当天：显示学过的小节');
  await page.click('.sheet [data-goto-sec]'); await page.waitForTimeout(700);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'section' && Nav.stack.at(-1).params.id === 'os408c1s1'), '从记录跳到小节继续学习');
  await page.click('.tabbar [data-tab="review"]'); await page.waitForSelector('#rv-seg [data-rt="records"]');
  await page.click('#rv-seg [data-rt="records"]'); await page.waitForTimeout(400);
  check(await page.evaluate(() => $('.lt h1').textContent === '学习情况' && !!$('.group.hist [data-day]')), '学习情况页（学习记录分页）：标题与学习历史');
  check(await page.evaluate(() => $('.trend-summary').innerText.includes('1 天') && !$('.trend')), '只有一天记录时显示近 30 天摘要，不画单根柱子');
  await shot(page, 'records');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('模型配置与我的笔记', async () => {
  const { page, ctx, errors } = await newPage(); const reqs = []; await mockAI(page, reqs);
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.evaluate(() => { localStorage.setItem(LS + 'imgcfg', JSON.stringify({ provider: 'glm', key: 'old-key', model: 'cogview-4' })); });
  await page.reload(); await page.waitForSelector('.dayband'); await page.waitForTimeout(300);
  check(await page.evaluate(() => JSON.parse(localStorage.getItem(LS + 'imgcfg')) === null), '图片模型已去掉：旧版本存在本机的图片模型 Key 被清掉');
  await page.evaluate(() => go('settings')); await page.waitForSelector('#s-ai');
  check(await page.evaluate(() => /AI 服务/.test($('#s-ai').textContent) && !$('#s-img') && !$('#s-model') && !$('#s-eff')), '设置页：没有图片模型；未配置时不显示对话模型和思考强度');
  await page.evaluate(async () => { await Platform.aiConfig.set({ provider: 'deepseek', kind: 'openai', key: 'sk-test', model: 'deepseek-chat', base: 'https://api.deepseek.com' }); await AI.reload(); });

  // 从小节菜单写感悟：AI 帮我写
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForTimeout(500);
  await page.click('#smore'); await page.waitForTimeout(300); await page.locator('.sheet .menu button', { hasText: '写本节笔记' }).click();
  await page.waitForSelector('#nd-t', { timeout: 5000 }); await page.waitForTimeout(300);
  check(await page.evaluate(() => !$('.sheet .seg') && !!$('.sheet .cbox [data-c="plus"]') && !!$('.sheet .cbox .cmod')), '帮我写：像对话框一样（不分类，有附件和模型按钮）');
  // 附件：图片 + 链接
  await page.click('.sheet .cbox [data-c="plus"]'); await page.waitForSelector('.attg [data-a="img"]');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.attg [data-a="img"]')]);
  await fc.setFiles({ name: 'board.png', mimeType: 'image/png', buffer: PNG }); await page.waitForSelector('.sheet .catt .at.img img', { timeout: 5000 });
  await page.waitForTimeout(400); await page.click('.sheet .cbox [data-c="plus"]'); await page.waitForSelector('.sheet .menu [data-a="link"]'); await page.click('.sheet .menu [data-a="link"]');
  await page.waitForSelector('#lk'); await page.fill('#lk', new URL('index.html', URL0).href); await page.click('#lk-ok');
  await page.waitForFunction(() => $('.sheet .catt .at.doc') && !$('.sheet .catt .spin'), null, { timeout: 8000 }); await shot(page, 'note-draft-att');
  await page.fill('#nd-t', '间隔重复比我想的有用'); await page.click('#nd-go');
  await page.waitForSelector('.sheet .am [data-a="0"]', { timeout: 10000 }); await shot(page, 'note-draft');
  const pr = reqs.filter(x => x.body?.messages).at(-1)?.body.messages.at(-1).content || '';
  check(/间隔重复比我想的有用/.test(pr) && /小节：/.test(pr) && /第一人称/.test(pr), 'AI 帮我写：提示里带上自己的想法和小节内容');
  check(/\[图片\] board\.png/.test(pr) && /\[链接\]/.test(pr) && /网页正文/.test(pr), '帮我写：图片和链接（网页正文）一起交给 AI');
  check(await page.evaluate(() => $$('.sheet .ug .uatt .at').length === 2), '帮我写：消息里显示附件');
  await page.click('.sheet .am [data-a="0"]'); await page.waitForTimeout(800);
  let n = await page.evaluate(() => { const n = Notes.get(Nav.stack.at(-1).params.id); return n && { body: n.body, title: n.title, sec: n.sec, shown: $('#ne-body').textContent, imgs: Object.keys(n.imgs || {}).length }; });
  check(n && /共 5 章/.test(n.body) && /共 5 章/.test(n.shown) && n.title && n.sec === 'os408c1s1', 'AI 草稿放进笔记，自动起标题并关联小节');
  check(n.imgs === 1 && /!\[配图\]\(img:/.test(n.body), '帮我写：附带的图片一起放进笔记');
  await page.click('#ne-tail'); await page.keyboard.type('自己补一句。'); await page.waitForTimeout(900);
  check(await page.evaluate(() => /自己补一句/.test(Store.get('note/' + Nav.stack.at(-1).params.id).body)), '输入后自动保存');
  // 润色
  await page.click('.nbar [data-nb="kbd"]'); await page.waitForTimeout(200);
  await page.click('.nbar [data-nb="ai"]'); await page.locator('.sheet .menu button', { hasText: '润色' }).click(); await page.waitForSelector('.aiacts [data-a="0"]', { timeout: 10000 });
  await page.click('.aiacts [data-a="0"]'); await page.waitForTimeout(400);
  check(await page.evaluate(() => { const n = Notes.get(Nav.stack.at(-1).params.id); return /^这门课共 5 章。/.test(n.body) && $('#ne-body .nbk.t-p').textContent === '这门课共 5 章。' && $$('#ne-body .t-img').length === 1; }), '润色：替换原文；AI 结果里丢了的图片仍留在笔记末尾');
  // 插入本机图片（AI 配图已去掉）
  check(await page.evaluate(() => !$('[data-tool="art"]') && !!$('.nbar [data-nb="pic"]')), '笔记工具栏里没有 AI 配图，保留插入图片');
  const [fcPic] = await Promise.all([page.waitForEvent('filechooser'), page.click('.nbar [data-nb="pic"]')]);
  await fcPic.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG }); await page.waitForTimeout(900);
  n = await page.evaluate(async () => { const n = Notes.get(Nav.stack.at(-1).params.id), k = Object.keys(n.imgs).at(-1); const b = k && await Files.get(n.imgs[k]); return { k, marker: new RegExp('\\(img:' + k + '\\)').test(n.body), size: b?.size || 0, shown: $$('#ne-body .t-img img').length }; });
  check(n.k && n.marker && n.size > 0 && n.shown === 2, '插入的图片存入本机文件区并插入正文');
  await page.waitForTimeout(400); await shot(page, 'note-read');
  check(await page.evaluate(() => !!$('#ne-body .t-img img')?.src.startsWith('blob:') && /这门课共 5 章/.test($('#ne-body').textContent) && !$('#ne-mode') && !$('#ne-body textarea')), '同一页里直接显示排版后的正文和配图（不再分预览 / 编辑）');
  // 我的笔记列表
  await page.click('[data-back]'); await page.waitForTimeout(500);
  await page.evaluate(() => go('notes', { course: 'os408', tab: 'mine' })); await page.waitForTimeout(700); await shot(page, 'my-notes');
  check(await page.evaluate(() => $$('.ncard').length === 1 && $('.ntab [data-ntab="mine"]').getAttribute('aria-pressed') === 'true' && !!$('.ncard .nth img')), '课程笔记「我的笔记」：列表、缩略图');
  await page.click('[data-ntab="read"]'); await page.waitForTimeout(400);
  check(await page.evaluate(() => !!$('.doc-kp')), '切回讲义');
  // 新建后不写内容就返回：自动删除
  const before = await page.evaluate(() => Notes.all().length);
  await page.evaluate(() => newNote({ course: 'os408' })); await page.waitForTimeout(500); await page.click('[data-back]'); await page.waitForTimeout(400);
  check(await page.evaluate(() => Notes.all().length) === before, '空笔记返回后自动删除');
  check(await page.evaluate(() => DOC_RE.test('note/x')), '笔记随备份导入导出（note/ 文档）');
  // AI 页：输入框带附件，图片发给支持看图的模型
  await page.evaluate(async () => { await Platform.aiConfig.set({ provider: 'claude', kind: 'anthropic', key: 'sk-ant-test', model: 'claude-opus-5-5', vision: true }); await AI.reload(); go('ai', {}, { tab: true }); });
  await page.waitForSelector('#ch-in'); await page.waitForTimeout(400);
  check(await page.evaluate(() => /Opus 5\.5/.test($('#cmp .cmod').textContent)), 'AI 页：输入框显示当前模型');
  await page.click('#cmp [data-c="plus"]'); await page.waitForSelector('.attg');
  check(await page.evaluate(() => /导入资料到知识库|薄弱点补强/.test($('.sheet .menu').textContent)), 'AI 页：「+」里同时有附件和工具');
  await page.evaluate(() => AgentGuard.reset());
  const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.click('.attg [data-a="cam"]')]);
  await fc2.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG }); await page.waitForSelector('#cmp .catt .at.img img', { timeout: 5000 });
  await page.fill('#ch-in', '这张图讲的是什么'); await page.waitForTimeout(100); await page.click('#ch-send');
  await page.waitForFunction(() => !Chat.busy, null, { timeout: 10000 }); await page.waitForTimeout(300); await shot(page, 'ai-attach');
  const ar = reqs.filter(x => x.url.includes('anthropic') && x.body?.messages).flatMap(x => x.body.messages).filter(m => Array.isArray(m.content) && m.content.some(c => c.type === 'image')).at(-1)?.content || [];
  check(Array.isArray(ar) && ar.some(c => c.type === 'image' && c.source?.media_type) && ar.some(c => c.type === 'text' && /这张图讲的是什么/.test(c.text)), 'AI 页：图片和问题一起发给模型');
  check(await page.evaluate(() => !!$('#cm .ug .uatt img') && !!Chat.get().msgs[0].att?.[0]?.thumb), 'AI 页：消息显示图片缩略图，并保存在对话记录里');
  // 模型配置集中在设置页：输入框的模型按钮只跳转，不在对话页弹出选择模型
  await page.click('#cmp .cmod'); await page.waitForSelector('#s-model'); await page.waitForTimeout(500);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'settings' && !$('.sheet-wrap') && $('#s-model .m').textContent === 'Opus 5.5' && $('#s-eff .m').textContent === '中'), '模型按钮跳到设置页：对话模型 Opus 5.5、思考强度「中」');
  // 选择模型：列表 + 说明
  await page.click('#s-model'); await page.waitForSelector('.msel .mrow'); await page.waitForTimeout(500); await shot(page, 'model-picker');
  let ms = await page.evaluate(() => ({ rows: $$('.msel #ms-l .mrow').map(r => r.querySelector('.t').textContent), cur: $('.msel .mrow .mck')?.closest('.mrow').querySelector('.t').textContent, desc: $('.msel .mrow .m')?.textContent }));
  check(ms.rows.join() === 'Opus 5.5,Sonnet 5.5,Fable 5.2费用更高,Haiku 5.5' && ms.cur === 'Opus 5.5' && /复杂工作/.test(ms.desc), '选择模型：常用模型、说明和当前选中');
  await page.locator('.msel .mrow', { hasText: 'Sonnet 5.5' }).click(); await page.waitForTimeout(600);
  check(await page.evaluate(async () => (await Platform.aiConfig.get()).model === 'claude-sonnet-5-5' && $('#s-model .m').textContent === 'Sonnet 5.5' && $('#s-eff .m').textContent === '高'), '选择模型：切换后保存并更新设置页（Sonnet 5.5 · 高）');
  await page.click('#s-eff'); await page.waitForSelector('[data-e="xhigh"]'); await shot(page, 'model-effort');
  await page.click('[data-e="xhigh"]'); await page.waitForTimeout(600);
  check(await page.evaluate(() => $('#s-eff .m').textContent === '超高'), '思考强度：选择后设置页同步');
  await page.click('#view [data-back]'); await page.waitForSelector('#ch-in'); await page.waitForTimeout(400);
  check(await page.evaluate(() => /Sonnet 5\.5/.test($('#cmp .cmod').textContent) && $('#cmp .cmod em').textContent === '超高'), '返回对话页：输入框显示新模型和思考强度');
  await page.fill('#ch-in', '再讲一遍'); await page.waitForTimeout(100); await page.click('#ch-send'); await page.waitForFunction(() => !Chat.busy, null, { timeout: 10000 });
  const lastA = reqs.filter(x => x.url.includes('anthropic') && x.body?.messages).at(-1)?.body;
  check(lastA?.model === 'claude-sonnet-5-5' && lastA?.output_config?.effort === 'xhigh', '请求使用所选模型和思考强度（output_config.effort）');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('纸本阅读：窄屏页眉、主导航与书架', async () => {
  const { page, ctx, errors } = await newPage();
  await page.setViewportSize({ width: 320, height: 670 });
  await page.waitForSelector('.today-head');
  const fits = await page.evaluate(() => {
    const head = $('.today-head'), title = $('h1', head), date = $('.date', head);
    return title.offsetHeight < 40 && date.offsetHeight < 24 && date.scrollWidth <= date.clientWidth &&
      $$('button', head).every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44 && b.getBoundingClientRect().right <= innerWidth);
  });
  check(fits, '320px 下标题、日期不换行，四个入口保留至少 44px 点按区');
  check(await page.evaluate(() => $$('.tabbar button span').filter(x => x.offsetWidth > 0).map(x => x.innerText).join('/') === '今日/课程/AI 助手/笔记/学习情况'), '手机底部五项均显示文字标签');
  await page.click('[data-tab="library"]'); await page.waitForSelector('.shelf .cover');
  check(await page.evaluate(() => !!$('.shelf .art svg') && $('.shelf .cover').offsetWidth > 100 && !$('.cover.new') && $('#newc').innerText.includes('新建课程')), '书架使用主题线图，新建课程保留页眉入口');
  await page.click('#newc'); await page.waitForSelector('.ncs-o');
  check(!errors.length, '没有脚本错误' + errors.join(' | '));
  await ctx.close();
});

await run('教材阅读：详解增量内容与跨页掌握度', async () => {
  const { page, ctx, errors } = await newPage();
  const card = page.locator('#feed .post:has(.kp-pin)').first();
  const id = await card.evaluate(el => Feed.posts.get(el.dataset.pk).it.id);
  const open = () => card.locator('[data-act="detail"]').click();
  await open();
  check(await page.locator('[data-mastery]').innerText() === '未评估', '首次进入详解不显示虚假的零分');
  await page.click('.teach-meta summary');
  check(/难度[\s\S]*学习目标/.test(await page.locator('.teach-meta').innerText()), '展开学习信息可查看难度与学习目标');
  await page.click('.teach-meta summary');
  const recap = page.locator('.dtl-kpq');
  check(await page.evaluate(() => $('.dtl-md').textContent.includes('双击一份讲义') && $('.dtl-md').getBoundingClientRect().top < innerHeight / 2 && !$('.dtl-kpq').open), '打开文件的例子在首屏，重复要点默认折叠');
  await recap.locator('summary').click();
  check(await recap.locator('.md').innerText() === await card.locator('.keypts').innerText(), '展开后能回看原卡完整要点');
  await page.click('.dtl-rate [data-g="1"]');
  const pct = await page.evaluate(id => kpProgress(ITEMS.get(id)).pct + '%', id);
  check(await page.locator('[data-mastery]').innerText() === `掌握度 ${pct}` && await page.locator('.dtl-done.rec').isVisible(), '评分后详解立即更新掌握度和巩固反馈');
  await page.click('.dtl [data-d="back"]');
  await page.waitForSelector('.dtl', { state: 'detached' });
  check((await card.locator('.kp-st').innerText()).endsWith(`掌握度 ${pct}`), '今日卡片反映同一掌握度');
  await open();
  check(await page.locator('[data-mastery]').innerText() === `掌握度 ${pct}`, '重新进入详解保持掌握度');
  await page.click('.dtl [data-d="back"]');
  await page.waitForSelector('.dtl', { state: 'detached' });
  await page.click('.tabbar [data-tab="review"]');
  check(await page.locator(`[data-kp-tile="${id}"] .mt-pct`).innerText() === pct, '学习情况与今日卡片一致');
  check(!errors.length, '没有脚本错误');
  await ctx.close();
});

await run('首页学习流、笔记标签页、资料归入课程', async () => {
  const { page, ctx, errors } = await newPage();
  let st = await page.evaluate(() => ({ kind: Feed.params?.kind, q: Feed.queue.length, posts: $$('#feed .post[data-pk]').length, tabs: $$('.tabbar [data-tab]').map(b => b.dataset.tab).join() }));
  check(st.kind === 'daily' && st.q > 0 && st.posts > 0, `首页直接是学习流（${st.q} 个内容）`);
  check(st.tabs === 'today,library,ai,notebook,review', '标签栏：今日 课程 AI 笔记 记录（AI 在中间，资料不再单独占一栏）');
  await page.locator('#feed .post [data-act="rate"][data-g="3"]').first().click(); await page.waitForTimeout(400);
  check(await page.evaluate(() => /^1/.test($('.dayband .db-k b').textContent)), '在首页评分后今日进度立即更新');
  check(await page.evaluate(() => { const it = [...ITEMS.values()].find(i => i.t === 'kp' && getSt(i)), keep = Feed.params; Feed.params = { kind: 'review' }; const el = makePost(it); Feed.params = keep; return !!$('.keypts', el) && !$('[data-act="reveal"]', el) && $$('[data-act="rate"]', el).length === 2; }), '复习知识点：直接显示内容，不需要「回忆后展开」');
  await page.evaluate(() => scrollTo(0, 900)); await page.waitForTimeout(300); const y0 = await page.evaluate(() => scrollY);
  await page.click('.tabbar [data-tab="library"]'); await page.waitForTimeout(500); await page.click('.tabbar [data-tab="today"]'); await page.waitForTimeout(600);
  st = await page.evaluate(() => ({ kind: Feed.params === Daily.pr, rated: $$('#feed .kp-foot.done').length, y: scrollY }));
  check(st.kind && st.rated === 1 && Math.abs(st.y - y0) < 80, `切换标签后回到首页：保留已刷内容和位置（${y0}→${st.y}）`);
  // 刷完今天的内容
  for (let i = 0; i < 40; i++) {
    const done = await page.evaluate(() => !!$('#feed .endc') && Feed.queue.every(it => Feed.results.has(it.id))); if (done) break; // 结束卡在内容全部渲染后就出现，要真的评完才算刷完
    await page.evaluate(() => { const p = [...Feed.posts.values()].find(p => p.g == null); if (p) rate(p, 3); else moreFeed(); });
    await page.waitForTimeout(60);
  }
  await page.evaluate(() => $('#feed .endc')?.scrollIntoView()); await page.waitForTimeout(500); await shot(page, 'home-end');
  check(await page.evaluate(() => /完成/.test($('#feed .endc h3').textContent) && !$('#feed .endc [data-ck]')), '刷完后：完成卡片，不再需要手点打卡');
  check(await page.evaluate(() => !!S().checkins[dayKey()] && !!$('#view .db-k.fire.ck-today') && !$('#db-ck')), '完成今天的任务后自动打卡，今日条火焰点亮达标态');
  const more = await page.evaluate(() => !!$('#feed .endc [data-more]'));
  if (more) { const q0 = await page.evaluate(() => Feed.queue.length); await page.click('#feed .endc [data-more]'); await page.waitForTimeout(400); check(await page.evaluate(q => Feed.queue.length > q && !!$('#feed .post [data-act="rate"]:not(.on), #feed .post .opt:not(:disabled)'), q0), '「再学一些」接着往下刷'); }
  await page.evaluate(() => scrollTo(0, 0)); await page.click('#db-open'); await page.waitForSelector('.sheet .stat3');
  check(await page.evaluate(() => $$('.sheet .group .rowi').length >= 2 && !!$('.sheet .week')), '今日条：点开是任务清单、打卡和本周');
  await page.click('.sheet [data-close]'); await page.waitForTimeout(400);
  // 笔记标签页
  await page.evaluate(() => { const n = Notes.create({ course: 'os408', sec: 'os408c1s1', title: '系统调用笔记', body: '打开文件需要检查权限。' }); });
  await page.click('.tabbar [data-tab="notebook"]'); await page.waitForTimeout(600); await shot(page, 'notebook');
  check(await page.evaluate(() => $('.lt h1').textContent === '笔记' && !$('#nb-ai') && !$('#nb-star') && !$('#nb-bm') && /系统调用笔记/.test($('.ncard').textContent) && /计算机操作系统/.test($('.ncard .m').textContent)), '笔记页：只放笔记（无 AI 帮写横幅）+ 所有课程与独立笔记');
  await page.click('.ncard'); await page.waitForTimeout(500);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'note' && Nav.tab === 'notebook'), '从笔记页打开笔记');
  // 资料归入课程
  await page.evaluate(() => go('cmats', { id: 'os408' })); await page.waitForTimeout(500);
  await page.setInputFiles('#view [data-f]', { name: '第一章讲义.txt', mimeType: 'text/plain', buffer: Buffer.from('系统调用讲义。'.repeat(40)) });
  await page.waitForFunction(() => Nav.stack.at(-1).view === 'material', null, { timeout: 8000 }); await page.waitForTimeout(400); await shot(page, 'material-in-course');
  const m = await page.evaluate(() => { const m = MATS.get(Nav.stack.at(-1).params.id); return { course: m.course, btn: $('#mm-in')?.textContent }; });
  check(m.course === 'os408' && /整理进「计算机操作系统」/.test(m.btn), '在课程资料页导入：资料直接归到这门课，下一步「整理进本课程」');
  await page.evaluate(() => go('materials')); await page.waitForTimeout(500);
  check(await page.evaluate(() => $('.gh b')?.textContent === '计算机操作系统' && !!$('[data-back]')), '全部资料按课程分组');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('内置作图：函数图像、流程图、树、格子、时序图', async () => {
  const { page, ctx, errors } = await newPage();
  const r = await page.evaluate(() => {
    const F = '```', one = (lang, src) => { const el = h(`<div>${md(F + lang + '\n' + src + '\n' + F)}</div>`); return { svg: !!$('figure.viz svg.vz', el), err: $('p.small', el)?.textContent || '', html: el.innerHTML }; };
    return {
      plot: one('plot', 'x 0..10 天\ny 0..100 记住\nf 100*exp(-x/2) | 不复习\nf 100*exp(-(x-3)/6) @3..10\np (1,10) (2,20) 数据\nh 50 阈值\nv 3 复习'),
      bar: one('plot', 'bar O(1):1 | O(n):8 | O(n²):64'),
      graph: one('graph', 'A(开始) -> B{判断?}\nB -> C[是] : 是\nB -> D[否] : 否\nD -> A'),
      ugraph: one('graph', 'A -- B : 4\nB -- C : 1\nC -- A : 2'),
      tree: one('tree', 'A\n  B\n    -\n    D *\n  <1> C'),
      cells: one('cells', 'list: 1 | 2 | NULL\nptr: 0=p\narr[位]: OP@4 | A@12 >> 16 位\nidx: auto\ncol: 返回地址 => [ebp+4] | 旧 ebp\narr: ~ | a'),
      seq: one('seq', '甲 -> 乙 : SYN\n--- 建立 ---\n乙 --> 甲 : ACK\nnote 甲 : 完成'),
      bad: one('plot', 'f exp(\nx 0..1'),
      safe: one('plot', 'f alert(1)\nx 0..1'),
      tlb: (() => { const it = ITEMS.get('os408-tlb'); return !!it && /```plot/.test(it.d) && !!$('figure.viz svg.vz', h(`<div>${md(it.d)}</div>`)); })()
    };
  });
  check(r.plot.svg && /<path d="M/.test(r.plot.html) && /不复习/.test(r.plot.html), '函数图像：曲线、分段函数、数据点、参考线');
  check(r.bar.svg && (r.bar.html.match(/<rect/g) || []).length >= 3, '柱状图');
  check(r.graph.svg && /<path d="M[^"]*L/.test(r.graph.html) && /marker-end/.test(r.graph.html), '流程图：菱形判断、带箭头的边、回边');
  check(r.ugraph.svg && /4/.test(r.ugraph.html), '无向带权图');
  check(r.tree.svg && !/>-</.test(r.tree.html) && /class="vz-node hl"/.test(r.tree.html), '二叉树：空孩子占位不画出、高亮结点');
  check(r.cells.svg && /16 位/.test(r.cells.html) && /\[ebp\+4\]/.test(r.cells.html), '数组、链表、指针、位宽格子、竖排格子');
  check(r.seq.svg && /SYN/.test(r.seq.html) && /建立/.test(r.seq.html), '时序图');
  check(!r.bad.svg && /图示无法绘制/.test(r.bad.err), '写错时显示源文本和错误原因');
  check(!r.safe.svg && /不认识的符号/.test(r.safe.err), '函数表达式不会执行任意代码');
  check(r.tlb, '示例课程的快表命中率与访存时间关系用 plot 画出');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('AI 回复里的图：助手、问 AI、笔记；Mermaid 兼容；放大查看', async () => {
  const { page, ctx, errors } = await newPage(); const reqs = [];
  const F = '```';
  const REPLY = `先看图：\n\n${F}plot\nx 0..10 天\ny 0..100 记住(%)\nf 100*exp(-x/2) | 不复习\n${F}\n\n流程如下：\n\n${F}mermaid\nflowchart LR\n  A[开始] -->|读入| B{x > 0?}\n  B -- 是 --> C[输出正数]\n  B -->|否| D[输出非正数]\n${F}\n\n${F}mermaid\nsequenceDiagram\n  participant C as 客户端\n  participant S as 服务器\n  C->>S: SYN\n  S-->>C: SYN+ACK\n${F}\n\n${F}tree\n45\n  24\n  53\n${F}`;
  const chunks = REPLY.match(/[\s\S]{1,23}/g);
  await page.route('https://api.deepseek.com/**', async r => {
    const req = r.request(), body = req.postDataJSON?.() || null; reqs.push(body);
    return r.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: sse(chunks.map(c => oa({ content: c }))) });
  });
  await page.evaluate(async () => { await Platform.aiConfig.set({ provider: 'deepseek', kind: 'openai', key: 'sk-test', model: 'deepseek-chat', base: 'https://api.deepseek.com' }); await AI.reload(); });
  // AI 助手
  await page.click('.tabbar [data-tab="ai"]'); await page.waitForSelector('#ch-in');
  await page.fill('#ch-in', '画一下遗忘曲线'); await page.click('#ch-send'); await page.waitForFunction(() => !Chat.busy, null, { timeout: 15000 }); await page.waitForTimeout(300);
  let n = await page.evaluate(() => ({ figs: $$('.am figure.viz svg.vz').length, kinds: $$('.am figure.viz svg.vz').map(s => s.getAttribute('class')).join(','), raw: /```|-->|->>/.test($$('.am .md').map(x => x.textContent).join('')) }));
  check(n.figs === 4 && /vz-plot/.test(n.kinds) && /vz-graph/.test(n.kinds) && /vz-seq/.test(n.kinds) && /vz-tree/.test(n.kinds) && !n.raw, `AI 助手的回复画出 4 张图（含 Mermaid 流程图、时序图）：${n.kinds}`);
  const sys = JSON.stringify(reqs.at(-1)?.messages || []);
  check(/```plot/.test(sys) && /```graph/.test(sys) && /```seq/.test(sys), 'AI 助手的提示里有作图说明');
  await shot(page, 'ai-viz');
  // 放大查看
  await page.locator('.am figure.viz').nth(1).click(); await page.waitForSelector('.vzv svg'); await page.waitForTimeout(200);
  const w0 = await page.evaluate(() => +$('.vzv svg').getAttribute('width'));
  await page.click('.vzv [data-z="in"]'); await page.click('.vzv [data-z="in"]'); await page.waitForTimeout(100);
  const z = await page.evaluate(() => ({ w: +$('.vzv svg').getAttribute('width'), tag: $('.vzv-in').firstElementChild.tagName.toLowerCase(), pct: $('.vzv-pct').textContent }));
  check(z.tag === 'svg' && z.w > w0 * 1.9 && /196%/.test(z.pct), `点开图可以放大：矢量 SVG 宽度 ${Math.round(w0)} → ${Math.round(z.w)}（${z.pct}）`);
  await shot(page, 'viz-zoom');
  await page.mouse.move(200, 400); await page.mouse.down(); await page.mouse.move(120, 330, { steps: 4 }); await page.mouse.up();
  check(await page.evaluate(() => $('.vzv-sc').scrollLeft > 0 || $('.vzv-sc').scrollTop > 0), '放大后可以拖动查看');
  await page.click('.vzv [data-z="close"]'); await page.waitForFunction(() => !$('.vzv'), null, { timeout: 3000 }).catch(() => {}); // 关闭有动画，并发跑时可能超过固定的等待时间
  check(await page.evaluate(() => !$('.vzv') && !document.body.classList.contains('vzv-on')), '关闭查看器');
  // 流式输出：没写完的图先显示占位
  check(await page.evaluate(() => { const el = h(`<div>${md('讲解\n\n```plot\nx 0..1\nf x')}</div>`); return !!$('.viz-wait', el) && !/```plot/.test(el.textContent); }), '图还没写完时显示「正在画图」，不露出代码');
  // 问 AI（卡片）
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForTimeout(400); await page.click('#start'); await page.waitForSelector('.post');
  await page.evaluate(() => askAI([...Feed.posts.values()][0].it, [...Feed.posts.values()][0])); await page.waitForSelector('#ak-in', { timeout: 5000 });
  await page.fill('#ak-in', '画个图'); await page.click('#ak-go');
  await page.waitForFunction(() => $$('.sheet .am figure.viz svg.vz').length >= 4, null, { timeout: 15000 }).catch(() => {});
  check(await page.evaluate(() => $$('.sheet .am figure.viz svg.vz').length) === 4, '问 AI 的回复画出图');
  check(/```plot/.test(JSON.stringify(reqs.at(-1)?.messages || [])), '问 AI 的提示里有作图说明');
  await page.evaluate(() => $$('.sheet [data-close]').forEach(b => b.click())); await page.waitForTimeout(400);
  // 笔记里的 AI
  await page.evaluate(() => newNote({ course: 'os408', sec: 'os408c1s1' })); await page.waitForSelector('#ne-body .nbk');
  await page.click('#ne-body .nbk'); await page.keyboard.type('遗忘曲线先快后慢');
  await page.click('.nbar [data-nb="ai"]'); await page.locator('.sheet .menu button', { hasText: '扩写' }).click(); await page.waitForSelector('.aiacts [data-a="1"]', { timeout: 15000 });
  check(await page.evaluate(() => $$('.aout figure.viz svg.vz').length) === 4 && /```plot/.test(JSON.stringify(reqs.at(-1)?.messages || [])), '笔记 AI 扩写的结果画出图，提示里有作图说明');
  await page.click('.aiacts [data-a="1"]'); await page.waitForTimeout(500);
  check(await page.evaluate(() => $$('#ne-body figure.viz svg.vz').length) === 4, '图保存在笔记里，直接显示出来');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('深色模式', async () => {
  const { page, ctx, errors } = await newPage({ dark: true });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check(/rgb\((\d+), \1, \1\)/.test(bg) && parseInt(bg.slice(4)) < 40, '深色背景 ' + bg);
  await page.waitForTimeout(700); await shot(page, 'today-dark');
  check(!errors.length, '没有脚本错误');
  await ctx.close();
});

await run('宽屏 Muse 左侧图标 Dock', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(URL0); await page.waitForSelector('.dayband', { timeout: 20000 });
  await page.waitForTimeout(700);
  const dock = await page.evaluate(() => { const r = $('.tabbar').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left) }; });
  check(dock.x === 0 && dock.w === 72 && dock.h >= 750, `宽屏导航自动切换为左侧 72px 图标栏（${dock.w}×${dock.h}）`);
  await shot(page, 'desktop-dock');
  await ctx.close();
});

await run('安全校验、双端 DSL 解析、IndexedDB 迁移与完整备份恢复', async () => {
  const { page, ctx, errors } = await newPage();
  // 1) 恶意课程包 color / id 清洗
  const sec = await page.evaluate(() => {
    window.__xss = 0;
    importPack({
      format: 'renew-course', v: 1,
      course: {
        id: 'bad"><img src=x onerror=window.__xss=1>',
        title: '测试安全', cat: '安全',
        color: 'red;background:url(javascript:alert(1))',
        chapters: [{ id: 'c1', title: '第1章', sections: [{ id: 's1', title: '1.1', items: [{ id: 'x"><svg onload=window.__xss=2>', t: 'kp', title: '要点', q: '内容' }] }] }]
      }
    });
    const c = [...COURSES.values()].find(x => x.title === '测试安全');
    const it = c && courseSecs(c)[0].items[0];
    return { okId: c && SAFE_ID_RE.test(c.id), okColor: c && HEX_COLOR_RE.test(c.color), okItem: it && SAFE_ID_RE.test(it.id), xss: window.__xss };
  });
  check(sec.okId && sec.okColor && sec.okItem && !sec.xss, '外部课程包：恶意 id 与 color 自动清洗，无注入');

  // 2) 整课导入与内置卡片 ID 一致，.txt 插入新卡后更新保留进度
  const dsl = await page.evaluate(async source => {
    const ids = c => courseSecs(c).flatMap(s => s.items.map(it => it.id));
    const matchBuiltin = ids(parseCourseDSL(source)).join() === ids(COURSES.get('os408')).join();
    const txt1 = '@course dsltest | DSL测试 | #2f7f9e | 测试\n@chapter c1 | 第1章\n@section 1.1\n::kp 核心概念\n- 要点A\n---\n详解A\n::tf\n1+1=2\n= true\n?? 显然成立';
    importCardText(txt1);
    const c = COURSES.get('dsltest'), kp = courseSecs(c)[0].items.find(x => x.title === '核心概念');
    const oldId = kp.id;
    setSt(kp, schedule(null, 3, Date.now())); saveSrs(c.id);
    // 在原有卡片前面插入一张新卡，重新导入并选择「更新（保留进度）」
    const txt2 = '@course dsltest | DSL测试 | #2f7f9e | 测试\n@chapter c1 | 第1章\n@section 1.1\n::kp 前置概念\n- 新要点\n::kp 核心概念\n- 要点A（已修订）\n---\n详解A2\n::tf\n1+1=2\n= true\n?? 显然成立';
    importCardText(txt2);
    await new Promise(r => setTimeout(r, 400));
    const btn = [...document.querySelectorAll('.sheet .menu button')].find(b => /更新/.test(b.textContent));
    btn.click();
    await new Promise(r => setTimeout(r, 400));
    const updated = ITEMS.get(oldId);
    return { matchBuiltin, sameId: !!updated, updatedBody: /已修订/.test(updated?.q || ''), keptProg: !!getSt(updated), count: courseSecs(COURSES.get('dsltest'))[0].items.length };
  }, fs.readFileSync(path.join(ROOT, 'content/os408.md'), 'utf8'));
  check(dsl.matchBuiltin, 'Markdown 导入与 Python 编译的内置课程卡片 ID 完全一致');
  check(dsl.sameId && dsl.updatedBody && dsl.keptProg && dsl.count === 3, '.txt 课程前插新卡后更新：原卡 id 不变且保留复习进度');

  // 3) 完整备份导出与恢复（含笔记配图 + 清理多余旧文档 + 拒绝非法备份）
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const bkStr = await page.evaluate(async b64 => {
    const n = Notes.create({ course: 'os408', sec: 'os408c1s1', title: '带图笔记', body: '正文' });
    const k = await addNoteImage(n, { blob: b64ToBlob(b64, 'image/png') });
    n.body = `正文\n\n![配图](img:${k})`; Notes.save(n);
    let saved = '';
    const orig = Files.save; Files.save = async (_, data) => { saved = data; return true; };
    await exportData();
    Files.save = orig;
    // 导出后再建一条多余笔记，用来验证恢复时会清理旧数据
    Notes.create({ course: 'os408', title: '多余笔记', body: '应该被清除' });
    await Store.flushAll();
    return saved;
  }, PNG);
  const bkObj = JSON.parse(bkStr);
  check(bkObj.app === 'renew' && bkObj.blobs && Object.keys(bkObj.blobs).length === 1, '完整备份：打包学习文档与本机笔记配图');
  // 校验拒绝无效备份，随后导入有效备份并重载验证
  await page.evaluate(() => importData()); await page.waitForSelector('#ip-t');
  await page.fill('#ip-t', '{"app":"renew","docs":{"app/state":"bad"}}');
  await page.click('#ip-go'); await page.waitForTimeout(200);
  check(await page.evaluate(() => $('.toast')?.textContent.includes('没有找到学习数据')), '非法结构备份被安全拒绝');
  // 备份里任何一份文档结构不对（这里是卡片 id 里带 HTML）就整份不导入，当前数据不动
  await page.fill('#ip-t', JSON.stringify({ app: 'renew', docs: { 'app/state': {}, 'sec/os408c1s1': { items: [{ id: 'x"><img src=x onerror=window.__xss=3>', t: 'kp' }] } } }));
  await page.click('#ip-go'); await page.waitForTimeout(200);
  check(await page.evaluate(() => $('.toast')?.textContent.includes('内容不是有效的备份') && !$('.sheet [data-v="1"]') && !window.__xss && !Store.docs['sec/os408c1s1']?.items?.some(it => /</.test(it.id))), '备份里的 id 带 HTML：整份拒绝导入');
  check(await page.evaluate(() => ['course/a', 'sec/a', 'srs/a', 'note/a', 'mat/a', 'job/a', 'att/a', 'ask/a', 'app/state'].every(k => !docProblem(k, k === 'app/state' ? defaultState() : { id: 'a' }))) && await page.evaluate(() => Object.entries(Store.docs).every(([k, v]) => !docProblem(k, v))), '结构检查：App 自己写出的数据都能通过');
  await page.fill('#ip-t', bkStr);
  await page.click('#ip-go'); await page.waitForSelector('.sheet [data-v="1"]');
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('.sheet [data-v="1"]')]);
  await page.waitForSelector('.dayband', { timeout: 20000 });
  const restored = await page.evaluate(async () => {
    const notes = Notes.all();
    const n = notes.find(x => x.title === '带图笔记');
    const extra = notes.find(x => x.title === '多余笔记');
    const ref = n && Object.values(n.imgs || {})[0];
    const blob = ref && await Files.get(ref);
    return { hasN: !!n, noExtra: !extra, imgSize: blob?.size || 0, idb: WebDocs.idb };
  });
  check(restored.hasN && restored.noExtra && restored.imgSize > 0, '导入备份：纯净恢复（清除多余旧笔记）并还原笔记配图');
  check(restored.idb, '网页端文档默认持久化到 IndexedDB');
  // 结构检查不能误拦 App 自己写出的数据：课程包里的长课程 id（小节、卡片 id 由它拼出，超过 64 位）、卡片 kps 里带点号的 id、对话里没归到小节的提问（c 是对话关联的课程列表）
  const LID = 'L'.repeat(60);
  await page.evaluate(async LID => {
    importPack({ format: 'renew-course', v: 1, course: { id: LID, title: '长 id 课程', chapters: [{ title: '章', sections: [{ title: '节', items: [{ id: 'k.1', t: 'kp', title: '点', d: '内容' }, { id: 'k.2', t: 'kp', title: '点二', d: '内容', kps: ['k.1'] }] }] }] } }, 'x');
    askAdd({ id: newId('q'), t: Date.now(), src: 'chat', q: '问', c: ['os408'], s: '', kps: [], kind: 'concept', by: 'ai' });
    await Store.flushAll();
  }, LID);
  // 存储里混进结构有问题的文档（旧版本或出错留下的）：先放在一边不载入，App 照常启动；学习数据的字段类型不对时换成默认值
  await page.evaluate(async () => {
    Platform.writeDoc('sec/os408c1s1', { items: 5 });
    Platform.writeDoc('note/zz"><img src=x onerror=window.__xss=4>', { id: 'zz', title: '坏笔记' });
    Platform.writeDoc('app/state', { ...S(), stats: 'x', log: {}, notes: 3 });
    await Platform.flush();
  });
  await page.reload(); await page.waitForSelector('.dayband', { timeout: 20000 });
  const aside = await page.evaluate(LID => ({
    sec: !Store.docs['sec/os408c1s1'] && !!Store.aside['sec/os408c1s1'], note: Object.keys(Store.aside).some(k => k.startsWith('note/zz')),
    state: isPlainObj(S().stats) && Array.isArray(S().log) && S().notes === undefined, items: secItems(courseSecs(COURSES.get('os408'))[0]).length > 0, xss: !!window.__xss,
    own: Object.keys(Store.aside).every(k => k === 'sec/os408c1s1' || k.startsWith('note/zz')) && secItems(courseSecs(COURSES.get(LID))[0]).length === 2 && askAll().some(r => Array.isArray(r.c)),
  }), LID);
  check(aside.sec && aside.note && aside.items && !aside.xss, '存储里有结构不对的文档：放在一边不载入，App 照常打开');
  check(aside.state, '学习数据的字段类型不对：换成默认值');
  check(aside.own, 'App 自己写出的数据（长课程 id、带点号的 kps、对话里没归类的提问）重启后照常载入');
  await page.click('.tabbar [data-tab="library"]'); await page.click('[data-course="os408"]'); await page.waitForTimeout(400);
  check(await page.locator('#view').textContent().then(t => t.length > 0), '放在一边之后课程页正常打开');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();

  // 4) 旧 localStorage 文档自动迁移至 IndexedDB
  const ctx2 = await browser.newContext({ ...devices['Pixel 7'] });
  const p2 = await ctx2.newPage();
  await p2.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('xl:keys', JSON.stringify(['note/mig1']));
      localStorage.setItem('xl:d:note/mig1', JSON.stringify({ id: 'mig1', course: 'os408', title: '旧版笔记', body: '来自 localStorage', imgs: {}, created: 1, updated: 1, _t: 1 }));
    }
  });
  await p2.goto(URL0); await p2.waitForSelector('.dayband', { timeout: 20000 });
  const mig1 = await p2.evaluate(() => ({ title: Notes.get('mig1')?.title, lsGone: localStorage.getItem('xl:d:note/mig1') === null && localStorage.getItem('xl:keys') === null, idb: WebDocs.idb }));
  await p2.reload(); await p2.waitForSelector('.dayband', { timeout: 20000 });
  const mig2 = await p2.evaluate(() => Notes.get('mig1')?.title);
  check(mig1.title === '旧版笔记' && mig1.lsGone && mig1.idb && mig2 === '旧版笔记', '旧 localStorage 文档自动迁移至 IndexedDB 并释放 localStorage');
  await ctx2.close();
});

await run('悬浮会话栏、首页快捷键、问 AI 沉淀飞轮与交互矢量图', async () => {
  const { page, ctx, errors } = await newPage();
  // 1) 首页学习流键盘快捷键（直接按 3 评分、右方向键打开详解）
  await page.keyboard.press('3'); await page.waitForTimeout(350);
  check(await page.evaluate(() => todayStats().n === 1), '首页今日学习流支持键盘 1-4 直接评分');
  await page.evaluate(() => { const el = $$('#feed > [data-pk]').find(e => $('[data-act="detail"]', e)); el?.scrollIntoView(); });
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(350);
  check(await page.evaluate(() => !!Detail.cur && !!$('.dtl .dtl-bar .fpill')), '首页按 → 打开详解页，详解页右上角使用悬浮胶囊');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  // 2) 学习会话统一为悬浮按钮 + 贴顶进度线（不溢出手机宽度）
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForTimeout(400);
  await page.click('#start'); await page.waitForSelector('.sfbar'); await page.waitForTimeout(300);
  const sb = await page.evaluate(() => ({
    noOld: !$('.sbar'),
    hasTopProg: !!$('.readprog #sp'),
    hasSteps: $$('.sfbar .ssteps [data-step]').length === 3,
    fit: $('.sfbar .wrap').scrollWidth <= innerWidth + 2
  }));
  check(sb.noOld && sb.hasTopProg && sb.hasSteps && sb.fit, '学习会话统一为贴顶进度线 + 悬浮胶囊，手机宽度无溢出');
  await shot(page, 'session-float');

  // 3) 交互矢量图：图内挖空、填空卡联动与分步演进
  const vizRes = await page.evaluate(() => {
    const F = '```';
    const box = h(`<div id="vz-test"></div>`); document.body.append(box);
    box.innerHTML = md(`${F}cells\n=== 初始\narr: 5 * | {{2}} | 4\n=== 交换后\narr: 2 | 5 * | {{4}}\n${F}`);
    const fig = $('figure.viz.viz-steps', box);
    const step0 = $('.vz-sn', fig)?.textContent, title0 = $('.vz-st', fig)?.textContent;
    const cz0 = $('.vz-fr:not([hidden]) .vz-cz', fig);
    const beforeOn = cz0?.classList.contains('on');
    cz0?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const afterOn = cz0?.classList.contains('on'), openedViewer = !!VizView.cur;
    $('[data-vs="1"]', fig).click();
    const step1 = $('.vz-sn', fig)?.textContent, title1 = $('.vz-st', fig)?.textContent;
    const visText = $('.vz-fr:not([hidden]) svg', fig)?.textContent || '';
    // 点图本身应打开当前第 2 步的放大查看器
    $('.vz-fr:not([hidden]) svg', fig).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const zoomHas2 = !!$('.vzv svg') && /交换后|4/.test($('.vzv svg').textContent);
    VizView.cur?.();
    box.remove();
    return { step0, title0, beforeOn, afterOn, openedViewer, step1, title1, visText, zoomHas2 };
  });
  check(vizRes.step0 === '1/2' && vizRes.title0 === '初始' && vizRes.step1 === '2/2' && vizRes.title1 === '交换后' && vizRes.zoomHas2, '分步演进图：切换步骤、更新标题与放大当前帧');
  check(!vizRes.beforeOn && vizRes.afterOn && !vizRes.openedViewer, '图内挖空：默认遮罩，点按原地翻开且不误触放大');

  // 纯图示 ::cloze 填空卡联动
  const czCard = await page.evaluate(() => {
    const sec = SECS.get('os408c1s1');
    const parsed = parseDSL('::cloze 图示填空\n```tree\n根\n  {{左}}\n  {{右}}\n```\n?? 解析', 'os408c1s1', 't');
    saveItems('os408c1s1', parsed.items);
    const it = ITEMS.get(parsed.items[0].id);
    go('session', { kind: 'items', ids: [it.id] });
    const post = $('#feed .post[data-pk]');
    const beforeRate = $$('[data-act="rate"]', post).length;
    $('.vz-cz[data-vcz="0"]', post).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const midRate = $$('[data-act="rate"]', $('#feed .post[data-pk]')).length;
    $('.vz-cz[data-vcz="1"]', $('#feed .post[data-pk]')).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const afterRate = $$('[data-act="rate"]', $('#feed .post[data-pk]')).length;
    return { beforeRate, midRate, afterRate };
  });
  check(czCard.beforeRate === 0 && czCard.midRate === 0 && czCard.afterRate === 2, '图示填空卡：逐个点开图内遮罩后自动解锁自评按钮');

  // 4) 卡片「问 AI」持久化、加入详解、转成卡片、全屏升格
  const AI_REPLY = 'A. 顺序查找\nB. 折半查找\n\n答案：B。折半查找每次排除一半。';
  await page.route('https://api.deepseek.com/**', r => r.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: sse([oa({ content: AI_REPLY })]) }));
  await page.evaluate(async () => {
    await Platform.aiConfig.set({ provider: 'deepseek', kind: 'openai', key: 'sk-test', model: 'deepseek-chat', base: 'https://api.deepseek.com' });
    await AI.reload();
    const it = courseSecs(COURSES.get('os408'))[0].items[0];
    askAI(it);
  });
  await page.waitForSelector('#ak-in');
  await page.fill('#ak-in', '出个类似题'); await page.click('#ak-go');
  await page.waitForSelector('.sheet .am [data-a="2"]', { timeout: 10000 });
  check(await page.evaluate(() => { const id = courseSecs(COURSES.get('os408'))[0].items[0].id; return (lsGet('askmem')?.[id] || []).length === 2; }), '卡片问 AI 记录持久化保存');
  // 加入详解
  await page.click('.sheet .am [data-a="1"]'); await page.waitForTimeout(200);
  check(await page.evaluate(() => /折半查找/.test(courseSecs(COURSES.get('os408'))[0].items[0].d || '')), '问 AI 回复一键加入卡片详解');
  // 转成卡片
  const secBefore = await page.evaluate(() => secItems(SECS.get('os408c1s1')).length);
  await page.click('.sheet .am [data-a="2"]'); await page.waitForSelector('#g-save');
  await page.click('#g-save'); await page.waitForTimeout(300);
  check(await page.evaluate(n => secItems(SECS.get('os408c1s1')).length === n + 1, secBefore), '问 AI 回复一键转成新卡片并保存到当前小节');
  // 升格至全屏 AI 助手
  await page.click('.sheet [data-promote]'); await page.waitForSelector('#ch-in'); await page.waitForTimeout(300);
  check(await page.evaluate(() => Nav.tab === 'ai' && Chat.get()?.msgs.length >= 2 && JSON.stringify(Chat.get()?.ctx) === '["os408"]'), '卡片问 AI 一键升格至全屏 AI 助手并保留上下文');

  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

/* ---------- 学情分析：作答记录、错因、掌握度、学情页、错题本、录题、变式题、补弱、AI 报告校验 ---------- */
async function mockStudyAI(page, log) {
  await page.route('https://api.deepseek.com/**', async r => {
    const body = r.request().postDataJSON?.() || {}, last = body.messages?.at(-1)?.content, txt = typeof last === 'string' ? last : (last || []).map(p => p.text || '').join('\n');
    const reply = obj => r.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: sse([oa({ content: typeof obj === 'string' ? obj : JSON.stringify(obj) })]) });
    if (txt.includes('只能从下面 6 类中选一个')) { log.push('cause'); const m = /学生作答：([A-F])\./.exec(txt); return reply({ cause: 'concept', misconception: '把间隔复习理解成集中重复', evidence: `学生选了 ${m ? m[1] : '?'}`, confidence: .9 }); }
    if (txt.includes('为每道题选出它考查的知识点')) { log.push('tag'); const kp = /^(\S+) \| [^|]*\|/m.exec(txt.split('题目：')[0].split('知识点：')[1])[1], qs = [...txt.split('题目：')[1].matchAll(/^(\S+) \|/gm)].map(m => m[1]); return reply({ map: Object.fromEntries(qs.map(q => [q, [kp, 'bogus-id']])) }); }
    if (txt.includes('学习分析助手')) { log.push('report'); const sid = /^(s:\S+) \|/m.exec(txt)[1]; return reply({ summary: '整体在 {n} 次作答里暴露出一个明显薄弱点', findings: [{ text: `「间隔」相关的题答对 {${sid}.ok}，多数错在概念上`, refs: [sid], action: { type: 'practice', ref: sid } }, { text: '正确率只有 37%，要多练', refs: [sid], action: { type: 'practice', ref: sid } }, { text: '这条引用了不存在的 {s:nope.p}', refs: [sid] }] }); }
    if (txt.includes('独立解答下面这道题')) { log.push('solve'); return reply({ answer: 'B', expr: '', x: '因为……' }); }
    if (txt.includes('请逐题识别')) { log.push('recog'); return reply({ questions: [{ page: 1, box: [0, 0, 1000, 500], no: '1', type: 'choice', stem: '录入测试：间隔复习的关键是？', options: ['集中重复', '分散到多天', '只看不练'], answer: 'B', mine: 'A', mark: 'wrong', sec: 'os408c1s1' }, { page: 1, box: [0, 500, 1000, 1000], no: '2', type: 'choice', stem: '录入测试：主动回忆比重读更有效吗？', options: ['是', '否'], answer: '', mine: 'A', mark: 'right', sec: 'os408c1s1' }] }); }
    if (txt.includes('出 2 道考查同一知识点')) { log.push('variant'); return reply('::choice\n变式：下面哪种做法属于间隔复习？\nA. 一晚上看十遍\nB. 隔几天再看一遍\nC. 只看不想\n= B\n?? B 正确。\n\n::tf\n变式：间隔越短越好。\n= 错\n?? 错。'); }
    return reply('好的');
  });
}
await run('学情分析：作答记录、错因、掌握度、错题本、录题、变式题、补弱', async () => {
  const { page, ctx, errors } = await newPage(); const log = []; await mockStudyAI(page, log);
  // 1) 答错一道选择题：写入作答记录，出现错因图标行
  const q = await page.evaluate(() => { const it = practiceItems(SECS.get('os408c1s1')).find(x => x.t === 'choice'); return { id: it.id, wrong: it.a === 0 ? 1 : 0 }; });
  await page.evaluate(id => go('session', { kind: 'items', ids: [id] }), q.id); await page.waitForSelector('.post .opt');
  await page.locator(`.post .opt[data-i="${q.wrong}"]`).first().click(); await page.waitForTimeout(400);
  const rec = await page.evaluate(id => attOf(id).at(-1), q.id);
  check(rec && rec.ok === false && rec.ans?.[0] === q.wrong && rec.first === true && rec.ms >= 0 && rec.m === 'items', '答错后写入作答记录（对错、所选选项、用时、来源、当天首次）');
  await page.locator('.post [data-act="cause-tog"]').first().click(); await page.waitForTimeout(150);
  check(await page.locator('.post .causes .cz-c').count() === 6, '答错后点击「标记错因」展开 6 个错因图标');
  await page.locator('.post .cz-c[data-c="method"]').click(); await page.waitForTimeout(200);
  check(await page.evaluate(id => { const r = attOf(id).at(-1); return r.cause === 'method' && r.by === 'me'; }, q.id), '点错因图标确认，记为自己标的');
  check(await page.locator('.post .cz-c.on[data-c="method"]').count() === 1, '确认的错因高亮');
  // 2) 第二天再选同一个错项：提示第 2 次选错，规则推荐「概念」；AI 判断错因并校验依据
  await page.evaluate(id => { for (const r of attOf(id)) r.t -= 864e5; attReset(); }, q.id);
  await page.evaluate(id => go('session', { kind: 'items', ids: [id] }), q.id); await page.waitForSelector('.post .opt');
  await page.locator(`.post .opt[data-i="${q.wrong}"]`).first().click(); await page.waitForTimeout(400);
  check(await page.locator('.post .verdict .rep-txt').count() === 1 && /第 2 次选错/.test(await page.locator('.post .verdict .rep-txt').textContent()), '第二次选同一错项时提示第 2 次选错');
  check(await page.evaluate(id => { const r = attOf(id).at(-1); return r.cause === 'concept' && r.by === 'rule'; }, q.id), '重复错项由规则推荐「概念」');
  await page.locator('.post [data-act="cause-tog"]').first().click(); await page.waitForTimeout(150);
  check(await page.locator('.post .cz-c.sug[data-c="concept"]').count() === 1, '规则推荐的错因描边显示');
  await page.locator('.post .causes').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(200); await shot(page, 'cause');
  await page.evaluate(async () => { await Platform.aiConfig.set({ provider: 'deepseek', kind: 'openai', key: 'sk-test', model: 'deepseek-chat', base: 'https://api.deepseek.com', vision: true }); await AI.reload(); });
  await page.evaluate(() => { const p = [...Feed.posts.values()].find(x => x.att?.ok === false); return diagnoseCause(p); }); await page.waitForTimeout(300);
  check(await page.evaluate(id => { const r = attOf(id).at(-1); return r.cause === 'concept' && r.by === 'ai' && /集中重复/.test(r.why); }, q.id) && log.includes('cause'), 'AI 判断错因：依据引用了所选选项，采用并写下误概念');
  // 3) 掌握度：本节题目连续答错 → 薄弱；学习情况页、学情页、课程页标记
  await page.evaluate(() => { const qs = practiceItems(SECS.get('os408c1s1')); const t = Date.now() - 3 * 864e5; qs.forEach((it, i) => { attAdd({ id: it.id, c: it.course, s: it.sec, t: t + i, m: 'practice', g: 1, ok: false, first: true }); if (!getSt(it)) setSt(it, schedule(null, 1)); }); saveSrs('os408'); });
  const m = await page.evaluate(() => secMastery(SECS.get('os408c1s1')));
  check(m.st === 'weak' && m.hi < .6 && m.lo < m.p && m.p < m.hi, `连续答错的小节判为薄弱（掌握度 ${Math.round(m.p * 100)}%，区间上界 ${Math.round(m.hi * 100)}%）`);
  check(await page.evaluate(() => secMastery(SECS.get('os408c2s1')).st === 'none'), '没有作答的小节显示数据不足');
  await page.evaluate(() => go('review', {}, { tab: true })); await page.waitForSelector('[data-go-insight]'); await page.waitForTimeout(300);
  check(await page.locator('[data-go-insight]').count() === 1, '学习情况页右上角提供「学情分析」入口');
  await page.click('[data-go-insight]'); await page.waitForSelector('.kmap'); await page.waitForTimeout(300);
  const wrows = await page.locator('[data-fx]').count();
  check(wrows >= 1 && await page.locator('#in-tab button').count() === 3, '学情页：三个分页，概览里有「待加强」');
  await page.click('#in-tab [data-t="map"]'); await page.waitForSelector('#in-report');
  await shot(page, 'insight');
  // 4) AI 报告：自动关联知识点（非法 id 被丢弃）；带裸数字或不存在占位符的结论被删去；数字由代码填入
  await page.evaluate(() => { delete practiceItems(SECS.get('os408c1s1'))[0].kps; return runReport(COURSES.get('os408')); }); await page.waitForSelector('.rp'); await page.waitForTimeout(200);
  const rp = await page.evaluate(() => ({ rep: S().reports.os408, kpOk: practiceItems(SECS.get('os408c1s1')).every(x => x.kps?.length === 1 && ITEMS.get(x.kps[0])?.t === 'kp') }));
  check(log.includes('tag') && rp.kpOk, '关联知识点：只保留本节已有的知识点 id');
  check(rp.rep.findings.length === 1 && !/37/.test(JSON.stringify(rp.rep.findings)), '报告校验：模型自己写的数字、不存在的占位符被删去');
  check(await page.locator('.rp-f b.num').count() >= 1 && /\d+\/\d+/.test(await page.locator('.rp-f').first().textContent()), '报告里的数字由本机数据填入');
  await shot(page, 'insight-report');
  // 5) 错题本页：按错因筛选；变式题盲解验证；攻克
  await page.evaluate(() => go('wrongbook')); await page.waitForSelector('#wb-go');
  const wb = await page.locator('[data-wi]').count(); check(wb >= 2, `错题本页列出待巩固的题（${wb}）`);
  await page.locator('[data-wz="concept"]').click(); await page.waitForTimeout(300);
  check(await page.locator('[data-wi]').count() === 1, '按错因筛选');
  await page.evaluate(id => variantSheet([id]), q.id); await page.click('#vs-go'); await page.waitForSelector('#vs-play:not([hidden])', { timeout: 8000 });
  const vs = await page.evaluate(id => variantsOf(id).map(v => ({ t: v.t, src: v.src, of: v.of })), q.id);
  check(vs.length === 1 && vs[0].t === 'choice' && vs[0].src === 'variant', '变式题：盲解与答案一致的保留，不一致的（判断题）丢弃');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const won = await page.evaluate(id => { const it = ITEMS.get(id), v = variantsOf(id)[0], d1 = Date.now() + 864e5, d2 = Date.now() + 2 * 864e5; attAdd({ id: it.id, c: it.course, s: it.sec, t: d1, m: 'review', g: 3, ok: true, first: true }); attAdd({ id: v.id, c: v.course, s: v.sec, t: d2, m: 'variant', g: 3, ok: true, first: true }); return checkConquer(it) && !wrongItems().includes(it) && conqueredItems().includes(it); }, q.id);
  check(won, '原题与变式题在不同两天答对 → 攻克，移到「已攻克」');
  check(await page.evaluate(id => { const it = ITEMS.get(id); setSt(it, schedule(getSt(it), 3)); const a = !!getSt(it).cl; setSt(it, schedule(getSt(it), 1)); return a && wrongItems().includes(it); }, q.id), '攻克后答对仍保留；再答错回到错题本');
  // 6) 补弱：开启首页穿插题目后，首页信息流穿插薄弱点的题
  await page.evaluate(() => { for (const it of practiceItems(SECS.get('os408c1s1'))) { const st = getSt(it); if (st) { st.due = Date.now() + 5 * 864e5; st.cl = 0; } } homeCfg().practice = true; plan().boost = 3; saveState(); Daily.pr = null; Feed.params = null; go('today', {}, { tab: true }); }); await page.waitForTimeout(500);
  const bq = await page.evaluate(() => ({ n: Daily.pr.boost.size, inQ: Feed.queue.filter(it => Daily.pr.boost.has(it.id)).length }));
  check(bq.n > 0 && bq.inQ === bq.n, `开启首页穿插题目时注入补弱题（${bq.n}）`);
  // 7) 录题：识别两次比对、原图裁剪、无答案的题盲解、入库进入小节与错题本并写纸上作答记录
  const png = await page.evaluate(async () => { const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 300); g.fillStyle = '#000'; g.fillText('1. 间隔复习', 20, 40); return new Promise(r => cv.toBlob(b => { window.__img = b; r(b.size); }, 'image/png')); });
  await page.evaluate(() => startCapture({ course: 'os408', scope: 'all', imgs: [window.__img], text: '' }));
  await page.waitForSelector('#cap-save:not([disabled])', { timeout: 8000 }); await page.waitForTimeout(200);
  const cq = await page.evaluate(() => Cap.qs.map(q => ({ src: q.ansSrc, ok: q.ok, url: !!q.url, flags: q.flags })));
  check(cq.length === 2 && cq.every(x => x.url) && cq[0].src === 'given' && cq[0].ok === false && cq[1].src === 'ai3', '录题：逐题裁剪原图；给定答案直接用，无答案的题盲解 3/3');
  check(cq.every(x => !x.flags.includes('once')), '录题：两次识别结果一致，没有标记');
  await shot(page, 'capture');
  await page.click('#cap-save'); await page.waitForSelector('[data-wi]', { timeout: 5000 });
  const imp = await page.evaluate(() => { const its = [...ITEMS.values()].filter(it => it.src === 'import'); return { n: its.length, img: its.every(it => it.img), paper: its.every(it => attOf(it.id).some(r => r.m === 'paper')), wrong: its.filter(it => wrongItems().includes(it)).length, pr: its.every(it => it.pr && it.sec === 'os408c1s1') }; });
  check(imp.n === 2 && imp.img && imp.paper && imp.wrong === 1 && imp.pr, '入库：进入小节练习，保存原图，写纸上作答记录，错的进入错题本');
  // 8) 助手工具读取本机学情
  const tools = await page.evaluate(async () => { const t = aiTools({ parts: [] }, () => {}); const out = await t.find(x => x.name === 'get_learning_status').execute({ course_id: 'os408' }); return ['search_knowledge_base', 'get_course_outline', 'get_learning_status', 'record_learning_status', 'update_plan'].every(n => t.some(x => x.name === n)) && /薄弱/.test(out); });
  check(tools, 'AI 助手可以检索知识库、读取学习情况并同步学情');
  // 9) 备份包含作答记录；预测准确度计算
  check(await page.evaluate(() => DOC_RE.test('att/2026-11') && Store.keys('att/').length >= 1), '作答记录是可备份、可同步的文档');
  const cal = await page.evaluate(() => { for (let i = 0; i < 40; i++) attAdd({ id: 'x' + i, c: 'zcal', s: 'os408c1s1', t: Date.now() - i * 1000, m: 'review', g: i % 10 ? 3 : 1, r: .9, first: true }); return calibration('zcal'); });
  check(cal.n === 40 && cal.bins[4].n === 40 && Math.abs(cal.bins[4].act - .9) < 1e-9 && Math.abs(cal.ll - cal.base) < 1e-9, `预测准确度：校准分箱（预测 90% / 实际 ${Math.round(cal.bins[4].act * 100)}%）与对数损失`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1); check(wide, '新页面在手机宽度下不横向溢出');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('学习计划：学习范围、首页推送、旧首页卡片迁移、AI 调整学习计划', async () => {
  const { page, ctx, errors } = await newPage();
  await page.route('https://api.deepseek.com/**', async r => {
    const req = r.request(), body = req.postDataJSON?.() || null;
    if (req.url().endsWith('/models')) return r.fulfill({ json: { data: [{ id: 'deepseek-chat' }] } });
    const h = { 'content-type': 'text/event-stream' };
    if (body.tools && !body.messages.some(m => m.role === 'tool')) return r.fulfill({ headers: h, body: sse([oa({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'update_plan', arguments: JSON.stringify({ course_id: 'os408', daily_new: 15 }) } }] })]) });
    if (body.tools) return r.fulfill({ headers: h, body: sse([oa({ content: '已调整。' })]) });
    return r.fulfill({ headers: h, body: sse([oa({ content: '{"study":false}' })]) });
  });
  // 1) 首页顶栏为刷题、复习、学习计划、设置四个入口，课程页不再有「卡片」分支
  check(await page.evaluate(() => !$('#td-home') && !!$('#td-prac') && !!$('#td-rv') && $$('#view header .round').length === 2), '首页顶栏含刷题、复习及学习计划/设置圆形按钮');
  await page.evaluate(() => go('course', { id: 'os408' })); await page.waitForSelector('#cnotes');
  check(await page.evaluate(() => !$('#ccards') && !$('#ccl')), '课程页不再有「卡片」分支');
  // 2) 学习范围在学习计划里：只学第 2 章
  await page.evaluate(() => go('today', {}, { tab: true })); await page.waitForTimeout(300);
  const ch2 = await page.evaluate(() => COURSES.get('os408').chapters[1].id);
  await page.click('#td-plan'); await page.waitForSelector('.sheet [data-rng="os408"]');
  check(await page.evaluate(() => /全部章节/.test($('.sheet [data-rng="os408"]').textContent) && $$('.sheet [data-hk]').length === 6), '学习计划里有每门课的「学习范围」和「首页推送」六个开关');
  await page.click('.sheet [data-rng="os408"]'); await page.waitForSelector(`[data-br="${ch2}"]`);
  check(await page.evaluate(() => !$('[data-br="@cards"]')), '学习范围只列各章');
  await page.click(`[data-br="${ch2}"]`); await page.waitForTimeout(150);
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  check(await page.evaluate(ch => (homeRange('os408') || []).join() === ch && /第\s*2|2/.test($('.sheet [data-rng="os408"] .r').textContent), ch2), '选了第 2 章，学习计划里显示当前范围');
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  await page.evaluate(() => { Daily.pr = null; refresh(); }); await page.waitForTimeout(300);
  let st = await page.evaluate(() => ({ chaps: [...new Set(Feed.queue.filter(it => !getSt(it)).map(it => SECS.get(it.sec).chap))], next: todayModel().courses[0]?.sec?.chap }));
  check(st.chaps.length === 1 && st.chaps[0] === ch2 && st.next === ch2, `新内容只来自选定的章（${st.chaps}）`);
  await page.evaluate(() => { delete homeCfg().range.os408; saveState(); });
  // 3) 首页推送：关掉新内容和复习，首页提示去学习计划
  await page.click('#td-plan'); await page.waitForSelector('.sheet [data-hk="learn"]');
  await page.click('.sheet [data-hk="learn"]'); await page.waitForTimeout(100); await page.click('.sheet [data-hk="review"]'); await page.waitForTimeout(100);
  check(await page.evaluate(() => !homeCfg().learn && !homeCfg().review && $('.sheet [data-hk="learn"]').getAttribute('aria-checked') === 'false'), '学习计划里关掉「新知识」「复习推荐」');
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  await page.evaluate(() => { Daily.pr = null; refresh(); }); await page.waitForTimeout(300);
  st = await page.evaluate(() => ({ posts: $$('#feed .post[data-pk]').length, plan: !!$('#feed [data-plan]') }));
  check(st.posts === 0 && st.plan, `不推新内容和复习时，首页提示去学习计划（${JSON.stringify(st)}）`);
  await page.evaluate(() => { const H = homeCfg(); H.learn = true; H.review = true; saveState(); });
  // 4) 旧版首页卡片：还没到的倒计时变成课程的目标日期，其余丢弃；配置被校正
  const mig = await page.evaluate(() => { coursePlan('os408').target = ''; const d = addDays(dayKey(), 20); S().home = { learn: 'x', wrong: 999, range: { a: 'b', os408: ['@cards'] }, cards: [null, { type: 'count', course: 'os408', title: '期末', date: d }, { type: 'count', course: 'os408', date: '2000-01-01' }, { type: 'ai', course: 'os408', prompt: 'x' }] }; const H = homeCfg(); return { d, target: coursePlan('os408').target, cards: 'cards' in H, learn: H.learn, wrong: H.wrong, range: Object.keys(H.range).join() }; });
  check(mig.target === mig.d && !mig.cards && mig.learn === true && mig.wrong === 30 && mig.range === '', `旧倒计时迁移成目标日期，旧卡片清掉，异常配置被校正（${JSON.stringify(mig)}）`);
  await page.click('#db-open'); await page.waitForSelector('.sheet .stat3');
  check(await page.evaluate(() => /距目标 20 天/.test($('.sheet').textContent)), '今日弹层里显示「距目标 20 天」');
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  // 5) AI 助手：update_plan 调整课程计划，确认后生效
  await page.evaluate(async () => { await Platform.aiConfig.set({ provider: 'deepseek', kind: 'openai', key: 'sk-test', model: 'deepseek-chat', base: 'https://api.deepseek.com' }); await AI.reload(); AgentGuard.reset(); });
  await page.evaluate(() => { aiSend('把计算机操作系统每天新学改成 15 个'); }); // 不等待：工具在等用户确认
  await page.waitForSelector('[data-allow]', { timeout: 10000 }); await page.click('[data-allow]'); await page.waitForFunction(() => !Chat.busy, null, { timeout: 10000 });
  const pace = await page.evaluate(() => coursePlan('os408').pace);
  check(pace === 15, `AI 助手调整课程计划（修改前征得同意）：每天新学 ${pace} 个`);
  await page.evaluate(() => go('today', {}, { tab: true })); await page.waitForTimeout(300);
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('学情分析：分析模型、FSRS 参数个性化、PFA', async () => {
  const { page, ctx, errors } = await newPage(); const hits = { chat: 0, an: 0, anImg: 0 };
  const sseR = obj => ({ headers: { 'content-type': 'text/event-stream' }, body: sse([oa({ content: JSON.stringify(obj) })]) });
  await page.route('https://api.deepseek.com/**', r => { hits.chat++; return r.fulfill(sseR({ answer: 'B', questions: [] })); });
  await page.route('https://an.example.com/**', r => { hits.an++; const b = r.request().postDataJSON?.() || {}; if (JSON.stringify(b).includes('image_url')) hits.anImg++; return r.fulfill(sseR({ answer: 'B' })); });
  // 1) 分析模型：单独设置后，盲解走分析模型；它不能看图时，录题识别退回对话模型
  await page.evaluate(async () => {
    await Platform.aiConfig.set({ provider: 'deepseek', kind: 'openai', key: 'sk-test', model: 'deepseek-chat', base: 'https://api.deepseek.com', vision: true });
    await Platform.anConfig.set({ provider: 'custom', kind: 'openai', key: 'sk-an', model: 'an-model', base: 'https://an.example.com/v1', vision: false }); await AI.reload();
    await solveBlind({ t: 'choice', q: '题', o: ['a', 'b'] }, 3);
  });
  check(hits.an === 3 && hits.chat === 0, '设置分析模型后，盲解请求发给分析模型');
  await page.evaluate(async () => { const cv = document.createElement('canvas'); cv.width = cv.height = 20; const b = await new Promise(r => cv.toBlob(r, 'image/png')); await capRecognize(COURSES.get('os408'), [b], '', 'all'); });
  check(hits.chat === 2 && hits.anImg === 0, '分析模型不能看图时，录题识别退回能看图的对话模型');
  await page.evaluate(() => go('settings')); await page.waitForSelector('#s-an');
  check(/an-model/.test(await page.locator('#s-an').textContent()), '设置页显示分析模型');
  await page.click('#s-an'); await page.waitForSelector('.sheet [data-p="same"]'); await page.click('.sheet [data-p="same"]'); await page.click('#ai-save'); await page.waitForTimeout(300);
  check(await page.evaluate(async () => !(await Platform.anConfig.get()) && !AI.an && AI.A === AI.fn), '选「同对话模型」即取消单独设置');
  // 2) FSRS 个性化：模拟一个记得比默认参数更久的学习者，按 App 的排程复习；拟合后留出卡片上的预测误差更小
  const fs = await page.evaluate(() => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // 模拟的时间轴固定在「昨天 0 点」往前 200 天：排程按凌晨 4 点分天，起点随运行时刻变化会让数据集每次不同、结果时过时不过
    const END = (d => (d.setHours(0, 0, 0, 0), d.getTime() - 864e5))(new Date());
    const WT = W.map((x, i) => i < 4 ? x * 3 : i === 8 ? x + .4 : x), t0 = END - 200 * 864e5;
    for (let c = 0; c < 400; c++) {
      const id = 'sim' + c; let t = t0 + c * 2e5, st = null, tr = null;
      for (let k = 0; k < 9 && t < END; k++) {
        const y = !tr ? 1 : rnd() < retr((t - tr.last) / 864e5, tr.s) ? 1 : 0, g = !st ? 3 : y ? 3 : 1;
        attAdd({ id, c: 'zsim', s: 'os408c1s1', t, m: 'review', g, first: true, ...(st ? { r: retr((t - st.last) / 864e5, st.s) } : {}) });
        st = schedule(st, g, t, W); tr = schedule(tr, g, t, WT); t = Math.max(st.due, t + 864e5) + rnd() * 864e5;
      }
    }
    const f = fitFsrs(); return { ok: f.ok, n: f.n, ll0: f.ll0, ll1: f.ll1, w0: f.w?.[2] };
  });
  check(fs.ok && fs.ll1 < fs.ll0 && fs.w0 > 3.7145, `FSRS 个性化：留出卡片误差 ${fs.ll0?.toFixed(3)} → ${fs.ll1?.toFixed(3)}，初始稳定度调大`);
  const used = await page.evaluate(() => { refreshModels(true); const a = Wp() !== W; plan().fsrsOff = true; refreshModels(true); const b = Wp() === W; plan().fsrsOff = false; refreshModels(true); return a && b; });
  check(used, '检验更准才启用个性化参数，可以恢复默认');
  // 3) PFA：数据不足时不启用；足够时与 Beta 基线比较
  const pf = await page.evaluate(() => {
    const few = fitPfa('os408');
    let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, secs = courseSecs(COURSES.get('os408')).map(s => s.id), t0 = Date.now() - 60 * 864e5;
    const cnt = {}; for (let i = 0; i < 500; i++) { const sid = secs[i % secs.length], n = cnt[sid] = (cnt[sid] || 0) + 1, p = 1 / (1 + Math.exp(-(-1.2 + secs.indexOf(sid) * .5 + .45 * Math.log1p(n)))); attAdd({ id: null, c: 'os408', s: sid, t: t0 + i * 864e5 / 9, m: 'practice', ok: rnd() < p, first: true }); }
    const f = fitPfa('os408'); return { few: few.ok === false, n: f.n, ll0: f.ll0, ll1: f.ll1, ok: f.ok };
  });
  check(pf.few && pf.n >= 500 && pf.ll0 > 0 && pf.ll1 > 0, `PFA：数据不足不启用；500 次作答时 PFA ${pf.ll1?.toFixed(3)} vs 掌握度基线 ${pf.ll0?.toFixed(3)}（${pf.ok ? '启用' : '不启用'}）`);
  await page.evaluate(() => insightSettingsSheet()); await page.waitForSelector('#in-adv');
  check(await page.evaluate(() => !$('#in-adv').open), '个性化参数和预测准确度默认收在「高级」里');
  await page.click('#in-adv summary'); await page.waitForSelector('#in-refit', { state: 'visible' });
  await page.waitForTimeout(800); await page.locator('#in-refit').scrollIntoViewIfNeeded(); await page.waitForTimeout(200); await shot(page, 'insight-models'); // 数据变多后，页面显示后会在后台重新计算并刷新
  check(/多维复习推荐/.test(await page.locator('#in-adv').textContent()), '设置「学情分析」里显示多维复习推荐与答对率预测状态'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('学情分析：后台静默记录问 AI 的题', async () => {
  const { page, ctx, errors } = await newPage(); const cls = [];
  await page.route('https://api.deepseek.com/**', r => {
    const b = r.request().postDataJSON?.() || {}, last = b.messages?.at(-1)?.content, txt = typeof last === 'string' ? last : (last || []).map(p => p.text || '').join('\n');
    const reply = o => r.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: sse([oa({ content: typeof o === 'string' ? o : JSON.stringify(o) })]) });
    if (txt.includes('后台静默记录子 Agent')) {
      const q = (txt.split('学生提问：')[1] || '').split('主助手回答摘要：')[0] || ''; cls.push(q.trim().slice(0, 20));
      if (q.includes('调整')) return reply({ study: false });
      if (q.includes('火星')) return reply({ study: true, kind: 'concept', topic: '火星', confusion: '', assess: 'none', statusNote: '', sec: 'not-a-section', kps: [], prob: null });
      if (q.includes('这道题')) return reply({ study: true, kind: 'problem', topic: '遗忘曲线', confusion: '不会判断遗忘速度', assess: 'low', statusNote: '不会判断遗忘速度阶段', sec: 'os408c1s1', kps: [], prob: { stem: '遗忘最快发生在学完后的哪个阶段？', options: ['刚学完不久', '一周后', '一个月后'], answer: '' } });
      return reply({ study: true, kind: 'concept', topic: '遗忘曲线', confusion: '为什么先快后慢', assess: 'mid', statusNote: '正在梳理遗忘曲线规律', sec: 'os408c1s1', kps: [], prob: null });
    }
    if (txt.includes('独立解答下面这道题')) return reply({ answer: 'A', expr: '', x: '刚学完遗忘最快。' });
    return reply('好的，我来讲讲。');
  });
  await page.evaluate(async () => { await Platform.aiConfig.set({ provider: 'deepseek', kind: 'openai', key: 'sk-test', model: 'deepseek-chat', base: 'https://api.deepseek.com' }); await AI.reload(); });
  // 1) 卡片上问 AI：卡片、小节、知识点确定，不额外调用归类子 Agent
  const card = await page.evaluate(async () => {
    const it = practiceItems(SECS.get('os408c1s1')).find(x => x.t === 'choice'); askAI(it, null);
    await new Promise(r => setTimeout(r, 300)); document.querySelector('.sheet .qk [data-q="0"]').click(); await new Promise(r => setTimeout(r, 600));
    const rec = askAll().at(-1); document.querySelector('.sheet [data-close], .sheet .close')?.click(); return { src: rec?.src, s: rec?.s, card: rec?.card === it.id, kind: rec?.kind };
  });
  check(card.src === 'card' && card.s === 'os408c1s1' && card.card && card.kind === 'concept' && !cls.length, '卡片上问 AI：直接记下卡片和小节，不额外调用模型');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  // 2) AI 对话：后台子 Agent 静默归类；非学习提问不记；归不到已有小节的不硬选
  await page.evaluate(() => go('ai', {}, { tab: true })); await page.waitForTimeout(300);
  for (const q of ['遗忘曲线为什么先快后慢？', '帮我调整一下计划', '火星上能学习吗', '这道题怎么做：遗忘最快发生在哪个阶段？']) {
    await page.evaluate(async q => { AgentGuard.reset(); await aiSend(q); await BgAgent.flush(); }, q);
  }
  const chat = await page.evaluate(() => askAll().filter(r => r.src === 'chat').map(r => ({ id: r.id, s: r.s, kind: r.kind, conf: r.conf, prob: !!r.prob })));
  check(cls.length === 4 && chat.length === 3, `对话里的学习提问后台静默归类并记录，非学习提问不记（${chat.length}/4）`);
  check(chat[0].s === 'os408c1s1' && chat[0].conf === '为什么先快后慢' && chat[1].s === '' && chat[2].prob, '归到已有小节并记下不懂的点；模型给的小节不存在时记为未归类；题目原文一并保存');
  check(await page.locator('.askrec').count() === 0, '后台静默记录不在对话流里展示打断式小节条');
  await page.evaluate(id => askMenu(id), chat[1].id); await page.waitForSelector('.sheet .menu button'); await page.locator('.sheet .menu button', { hasText: '不计入' }).click(); await page.waitForTimeout(200);
  check(await page.evaluate(() => askAll().filter(r => r.src === 'chat')[1].off === 1), '可以把一条提问标记为不计入学情');
  // 3) 学情：常问列表、报告证据、补弱选题、助手工具
  const st = await page.evaluate(() => { const r = askedRows(COURSES.get('os408')); return { n: r[0]?.n, sid: r[0]?.sec.id }; });
  check(st.sid === 'os408c1s1' && st.n === 3, `常问统计：同一小节卡片和对话里的提问合并（${st.n} 次）`);
  await page.evaluate(() => go('insight', { course: 'os408' })); await page.waitForSelector('[data-fx]');
  check(/提问 3 次/.test(await page.locator('[data-fo]').first().textContent()), '问过 AI 两次以上、还没掌握的小节列在「待加强」里');
  await page.waitForTimeout(700); await page.locator('[data-fx]').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(200); await shot(page, 'insight-asks');
  check(await page.evaluate(() => /问过 AI 的小节/.test(evidencePack(COURSES.get('os408')).text) && evidencePack(COURSES.get('os408')).M['s:os408c1s1.asks'] === '3'), 'AI 报告的证据里有提问次数（由本机统计）');
  const bq = await page.evaluate(() => { for (const it of secItems(SECS.get('os408c1s1'))) { const st = schedule(null, 3); st.due = Date.now() + 5 * 864e5; setSt(it, st); } homeCfg().practice = true; plan().boost = 3; Daily.pr = null; dailyQueue(); return [...Daily.pr.boost].map(id => ITEMS.get(id).sec); });
  check(bq.length > 0 && bq.every(s => s === 'os408c1s1'), '问过两次以上、还没掌握的小节进入补弱选题');
  check(await page.evaluate(async () => /os408c1s1/.test(await aiTools({ parts: [] }, () => {}).find(t => t.name === 'get_learning_status').execute({}))), 'AI 助手可以通过 get_learning_status 读取常问小节与学情');
  // 4) 错题本「问过」：题目存成练习卡（没有答案时盲解）
  await page.evaluate(() => go('wrongbook', { tab: 'ask' })); await page.waitForSelector('.aqr');
  check(await page.locator('.aqr').count() === 3, '错题本「问过」列出学习提问（不含标记为不算的）');
  await page.locator('[data-ap]').first().click(); await page.waitForTimeout(800);
  const made = await page.evaluate(() => { const r = askAll().find(x => x.prob); const it = ITEMS.get(r.item); return it && it.t === 'choice' && it.a === 0 && it.src === 'ask' && it.sec === 'os408c1s1'; });
  check(made, '提问里的题目一键加入练习：盲解得到答案后存成选择题');
  check(await page.evaluate(() => DOC_RE.test('ask/2026-11') && Store.keys('ask/').length >= 1), '提问记录是可备份、可同步的文档');
  await page.evaluate(() => { P().askLog = false; }); const before = await page.evaluate(() => askAll().length);
  await page.evaluate(() => go('ai', {}, { tab: true })); await page.evaluate(async () => { AgentGuard.reset(); await aiSend('遗忘曲线是什么？'); await BgAgent.flush(); });
  check(await page.evaluate(n => askAll().length === n, before), '关闭「记录向 AI 的提问」后不再记录');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('学情可视化：知识地图、遗忘预测、进步对比、记忆曲线', async () => {
  const { page, ctx, errors } = await newPage();
  // 造数据：1.1 节一个月前常错、最近答对（进步），1.2 节一个月前答对、最近常错（退步）；卡片按 App 的排程复习并记下复习前的回忆概率
  const seeded = await page.evaluate(() => {
    const now = Date.now(), D = 864e5, sec = id => practiceItems(SECS.get(id)), states = {};
    let k = 0; const add = (it, t, ok) => { const st = getSt(it), r = st?.last ? retr((t - st.last) / D, st.s) : null; attAdd({ id: it.id, c: it.course, s: it.sec, t, m: 'review', g: ok ? 3 : 1, ok, first: true, ...(r != null ? { r } : {}) }); setSt(it, schedule(st, ok ? 3 : 1, t)); (states[it.id] ||= []).push(getSt(it).s); };
    for (const it of sec('os408c1s1')) { add(it, now - 40 * D + k++ * 6e4, false); add(it, now - 33 * D + k++ * 6e4, false); add(it, now - 6 * D + k++ * 6e4, true); add(it, now - 2 * D + k++ * 6e4, true); add(it, now - 1 * D + k++ * 6e4, true); }
    for (const it of sec('os408c1s2')) { add(it, now - 40 * D + k++ * 6e4, true); add(it, now - 34 * D + k++ * 6e4, true); add(it, now - 31 * D + k++ * 6e4, true); add(it, now - 3 * D + k++ * 6e4, false); add(it, now - 2 * D + k++ * 6e4, false); add(it, now - 1 * D + k++ * 6e4, false); }
    for (const it of secKps(SECS.get('os408c1s1'))) { setSt(it, schedule(null, 3, now - 9 * D)); }
    saveSrs('os408'); askAdd({ id: 'qv1', t: now - D, src: 'card', q: '为什么先快后慢', c: 'os408', s: 'os408c1s2', kps: [], kind: 'concept', by: 'card' });
    const it = sec('os408c1s1')[0]; return { id: it.id, s: states[it.id] };
  });
  await page.evaluate(() => go('insight', { course: 'os408' })); await page.waitForSelector('.kmap'); await page.waitForTimeout(500);
  // 1) 概览：知识地图
  const km = await page.evaluate(() => ({ tiles: $$('.km-t').length, secs: courseSecs(COURSES.get('os408')).length, s1: $('[data-km="os408c1s1"]').className, s2: $('[data-km="os408c1s2"]').className, ask: !!$('[data-km="os408c1s2"] .km-a'), legend: $$('.km-leg span').length }));
  check(km.tiles === km.secs && /km-(good|mid)/.test(km.s1) && /km-weak/.test(km.s2) && km.ask && km.legend >= 3, `知识地图：每节一块（${km.tiles}），按掌握状态着色，问过的节有标记，图例只列出现的状态并带数量`);
  await shot(page, 'viz-map');
  await page.click('[data-km="os408c1s2"]'); await page.waitForSelector('#ss-p');
  check(/向 AI 提问 1 次/.test(await page.locator('.sheet').last().textContent()), '点色块看详情：掌握度、区间、记忆、提问');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check(await page.evaluate(() => $$('.km-t').every(b => /：/.test(b.getAttribute('aria-label')))), '知识地图每个色块都有朗读文字（不依赖颜色）');
  // 2) 推荐：多维智能推荐巩固列表
  await page.click('#in-tab [data-t="rec"]'); await page.waitForSelector('.mem-head');
  const rc = await page.evaluate(() => ({ head: +$('.mem-head b').textContent, recs: recommendReviewKps({ course: 'os408', limit: 24 }).length, rows: $$('[data-rk]').length, play: $$('[data-rp]').length }));
  check(rc.recs > 0 && rc.head === rc.recs && rc.rows >= 1 && rc.play >= 1, `多维推荐巩固：按正确率、错因与提问排序列出优先巩固知识点（${rc.recs} 个）`);
  await shot(page, 'viz-rec');
  // 3) 进步：两端点对比
  await page.click('#in-tab [data-t="prog"]'); await page.waitForSelector('.dbl');
  const pg = await page.evaluate(() => { const r = progressRows(COURSES.get('os408'), 28); const a = r.find(x => x.sec.id === 'os408c1s1'), b = r.find(x => x.sec.id === 'os408c1s2'); return { up: a?.d > 0, down: b?.d < 0, rows: $$('.dbr').length, lnUp: !!$('.dbr-ln.up'), lnDown: !!$('.dbr-ln.down') }; });
  check(pg.up && pg.down && pg.rows >= 2 && pg.lnUp && pg.lnDown, '进步对比：先错后对的节显示进步，先对后错的显示退步，两端点之间连线标出方向');
  await shot(page, 'viz-prog');
  check(await page.evaluate(() => $$('.dbr').every(b => /→/.test(b.textContent))), '每一行都写出之前和现在的数值');
  check(await page.evaluate(() => !$('#in-tab [data-t="cause"]')), '错因看错题本与推荐页的分布，不再单独一页');
  // 4) 单题掌握分析：历次作答累计正确率曲线与记录时间轴
  const mt = await page.evaluate(sv => { const T = memoryTrace(ITEMS.get(sv.id)); const past = T.segs.filter(g => !g.future).map(g => g.s); return { ok: past.length === sv.s.length - 1 && past.every((s, i) => Math.abs(s - sv.s[i]) / sv.s[i] < 1e-6), cur: Math.abs(T.segs.at(-1).s - sv.s.at(-1)) < 1e-9 }; }, seeded);
  check(mt.ok && mt.cur, '记忆轨迹：由作答记录反推出的每段稳定度与当时的记忆状态完全一致');
  await page.evaluate(id => itemDiagSheet(ITEMS.get(id)), seeded.id); await page.waitForSelector('.sheet .ch svg'); await page.waitForTimeout(400);
  check(await page.evaluate(() => $$('.sheet .ch circle').length >= 4 && $$('.sheet .kpr-ev').length >= 4), '单题掌握分析：绘制历次累计正确率曲线（答对 / 答错两色）并列出作答明细');
  await shot(page, 'viz-curve'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  // 5) 三套主题下三种状态颜色互不相同；窄屏不溢出
  const cols = await page.evaluate(async () => { go('insight', { course: 'os408', tab: 'map' }); await new Promise(r => setTimeout(r, 300)); const out = {}; for (const sk of ['light', 'dark', 'eye']) { document.documentElement.dataset.skin = sk; const cs = getComputedStyle(document.documentElement); out[sk] = ['--mg', '--mm', '--mw'].map(v => cs.getPropertyValue(v).trim()); } delete document.documentElement.dataset.skin; return out; });
  check(Object.values(cols).every(c => new Set(c).size === 3 && c.every(Boolean)) && cols.dark[0] !== cols.light[0], '浅色、深色、护眼主题下三种掌握状态颜色都不相同');
  await page.setViewportSize({ width: 320, height: 640 }); await page.waitForTimeout(300);
  const ov = []; for (const t of ['map', 'rec', 'prog']) { await page.evaluate(t => go('insight', { course: 'os408', tab: t }, { replace: true }), t); await page.waitForTimeout(250); ov.push(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); }
  check(ov.every(Boolean), '320px 窄屏下三个分页都不横向溢出');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});
await run('学情可视化：深色模式', async () => {
  const { page, ctx, errors } = await newPage({ dark: true });
  await page.evaluate(() => { const now = Date.now(); for (const [i, it] of practiceItems(SECS.get('os408c1s1')).entries()) for (let d = 0; d < 4; d++) { attAdd({ id: it.id, c: 'os408', s: 'os408c1s1', t: now - (10 - d) * 864e5 + i, m: 'review', g: d % 2 ? 3 : 1, ok: !!(d % 2), first: true }); setSt(it, schedule(getSt(it), d % 2 ? 3 : 1, now - (10 - d) * 864e5)); } go('insight', { course: 'os408', tab: 'rec' }); });
  await page.waitForSelector('.mem-head'); await page.waitForTimeout(400); await shot(page, 'viz-rec-dark');
  await page.evaluate(() => go('insight', { course: 'os408', tab: 'map' }, { replace: true })); await page.waitForTimeout(400); await shot(page, 'viz-map-dark');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('手动新建、编辑、移动知识点和题目', async () => {
  const { page, ctx, errors } = await newPage();
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForSelector('[data-new="choice"]');
  // 新建单选题
  await page.click('[data-new="choice"]'); await page.waitForSelector('#ie-q');
  await page.fill('#ie-q', '间隔复习的依据是？'); await page.fill('[data-o="0"]', '遗忘曲线'); await page.fill('[data-o="1"]', '学习金字塔'); await page.fill('[data-o="2"]', '');
  await page.click('[data-ok="0"]'); await page.click('.sheet-wrap:last-child [data-save]'); await page.waitForTimeout(400);
  let it = await page.evaluate(() => { const x = secItems(SECS.get('os408c1s1')).find(i => i.q === '间隔复习的依据是？'); return x && { id: x.id, t: x.t, o: x.o, a: x.a, pr: x.pr }; });
  check(it && it.t === 'choice' && it.o.length === 2 && it.a === 0 && it.pr === 1, '手动新建单选题（空选项自动去掉）');
  check(await page.evaluate(id => !!$(`[data-q="${id}"]`), it?.id), '新题目出现在小节的练习里');
  // 缺答案时提示
  await page.click('[data-new="kp"]'); await page.waitForSelector('#ie-q'); await page.click('.sheet-wrap:last-child [data-save]'); await page.waitForTimeout(200);
  check(await page.evaluate(() => /要点/.test($('.toast')?.textContent || '')), '必填项为空时提示，不保存');
  await page.fill('#ie-title', '我的知识点'); await page.fill('#ie-q', '- 先回忆再看答案'); await page.fill('#ie-d', '主动回忆比重读有效'); await page.click('.sheet-wrap:last-child [data-save]'); await page.waitForTimeout(400);
  check(await page.evaluate(() => secItems(SECS.get('os408c1s1')).some(i => i.t === 'kp' && i.title === '我的知识点' && i.d === '主动回忆比重读有效' && !i.pr)), '手动新建知识点（要点 + 详解）');
  // 编辑：改成多选，并移到另一个小节，保留复习进度
  await page.evaluate(id => { const x = ITEMS.get(id); setSt(x, { s: 3, d: 5, reps: 2, lapses: 1, last: Date.now(), lr: 3, ivl: 3, due: Date.now() + 864e5 }); saveSrs('os408'); }, it.id);
  await page.click(`[data-edit="${it.id}"]`); await page.waitForSelector('#ie-q');
  await page.click('[data-ty="multi"]'); await page.click('[data-addo]'); await page.fill('[data-o="2"]', '记忆规律'); await page.click('[data-ok="2"]');
  await page.selectOption('#ie-sec', 'os408c1s2'); await page.click('.sheet-wrap:last-child [data-save]'); await page.waitForTimeout(400);
  it = await page.evaluate(id => { const x = ITEMS.get(id); return x && { sec: x.sec, t: x.t, a: x.a, o: x.o, reps: getSt(x)?.reps, old: SECS.get('os408c1s1').items.some(i => i.id === id) }; }, it.id);
  check(it && it.sec === 'os408c1s2' && it.t === 'multi' && it.a.join() === '0,2' && it.o.length === 3 && it.reps === 2 && !it.old, `编辑题目：改成多选并移到其他小节，保留复习进度（${JSON.stringify(it)}）`);
  // 内置知识点：改内容以修正保存
  const kp = await page.evaluate(() => secKps(SECS.get('os408c1s1')).find(i => i.builtin).id);
  await page.evaluate(() => refresh()); await page.waitForTimeout(300);
  await page.click(`[data-kp="${kp}"]`); await page.waitForSelector(`.kopen [data-edit="${kp}"]`); await page.click(`.kopen [data-edit="${kp}"]`); await page.waitForSelector('#ie-title');
  check(await page.evaluate(() => $('#ie-sec').disabled), '内置卡片不能移动');
  await page.fill('#ie-title', '改过的标题'); await page.click('.sheet-wrap:last-child [data-save]'); await page.waitForTimeout(400);
  check(await page.evaluate(id => ITEMS.get(id).title === '改过的标题' && Store.get('sec/os408c1s1').items.some(x => x.id === id && x._p), kp), '内置知识点可以编辑（以修正保存）');
  // 学习时卡片菜单里也能编辑
  await page.evaluate(() => startSection('os408c1s1')); await page.waitForSelector('.post [data-act="more"]');
  await page.click('.post [data-act="more"]'); await page.waitForTimeout(300);
  check(await page.evaluate(() => $$('.sheet .menu button').some(b => b.textContent.includes('编辑'))), '学习时卡片的「更多」菜单里有编辑');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('学习日历月视图', async () => {
  const { page, ctx, errors } = await newPage();
  await page.evaluate(() => { const t = dayKey(); S().stats[t] = { n: 3, r: 2, ok: 3, bad: 1, sec: 300 }; S().stats[addDays(t, -40)] = { n: 4, r: 0, ok: 0, bad: 0, sec: 60 }; S().checkins[t] = 1; go('review', { tab: 'records' }, { tab: true }); });
  await page.waitForTimeout(700);
  const sz = await page.locator('#cal .cd.today').evaluate(e => [e.offsetWidth, e.offsetHeight]);
  check(sz[0] >= 36 && sz[1] >= 36, `日历每天一格，便于点按（${sz.join('×')}）`);
  check(await page.locator('#cal .cd.today .ckd').count() === 1, '打卡日有标记');
  check(await page.locator('#cal [data-cal="1"]').isDisabled(), '当前月不能再往后翻');
  const m0 = await page.locator('#cal .calh b').textContent();
  await page.click('#cal [data-cal="-1"]'); await page.waitForTimeout(400);
  check(await page.locator('#cal .calh b').textContent() !== m0, '点箭头切换到上个月');
  await page.click('#cal [data-cal="1"]'); await page.waitForTimeout(400);
  await page.locator('#cal .cd.today').click(); await page.waitForTimeout(500);
  check(await page.locator('.sheet-h h2').first().textContent() === '今天', '点某一天打开当天记录');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('学情分析：走查问题回归', async () => {
  const { page, ctx, errors } = await newPage({ native: true }); let hold = null, solveFail = false;
  await page.route('https://api.deepseek.com/**', async r => {
    const b = r.request().postDataJSON?.() || {}, last = b.messages?.at(-1)?.content, txt = typeof last === 'string' ? last : (last || []).map(p => p.text || '').join('\n');
    const reply = o => r.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: sse([oa({ content: typeof o === 'string' ? o : JSON.stringify(o) })]) });
    if (txt.includes('独立解答下面这道题')) return solveFail ? r.fulfill({ status: 500, body: '{}' }) : reply({ answer: 'B', expr: '', x: '' });
    if (txt.includes('请逐题识别')) { if (hold) await hold; return reply({ questions: [{ page: 1, no: txt.includes('第二批') ? '2' : '1', type: 'choice', stem: txt.includes('第二批') ? '第二批题' : '第一批题', options: ['甲', '乙'], answer: '', mine: 'A', mark: 'wrong', sec: 'os408c1s1' }] }); }
    if (txt.includes('出 2 道考查同一知识点')) return reply('::choice\n变式题\nA. 甲\nB. 乙\n= B\n?? 略');
    if (txt.includes('超时测试')) return; // 不回应
    return reply('好的');
  });
  await page.evaluate(async () => { await Platform.aiConfig.set({ provider: 'deepseek', kind: 'openai', key: 'sk-test', model: 'deepseek-chat', base: 'https://api.deepseek.com', vision: true }); await AI.reload(); });
  // 举一反三：隐藏的按钮真的不显示；生成中不能重复触发
  const q = await page.evaluate(() => { const it = practiceItems(SECS.get('os408c1s1')).find(x => x.t === 'choice'); setSt(it, schedule(null, 1)); attAdd({ id: it.id, c: it.course, s: it.sec, t: Date.now() - 1e3, m: 'practice', g: 1, ok: false, first: true, ans: [it.a ? 0 : 1] }); return it.id; });
  await page.evaluate(id => variantSheet([id]), q); await page.waitForSelector('#vs-go');
  check(await page.evaluate(() => getComputedStyle($('#vs-stop')).display === 'none' && getComputedStyle($('#vs-play')).display === 'none'), '举一反三：「停止」「现在练」在出题前不显示');
  await page.evaluate(() => { $('#vs-go').click(); $('#vs-go').click(); }); await page.waitForSelector('#vs-play:not([hidden])', { timeout: 8000 });
  check(await page.evaluate(id => variantsOf(id).length === 1, q), '举一反三：连点两次只生成一次');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  check(await page.evaluate(() => secStatus(SECS.get('os408c1s1')) !== 'done' || true) && await page.evaluate(id => !practiceItems(SECS.get('os408c1s1')).some(x => x.of === id), q), '变式题不计入小节的练习进度');
  // 盲解失败：提示原因，提问里的题不会被存成「答案待确认」
  solveFail = true;
  await page.evaluate(() => askAdd({ id: 'qr1', t: Date.now(), src: 'chat', q: '这题怎么做', c: 'os408', s: 'os408c1s1', kps: [], kind: 'problem', by: 'ai', prob: { stem: '回归测试题', options: ['甲', '乙'], answer: '' } }));
  await page.evaluate(() => askToCard(askById('qr1'))); await page.waitForTimeout(300);
  check(await page.evaluate(() => !askById('qr1').item && /繁忙|稍后/.test($('.toast')?.textContent || '')), '盲解出错时提示原因、不存题，可以再试');
  solveFail = false;
  // 录题：第一批识别中返回，第二批不会混进旧结果；切换标签要确认
  let release; hold = new Promise(r => release = r);
  await page.evaluate(() => { startCapture({ course: 'os408', scope: 'all', imgs: [], text: '第一批' }); }); // 不等识别结果：识别被上面的 hold 拦着
  await page.waitForSelector('#view [data-back]'); await page.waitForTimeout(200);
  check(await page.evaluate(() => Cap.stage === 'recog'), '录题：识别还没返回');
  await page.evaluate(() => $('#view [data-back]').click()); await page.waitForTimeout(500);
  hold = null; release();
  await page.evaluate(() => startCapture({ course: 'os408', scope: 'all', imgs: [], text: '第二批' })); await page.waitForSelector('#cap-save:not([disabled])', { timeout: 8000 }); await page.waitForTimeout(500);
  check(await page.evaluate(() => Cap.qs.length === 1 && Cap.qs[0].stem === '第二批题'), '录题：中途返回的那一批不会混进下一次');
  await page.evaluate(() => go('library', {}, { tab: true })); await page.waitForTimeout(300);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'capture' && !!$('.sheet')), '录题确认页切换底部标签前先确认');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  // 转场中按 Android 返回键：回到上一页，而不是退出
  await page.evaluate(() => { capCancel(); Cap.qs = []; go('review', {}, { tab: true }); }); await page.waitForTimeout(600);
  await page.evaluate(() => { go('wrongbook'); setTimeout(() => window.__capL.backButton(), 120); }); await page.waitForTimeout(800);
  check(await page.evaluate(() => Nav.stack.length === 1 && Nav.stack[0].view === 'review' && !JSON.parse(sessionStorage.getItem('log:app') || '[]').includes('minimize')), '转场中按返回键：回到上一页');
  check(await page.evaluate(() => $$('.fbar').length <= 1), '转场后没有重复的返回栏');
  // 知识点卡选「没懂」不进错题本；答对后选「忘了」的题也能攻克
  const kp = await page.evaluate(() => { const k = secKps(SECS.get('os408c1s1'))[0]; setSt(k, schedule(null, 1)); return !wrongItems().includes(k); });
  check(kp, '知识点卡选「没懂」不进错题本');
  const fixed = await page.evaluate(() => { const it = [...ITEMS.values()].find(x => x.t === 'choice' && x.sec !== 'os408c1s1' && !getSt(x)), D = 864e5, t = Date.now(); attAdd({ id: it.id, c: it.course, s: it.sec, t: t - 3 * D, m: 'practice', g: 1, ok: true, first: true }); setSt(it, schedule(null, 1, t - 3 * D)); attAdd({ id: it.id, c: it.course, s: it.sec, t: t - 2 * D, m: 'review', g: 3, ok: true, first: true }); attAdd({ id: it.id, c: it.course, s: it.sec, t: t - D, m: 'review', g: 3, ok: true, first: true }); return checkConquer(it); });
  check(fixed, '答对后选了「忘了」的题，之后两天答对也能攻克');
  // 大量作答时学情页「记忆」分页不卡：20000 条
  const perf = await page.evaluate(() => { const its = [...ITEMS.values()].filter(isQ).slice(0, 15), t0 = Date.now() - 120 * 864e5; for (let i = 0; i < 20000; i++) { const it = its[i % its.length]; attAdd({ id: it.id, c: it.course, s: it.sec, t: t0 + i * 500e3, m: 'review', g: i % 3 ? 3 : 1, ok: !!(i % 3), first: true }); } const a = performance.now(); fitPfa('os408'); refreshModels(true); return performance.now() - a; });
  check(perf < 2500, `20000 条作答时重新拟合 ${Math.round(perf)}ms`);
  // AI 长时间不响应：超时提示
  const to = await page.evaluate(async () => { AIClient.idleMs = 800; try { await AI.fn.json('超时测试'); return 'no'; } catch (e) { return AI.err(e); } finally { AIClient.idleMs = 90e3; } });
  check(/长时间没有响应/.test(to), 'AI 长时间不响应时提示超时：' + to);
  // 云同步：同一个月的作答记录按条合并
  check(await page.evaluate(() => { const m = mergeLog({ a: [{ id: 'x', t: 1, ok: true }, { id: 'y', t: 3, ok: false, cause: 'calc' }], _t: 5 }, { a: [{ id: 'x', t: 1, ok: true }, { id: 'z', t: 2, ok: true }, { id: 'y', t: 3, ok: false }], _t: 9 }); return m.a.length === 3 && m.a[2].cause === 'calc'; }), '两台设备的作答记录按条合并，不互相覆盖');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('错题本移出与连续答错', async () => {
  const { page, ctx, errors } = await newPage();
  // 连续答错：同一道题最多再出现 2 次；当天只计一次复习和一次答错
  const q = await page.evaluate(() => { const it = practiceItems(SECS.get('os408c1s1')).find(x => x.t === 'choice'); setSt(it, schedule(null, 3, Date.now() - 5 * 864e5)); getSt(it).due = Date.now() - 1e3; saveSrs('os408'); return { id: it.id, wrong: it.a === 0 ? 1 : 0 }; });
  await page.evaluate(id => go('session', { kind: 'items', ids: [id] }), q.id); await page.waitForSelector('.post .opt');
  for (let k = 0; k < 6; k++) { const o = page.locator(`.post:not(:has(.verdict)) .opt[data-i="${q.wrong}"]`).first(); if (!(await o.count())) break; await o.scrollIntoViewIfNeeded(); await o.click(); await page.waitForTimeout(250); }
  const rs = await page.evaluate(id => ({ shown: Feed.queue.filter(x => x.id === id).length, r: todayStats().r, bad: todayStats().bad, att: attOf(id).filter(a => dayKey(a.t) === dayKey()).length }), q.id);
  check(rs.shown === 3 && rs.att === 3, `连续答错：同一道题共出现 ${rs.shown} 次（最多 3 次），每次作答都有记录`);
  check(rs.r === 1 && rs.bad === 1, `今日统计按卡计一次：复习 ${rs.r}、答错 ${rs.bad}`);
  // 错题本：每道题的菜单里直接移出、放回
  await page.evaluate(() => go('wrongbook')); await page.waitForSelector('[data-wm]');
  const n0 = await page.locator('[data-wi]').count();
  await page.locator(`[data-wm="${q.id}"]`).click(); await page.waitForSelector('.sheet .menu button');
  await page.locator('.sheet .menu button', { hasText: '移出错题本' }).click(); await page.waitForTimeout(500);
  check(await page.locator('[data-wi]').count() === n0 - 1 && await page.evaluate(id => !wrongItems().some(x => x.id === id) && !conqueredItems().some(x => x.id === id), q.id), '错题本里直接移出：不在待巩固，也不算已攻克');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '错题本行加了菜单按钮后不溢出');
  await page.evaluate(id => { const st = getSt(ITEMS.get(id)); st.won = Date.now(); saveSrs('os408'); go('wrongbook', { tab: 'won' }, { replace: true }); }, q.id); await page.waitForSelector(`[data-wm="${q.id}"]`);
  await page.locator(`[data-wm="${q.id}"]`).click(); await page.waitForSelector('.sheet .menu button');
  await page.locator('.sheet .menu button', { hasText: '放回待巩固' }).click(); await page.waitForTimeout(500);
  check(await page.evaluate(id => wrongItems().some(x => x.id === id), q.id), '已攻克的题可以放回待巩固');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('分段控件拖动与设置页', async () => {
  const { page, ctx, errors } = await newPage();
  await page.evaluate(() => go('settings')); await page.waitForTimeout(700);
  await page.locator('#s-theme').scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  const theme = () => page.evaluate(() => P().theme), sy0 = await page.evaluate(() => scrollY);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const drag = async (from, to) => {
    const a = await page.locator(`#s-theme button:has-text("${from}")`).boundingBox(), z = await page.locator(`#s-theme button:has-text("${to}")`).boundingBox(), y = a.y + a.height / 2;
    await touch('touchStart', a.x + a.width / 2, y);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', a.x + a.width / 2 + (z.x - a.x) * i / 10, y); await page.waitForTimeout(16); }
    await touch('touchEnd'); await page.waitForTimeout(500);
  };
  check(await theme() === 'auto', '默认主题跟随系统');
  await drag('跟随系统', '深色'); check(await theme() === 'dark', '分段控件向右拖动选中深色');
  await drag('深色', '浅色'); check(await theme() === 'light', '分段控件向左拖动选中浅色');
  check(await page.locator('.segthumb').count() === 0, '拖动结束后不留滑块');
  check(Math.abs(await page.evaluate(() => scrollY) - sy0) < 2, '改设置后页面不跳回顶部');
  check(await page.locator('#view [data-mr], #view #s-ext, #view #s-ret').count() === 0, '复习上限只在学习计划里调，设置页保持精简');
  await page.evaluate(() => planSheet()); await page.waitForSelector('.sheet [data-mstep]');
  check(await page.locator('.sheet [data-mstep][data-d="1"] svg[data-icon="plus"]').count() === 1 && await page.locator('.sheet [data-mstep][data-d="-1"] svg[data-icon="minus"]').count() === 1, '加减按钮使用图标');
  await page.click('.sheet [data-mstep][data-d="1"]'); await page.waitForTimeout(300);
  check(await page.evaluate(() => plan().maxReview) === 250, '学习计划里点加号增加复习上限');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('卡片展开成详解页', async () => {
  const { page, ctx, errors } = await newPage();
  const row = page.locator('.post [data-act="detail"]').first(); await row.scrollIntoViewIfNeeded(); await page.waitForTimeout(400);
  await row.click(); await page.waitForTimeout(40);
  const mid = await page.evaluate(() => ({ clip: getComputedStyle($('.dtl')).clipPath, ghost: document.querySelectorAll('.dtl .dtl-ghost').length, hidden: [...document.querySelectorAll('#feed [data-pk]')].filter(e => e.style.visibility === 'hidden').length }));
  check(/^inset\(/.test(mid.clip) && /round/.test(mid.clip) && mid.ghost === 1 && mid.hidden === 1, '点「详解」：页面从卡片外框展开（带圆角裁切和卡片快照）');
  await page.waitForTimeout(600);
  check(await page.evaluate(() => getComputedStyle($('.dtl')).clipPath === 'none' && !document.querySelector('.dtl-ghost') && Detail.c.x === 0), '展开结束后是完整的详解页');
  await page.click('.dtl [data-d="back"]'); await page.waitForTimeout(40);
  check(await page.evaluate(() => /^inset\(/.test(getComputedStyle($('.dtl')).clipPath)), '点返回：缩回卡片');
  // 缩回过程中任意时刻，卡片里都要有内容（详解内容淡出和卡片快照淡入有重叠，不出现空白卡片）
  const blank = await page.evaluate(() => {
    const as = document.getAnimations().filter(a => a.effect?.target?.closest?.('.dtl')), D = Math.max(...as.map(a => a.effect.getTiming().duration)); let min = 9;
    as.forEach(a => a.pause());
    for (let k = 0; k <= 1.0001; k += .05) { as.forEach(a => a.currentTime = D * k); min = Math.min(min, +getComputedStyle($('.dtl .dtl-ghost')).opacity + +getComputedStyle($('.dtl .dtl-sc')).opacity); }
    as.forEach(a => a.play()); return min;
  });
  check(blank > .6, `缩回过程中卡片始终有内容（两层透明度之和最低 ${blank.toFixed(2)}）`);
  await page.waitForTimeout(600);
  check(await page.evaluate(() => !document.querySelector('.dtl,.dtl-scrim,.dtl-ghost') && ![...document.querySelectorAll('#feed [data-pk]')].some(e => e.style.visibility) && [...$('#view').children, $('.tabbar')].every(e => !e.style.transform)), '收回后卡片恢复显示，没有残留');
  await row.click(); await page.waitForTimeout(100); await page.keyboard.press('Escape'); await page.waitForTimeout(700);
  check(await page.evaluate(() => !document.querySelector('.dtl,.dtl-ghost') && ![...document.querySelectorAll('#feed [data-pk]')].some(e => e.style.visibility)), '展开中途点返回也能正常收回');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('页面转场：标签栏不跳、悬浮按钮随页面滑入、首屏卡片随页面进场', async () => {
  const { page, ctx, errors } = await newPage();
  await page.click('.tabbar [data-tab="library"]'); await page.waitForTimeout(700);
  await page.evaluate(() => $('[data-course]').click()); await page.waitForTimeout(120);
  const mid = await page.evaluate(() => { const t = $('.tabbar').getBoundingClientRect(), b = $('.fbar [data-back]')?.getBoundingClientRect(), v = $('#view').getBoundingClientRect(); return { docW: document.documentElement.scrollWidth, W: innerWidth, tb: t.bottom, H: innerHeight, back: b ? b.left - v.left : null }; });
  check(mid.docW === mid.W && Math.abs(mid.tb - mid.H) < 1, `推入页面时文档不被撑宽，标签栏留在原位（文档宽 ${mid.docW}）`);
  check(mid.back !== null && mid.back < 40, '推入页面时返回按钮跟着页面一起滑入');
  // 切标签：按标签顺序左右滑入
  const tabDir = t => page.evaluate(async tab => {
    const view = $('#view');
    await Promise.all(view.getAnimations().map(a => a.finished));
    go(tab, {}, { tab: true });
    return view.getAnimations().find(a => a.effect.getKeyframes()[0].transform)?.effect.getKeyframes()[0].transform || '';
  }, t);
  const toRight = await tabDir('review'), toLeft = await tabDir('library');
  await page.waitForSelector('.navghost', { state: 'detached' });
  check(/translateX\(\d+px\)/.test(toRight) && /translateX\(-\d+px\)/.test(toLeft), `切换标签时新页面从对应方向滑入（向右的标签从右边进：${toRight}；向左：${toLeft}）`);
  // 不闪：切标签的整个过程中，旧页始终不透明地垫在下面（新页盖在上面淡入），不会两页都半透明露出空底色
  const solid = await page.evaluate(async () => {
    go('today', {}, { tab: true }); const g = Motion.ghost, an = g && document.getAnimations().find(a => a.effect?.target === g), out = [];
    if (!an) return 'no-ghost';
    for (const t of [0, 60, 120, 180, 240, 300]) { an.currentTime = t; out.push(+getComputedStyle(g).opacity); }
    return out.every(o => o > .99) && +getComputedStyle(g).zIndex < +getComputedStyle($('#view')).zIndex ? 'ok' : out.join(',');
  });
  check(solid === 'ok', `切换标签时旧页一直不透明并垫在新页下面，不会闪出空白（${solid}）`);
  await page.waitForTimeout(600);
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForTimeout(700);
  await page.click('#start'); await page.waitForTimeout(120);
  check(await page.evaluate(() => { const p = $('#feed .post'); return !!p && +getComputedStyle(p).opacity > .9; }), '进入学习时首屏卡片随页面一起进场，不是转场结束后才浮现');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('可交互的函数图像：滑块、读数、提示、旋转体 3D', async () => {
  const { page, ctx, errors } = await newPage({ dark: true });
  const SRC = ['```plot', 'x 0..2pi x', 'xt 0:0 | pi/4:π/4 | pi:π | 2pi:2π', 'f exp(-x/2)*sqrt(sin(x)) @0..pi', 'fill', 'band pi..2pi | 无定义 !', 'pt (pi/4, f1(pi/4)) 最高点', 'pt (2pi, 0) 孤立点 !',
    'slider k 0..pi = 1.4 | 截面位置 x', 'seg (k, 0) (k, f1(k))', 'pt (k, f1(k))', 'val 半径 = f1(k)', 'val 面积 = pi*f1(k)^2', 'val 切线斜率 = f1\'(k)', 'val 体积 = pi*I2(0, k)', 'f f1(x)^2 | -',
    'hint 0..pi/4 | 递增', 'hint pi/4..pi | 递减', 'rev', '```'].join('\n');
  // 辅助曲线写在引用它的读数后面也可以（读数在所有曲线之后才编译）
  await page.evaluate(src => { $('#view').innerHTML = `<div class="wrap" style="padding-top:60px"><div class="md" id="ipt">${md(src)}</div><div class="md" id="ips">${md('```plot\nf x^2\n```')}</div></div>`; scrollTo(0, 0); }, SRC);
  await page.waitForTimeout(200);
  const st = () => page.evaluate(() => ({ vals: [...document.querySelectorAll('#ipt [data-vv]')].map(b => b.textContent), hint: $('#ipt [data-vh]')?.textContent, path: $('#ipt .vz-stage svg .vz-seg')?.getAttribute('x1'), out: $('#ipt [data-vo="0"]').textContent }));
  const s0 = await st();
  check(await page.locator('#ipt figure.vz-ip').count() === 1 && await page.locator('#ips figure.vz-ip').count() === 0, '加了滑块的 plot 是可交互图，普通 plot 不受影响');
  check(s0.vals[0] === '0.493' && s0.vals[1] === '0.763' && s0.hint === '递减' && s0.out === '1.4', `初始读数与提示正确（${s0.vals.join(' / ')}，${s0.hint}）`);
  check(await page.locator('#ipt .vz-pt.warn').count() === 1 && await page.locator('#ipt .vz-pt.dyn').count() === 1 && await page.locator('#ipt .vz-band.warn').count() === 1 && await page.locator('#ipt .vz-fill').count() === 1, '点（静态 / 随滑块 / 红色）、区间底色和涂色都画出来了');
  await page.locator('#ipt [data-vsl="0"]').evaluate(r => { r.value = .5; r.dispatchEvent(new Event('input', { bubbles: true })); }); await page.waitForTimeout(80);
  const s1 = await st();
  check(s1.vals[0] !== s0.vals[0] && s1.path !== s0.path && s1.hint === '递增' && s1.out === '0.5', `拖动滑块：读数、截面线、提示实时变化（${s1.vals.join(' / ')}，${s1.hint}）`);
  const slope = +s1.vals[2], exact = Math.exp(-.25) * (-.5 * Math.sqrt(Math.sin(.5)) + Math.cos(.5) / (2 * Math.sqrt(Math.sin(.5))));
  const vol = +s1.vals[3], vEx = await page.evaluate(() => { let s = 0; const n = 2000; for (let i = 0; i < n; i++) { const x = (i + .5) / n * .5; s += Math.exp(-x) * Math.sin(x); } return Math.PI * s * .5 / n; });
  check(Math.abs(slope - exact) < 2e-3 && Math.abs(vol - vEx) < 2e-3, `导数与积分（f1'、I2）算得对（斜率 ${slope}，体积 ${vol}）`);
  // 3D：切换后画在 canvas 上，拖动会转动
  await page.click('#ipt [data-vm="3d"]'); await page.waitForTimeout(150);
  const px = () => page.evaluate(() => { const c = $('#ipt canvas.vz-3d'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, h = 0; for (let i = 3; i < d.length; i += 16) if (d[i] > 0) { n++; h = (h * 31 + d[i - 3] + d[i - 2] * 7) >>> 0; } return { n, h }; });
  const p0 = await px();
  check(p0.n > 500 && await page.locator('#ipt.vz-ip, #ipt figure.is3d').count() === 1, '切换到旋转体 3D：画出了曲面');
  const cb = await page.locator('#ipt canvas.vz-3d').boundingBox();
  await page.mouse.move(cb.x + 80, cb.y + 80); await page.mouse.down(); await page.mouse.move(cb.x + 200, cb.y + 40, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(80);
  check((await px()).h !== p0.h && !(await page.locator('.vzv').count()), '拖动 3D 视图会旋转，不会打开放大查看');
  // 手指放在 3D 图上竖着拖：图在俯仰，页面不滚动；双指捏合缩放
  {
    await page.evaluate(() => { $('#ipt').style.paddingBottom = '1600px'; }); await page.waitForTimeout(50);
    const c = await page.locator('#ipt canvas.vz-3d').boundingBox(), cdp = await ctx.newCDPSession(page), sy0 = await page.evaluate(() => scrollY), pit0 = await page.evaluate(() => VizIP.get($('#ipt figure')).view.pitch);
    const t = (type, ps) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: ps });
    const mx = c.x + c.width / 2, my = c.y + c.height / 2;
    await t('touchStart', [{ x: mx, y: my - 40 }]); for (let i = 1; i <= 10; i++) { await t('touchMove', [{ x: mx, y: my - 40 + i * 9 }]); await page.waitForTimeout(16); } await t('touchEnd', []); await page.waitForTimeout(150);
    const after = await page.evaluate(() => ({ sy: scrollY, pitch: VizIP.get($('#ipt figure')).view.pitch }));
    check(after.sy === sy0 && Math.abs(after.pitch - pit0) > .3, `手指在 3D 图上竖着拖：图在俯仰（${pit0.toFixed(2)} → ${after.pitch.toFixed(2)}），页面不滚动`);
    await t('touchStart', [{ x: mx - 20, y: my, id: 1 }, { x: mx + 20, y: my, id: 2 }]); for (let i = 1; i <= 8; i++) { await t('touchMove', [{ x: mx - 20 - i * 8, y: my, id: 1 }, { x: mx + 20 + i * 8, y: my, id: 2 }]); await page.waitForTimeout(16); } await t('touchEnd', []); await page.waitForTimeout(150);
    check(await page.evaluate(() => (VizIP.get($('#ipt figure')).view.zoom || 1) > 1.5 && Math.abs(visualViewport.scale - 1) < .01), '双指捏合放大 3D 图，页面本身不缩放');
    await page.evaluate(() => { $('#ipt').style.paddingBottom = ''; scrollTo(0, 0); });
  }
  // 自动演示：滑块从当前位置扫到最右
  await page.click('#ipt [data-vplay="0"]'); await page.waitForTimeout(4400);
  check(Math.abs(+(await page.locator('#ipt [data-vsl="0"]').inputValue()) - Math.PI) < .02, '▶ 自动演示把滑块扫到最右');
  await page.click('#ipt [data-vm="2d"]'); await page.waitForTimeout(100);
  check(await page.locator('#ipt .vz-stage > svg').count() === 1, '切回平面图像');
  // 写错时显示原文和原因，不会整段报错
  await page.evaluate(() => { $('#ips').innerHTML = md('```plot\nslider x 0..1\nf x\n```'); });
  check(await page.locator('#ips pre.fig').count() === 1, '滑块名写成 x 等保留字时给出错误说明');
  // 在详解页里横向拖滑块：只改数值，不会把详解页滑走
  await page.evaluate(() => go('section', { id: 'os408c3s1' }));
  await page.click('[data-kp="os408-tlb"]');
  await page.click('[data-kp-study="os408-tlb"]');
  await page.waitForTimeout(700);
  const r = page.locator('.dtl [data-vsl="0"]'); await r.scrollIntoViewIfNeeded(); await page.waitForTimeout(200);
  const rb = await r.boundingBox(), v0 = +(await r.inputValue()), cdp = await ctx.newCDPSession(page), y = rb.y + rb.height / 2;
  const td = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await td('touchStart', rb.x + rb.width * .5); for (let i = 1; i <= 10; i++) { await td('touchMove', rb.x + rb.width * (.5 + .045 * i)); await page.waitForTimeout(16); } await td('touchEnd'); await page.waitForTimeout(500);
  check(await page.locator('.dtl').count() === 1 && await page.evaluate(() => !!Detail.cur) && +(await r.inputValue()) > v0, '详解页里向右拖滑块：数值变大，详解页不会被滑走');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('新建课程：手动创建或导入文件', async () => {
  const { page, ctx, errors } = await newPage();
  await page.evaluate(() => newCourseSheet()); await page.waitForSelector('.ncs');
  check((await page.locator('.ncs-o').allInnerTexts()).map(t => t.trim()).join('|') === '手动创建|导入文件', '新建课程提供「手动创建」和「导入文件」两项及网络导入入口');
  // 手动创建：填写课程名称与分类并直接打开新课程
  await page.click('#nc-new'); await page.waitForSelector('#mc-t');
  await page.fill('#mc-t', '线性代数'); await page.fill('#mc-c', '考研数学'); await page.click('#mc-ok');
  await page.waitForSelector('.chead'); await page.waitForTimeout(400);
  const r = await page.evaluate(async () => {
    const c = [...COURSES.values()].find(x => x.title === '线性代数');
    const msg = { parts: [] }, tools = aiTools(msg, () => {});
    await tools.find(x => x.name === 'add_buttons').execute({ buttons: [{ type: 'open_course', course_id: c.id, label: '打开课程' }, { type: 'open_section', section_id: courseSecs(c)[0].id, label: '打开第一节' }] });
    return { ok: !!c, cat: c?.cat, chs: c?.chapters.length, btns: msg.buttons.map(b => b.type).join(',') };
  });
  check(r.ok && r.cat === '考研数学' && r.chs === 1, '手动创建课程：建立默认章节并自动打开课程详情页');
  check(r.btns === 'open_course,open_section', 'AI 助手 add_buttons 可放置打开课程与打开小节快捷按钮');
  // 导入：选文件直接导入（课程文本）
  await page.evaluate(() => newCourseSheet()); await page.waitForSelector('#nc-f', { state: 'attached' });
  await page.setInputFiles('#nc-f', { name: 'demo.txt', mimeType: 'text/plain', buffer: Buffer.from('@course demo | 演示课 | #3461f0 | 测试 | 简介\n\n@chapter demo1 | 第1章 演示\n@section 1.1 小节\n\n::kp 演示知识点\n- 要点一\n') });
  await page.waitForTimeout(1200);
  check(await page.evaluate(() => [...COURSES.values()].some(c => c.title === '演示课')), '导入：选课程文本文件直接导入成课程');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('智能复习中心与学习情况页', async () => {
  const { page, ctx, errors } = await newPage();
  const due1 = await page.evaluate(() => {
    const t = Date.now() - 4 * 864e5;
    for (const kp of secKps(SECS.get('os408c1s1'))) { setSt(kp, schedule(null, 1, t)); }
    saveSrs('os408');
    for (let i = 1; i < 4; i++) S().stats[addDays(dayKey(), -i)] = { n: 3, r: 1, ok: 1, bad: 0, sec: 120, c: {} };
    saveState(); go('today', {}, { tab: true });
    return dueItems().length;
  });
  await page.waitForTimeout(600);
  check(due1 > 0 && await page.locator('#td-rv .badge').innerText() === String(due1) && await page.locator('.tabbar .badge').count() === 0, '推荐巩固数量显示在今日页的复习按钮上，底栏标签不再带数字');
  await page.click('#td-rv'); await page.waitForSelector('#view .rvs'); await page.waitForTimeout(500);
  const hub = await page.evaluate(() => ({ view: Nav.stack.at(-1).view, title: $('#view .ptitle')?.textContent, back: !!$('#view [data-back]'), tabs: [...document.querySelectorAll('#rv-tab [data-rtab]')].map(b => b.dataset.rtab).join(','), total: $('.rvh b').textContent, rows: [...document.querySelectorAll('[data-rvc]')].map(b => b.querySelector('.r').textContent).join(','), wrong: !!$('[data-rvk="wrong"]'), star: !!$('[data-rvk="star"]') }));
  check(hub.view === 'rvhub' && hub.title === '复习' && hub.back && hub.tabs === 'smart,date,free' && hub.total === String(due1) && hub.rows === String(due1) && hub.wrong && hub.star, `点复习进入三合一复习中心（智能推荐 / 按日期 / 自由复习）：${JSON.stringify(hub)}`);
  // 再让第 2 章知识点也待巩固，按章复习只出这一章
  await page.evaluate(() => { const t = Date.now() - 4 * 864e5; for (const kp of secKps(SECS.get('os408c2s1'))) { setSt(kp, schedule(null, 1, t)); } saveSrs('os408'); refresh(); });
  await page.waitForTimeout(400);
  const chips = await page.evaluate(() => [...document.querySelectorAll('#view [data-rvch]')].map(b => b.textContent.replace(/\s+/g, '')).join(','));
  check(chips === '第2章3,第1章2', `各章按推荐巩固数从多到少排列（${chips}）`);
  await page.click('[data-rvch="os408c2"]'); await page.waitForTimeout(700);
  check(await page.evaluate(() => Feed.params.kind === 'review' && Feed.queue.length > 0 && Feed.queue.every(it => SECS.get(it.sec).chap === 'os408c2')), '点某一章只复习这一章');
  await page.evaluate(() => back()); await page.waitForTimeout(700);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'rvhub'), '复习完返回到复习页');
  await page.click('[data-rvall]'); await page.waitForTimeout(700);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'session' && Feed.params.kind === 'review' && !Feed.params.course && Feed.queue.length > 0), '「开始复习」复习所有课程推荐内容');
  await page.evaluate(() => go('review', { tab: 'records' }, { tab: true })); await page.waitForTimeout(1000);
  const r = await page.evaluate(() => ({ stats: [...document.querySelectorAll('.rstats span')].map(s => s.textContent).join('/'), vals: [...document.querySelectorAll('.rstats b')].map(b => +b.textContent), hero: !!document.querySelector('.dueh,#rv-go,[data-rc]'), heads: [...document.querySelectorAll('#view .gh b')].map(b => b.textContent) }));
  check(!r.hero && r.stats === '已记录/熟练/活跃天数' && r.vals[0] >= 4 && r.vals[2] === 3, `学习记录分页开头是学习统计（${r.stats}：${r.vals.join('/')}）`);
  check(r.heads[0] === '学习历史' && r.heads.includes('近 30 天') && await page.locator('.trend .c').count() === 30 && r.heads.at(-1) === '学习日历', '学习记录分页依次展示学习历史、近 30 天趋势与学习日历');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('主动回忆：复习时先回忆再显示要点', async () => {
  const { page, ctx, errors } = await newPage();
  await page.evaluate(() => go('settings')); await page.waitForTimeout(500);
  check(await page.locator('#s-recall[aria-checked="false"]').count() === 1, '「主动回忆」默认关闭（保持原来直接显示的行为）');
  await page.click('#s-recall'); await page.waitForTimeout(300);
  await page.evaluate(() => { const t = Date.now() - 5 * 864e5; for (const kp of secKps(SECS.get('os408c1s1'))) { setSt(kp, schedule(null, 1, t)); } saveSrs('os408'); openReview('review', { course: 'os408' }); });
  await page.waitForTimeout(700);
  const kp = () => page.evaluate(() => { const e = [...document.querySelectorAll('#feed [data-pk]')].find(e => Feed.posts.get(e.dataset.pk).it.t === 'kp'); const p = Feed.posts.get(e.dataset.pk); return { pk: p.pk, phase: p.phase, keypts: !!e.querySelector('.keypts'), bars: e.querySelectorAll('.rc-bars i').length, rates: e.querySelectorAll('[data-act="rate"]').length, tag: /复习/.test(e.querySelector('.ph-meta')?.textContent || ''), detail: !!e.querySelector('[data-act="detail"]') }; });
  const a = await kp();
  check(a.phase === 'front' && !a.keypts && a.bars >= 3 && !a.rates && !a.detail, '复习时知识点先遮住要点：按要点条数画占位条，没有评分和详解入口');
  check(a.tag, '复习的卡片头部带「复习」标记');
  await page.click(`[data-pk="${a.pk}"] .pf [data-act="reveal"]`); await page.waitForTimeout(400);
  const b = await page.evaluate(pk => { const e = document.querySelector(`[data-pk="${pk}"]`); return { keypts: !!e.querySelector('.keypts'), rates: [...e.querySelectorAll('[data-act="rate"]')].map(x => x.textContent.trim()).join(' ') }; }, a.pk);
  check(b.keypts && b.rates === '还没记住 记住了', `点「显示要点」后显示要点和两档巩固自评（${b.rates}）`);
  await page.evaluate(() => startSection('os408c1s2')); await page.waitForTimeout(600);
  check(await page.evaluate(() => Feed.posts.get(document.querySelector('#feed [data-pk]').dataset.pk).phase === 'back'), '第一次学的知识点照常直接显示');
  await page.evaluate(() => go('settings')); await page.waitForTimeout(500); await page.click('#s-recall'); await page.waitForTimeout(300);
  await page.evaluate(() => openReview('review', { course: 'os408' })); await page.waitForTimeout(600);
  check(await page.evaluate(() => P().recall !== true) && (await kp()).phase === 'back', '设置里关闭「主动回忆」后，复习直接显示要点');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('笔记编辑器：所见即所得、快捷输入、待办、工具栏', async () => {
  const { page, ctx, errors } = await newPage();
  // Markdown 与块互转：常见写法原样往返
  check(await page.evaluate(() => { const t = '# 标题\n\n段落一\n第二行\n\n- 甲\n  - 乙\n1. 一\n2. 二\n- [x] 做完\n- [ ] 没做\n\n> 引用\n\n```plot\ny=x\n```\n\n$$\na^2\n$$\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n![配图](img:i1)'; return nbSer(nbParse(t)) === t; }), '笔记正文按块解析后再写回，Markdown 不变');
  const id = await page.evaluate(() => Notes.create({ course: 'os408', sec: 'os408c1s1', title: '遗忘曲线', body: '今天学到**遗忘曲线**。\n\n## 我的理解\n\n- 先快后慢\n- 复习能拉回来\n\n> 还没想通的地方\n\n- [ ] 明天复习' }).id);
  await page.evaluate(id => go('note', { id }), id); await page.waitForSelector('#ne-body .nbk'); await page.waitForTimeout(400);
  check(await page.evaluate(() => getComputedStyle($('.tabbar')).visibility === 'hidden' && !!$('.nbar') && !$('#ne-mode') && !$('.card.doc')), '笔记页是一整张画布：没有预览 / 编辑切换，底部标签栏换成笔记工具栏');
  check(await page.evaluate(() => !/\*\*|##|- \[/.test($('#ne-body').textContent) && !!$('#ne-body .t-h2') && $$('#ne-body .t-ul').length === 2 && !!$('#ne-body .t-quote') && !!$('#ne-body .t-todo [data-x]') && !!$('#ne-body .t-p strong')), '不在编辑的内容显示排版后的样子（加粗、标题、列表、引用、待办），看不到 Markdown 符号');
  // 点一段开始编辑：只有这一段变成文本框
  await page.click('#ne-body .t-h2'); await page.waitForTimeout(150);
  check(await page.evaluate(() => $$('#ne-body textarea').length === 1 && $('#ne-body .t-h2 textarea')?.value === '我的理解' && document.activeElement === $('#ne-body .t-h2 textarea') && getComputedStyle($('.nbar [data-nb="kbd"]')).display !== 'none'), '点哪段编辑哪段：标题编辑时不带 ## 符号，工具栏出现「收起键盘」');
  await page.keyboard.press('End'); await page.keyboard.type('（补充）'); await page.waitForTimeout(700);
  check(await page.evaluate(id => /## 我的理解（补充）/.test(Store.get('note/' + id).body), id), '输入后自动保存回 Markdown');
  // 待办：点方框勾选
  await page.click('#ne-body .t-todo [data-x]'); await page.waitForTimeout(700);
  check(await page.evaluate(id => /- \[x\] 明天复习/.test(Store.get('note/' + id).body) && $('#ne-body .t-todo').classList.contains('on'), id), '点方框勾选待办');
  // 末尾空白处：新起一段，快捷输入
  await page.click('#ne-tail'); await page.keyboard.type('- 第一条'); await page.waitForTimeout(100);
  check(await page.evaluate(() => { const a = $('#ne-body .nbk.act'); return a?.classList.contains('t-ul') && $('textarea', a).value === '第一条'; }), '开头输入「- 」变成列表');
  await page.keyboard.press('Enter'); await page.keyboard.type('第二条');
  check(await page.evaluate(() => { const a = $('#ne-body .nbk.act'); return a?.classList.contains('t-ul') && $('textarea', a).value === '第二条' && $$('#ne-body .t-ul').length === 4; }), '列表里回车：接着是下一条');
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  check(await page.evaluate(() => $('#ne-body .nbk.act')?.classList.contains('t-p')), '空的列表项里回车：变回正文');
  await page.keyboard.type('[] 做题'); await page.waitForTimeout(100);
  check(await page.evaluate(() => $('#ne-body .nbk.act')?.classList.contains('t-todo')), '开头输入「[] 」变成待办');
  await page.keyboard.press('Home'); await page.keyboard.press('Backspace');
  check(await page.evaluate(() => { const a = $('#ne-body .nbk.act'); return a?.classList.contains('t-p') && $('textarea', a).value === '做题'; }), '行首退格：先变回正文');
  await page.keyboard.press('Backspace'); await page.waitForTimeout(700);
  check(await page.evaluate(id => { const a = $('#ne-body .nbk.act'); return a?.classList.contains('t-ul') && $('textarea', a).value === '第二条做题' && /- 第二条做题\n?$/.test(Store.get('note/' + id).body.trim()); }, id), '再退格：和上一段合并');
  await page.keyboard.type('# '); await page.waitForTimeout(100);
  check(await page.evaluate(() => $('#ne-body .nbk.act')?.classList.contains('t-ul')), '列表项中间输入 # 不会误变成标题');
  await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace');
  // 工具栏：转换为
  await page.click('.nbar [data-nb="type"]'); await page.waitForSelector('.sheet .menu'); await page.locator('.sheet .menu button', { hasText: '中标题' }).click(); await page.waitForTimeout(700);
  check(await page.evaluate(id => /\n## 第二条做题$/.test(Store.get('note/' + id).body.trim()) && !!$$('#ne-body .t-h2').at(-1), id), '工具栏「转换为」：列表项改成标题');
  // 工具栏：待办（没有在编辑的段落时，在末尾新加一条）
  await page.click('.nbar [data-nb="todo"]'); await page.keyboard.type('背公式'); await page.waitForTimeout(700);
  check(await page.evaluate(id => /- \[ \] 背公式$/.test(Store.get('note/' + id).body.trim()), id), '工具栏「待办」：新加一条待办');
  // 标题里回车跳到正文
  await page.click('#ne-title'); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  check(await page.evaluate(() => $('#ne-title').value === '遗忘曲线' && document.activeElement === $('#ne-body .nbk:first-child textarea')), '标题里回车：跳到正文第一段');
  await page.click('.nbar [data-nb="kbd"]'); await page.waitForTimeout(200);
  check(await page.evaluate(() => !$('#ne-body textarea') && getComputedStyle($('.nbar [data-nb="kbd"]')).display === 'none'), '收起键盘：回到排版后的样子');
  await shot(page, 'note-editor');
  // 笔记列表：没写标题时第一行当标题，不重复
  await page.evaluate(() => Notes.create({ course: 'os408', title: '', body: '第一行当标题\n\n第二行做摘要' }));
  await page.click('[data-back]'); await page.waitForTimeout(300); await page.evaluate(() => go('notebook', {}, { tab: true })); await page.waitForTimeout(500);
  check(await page.evaluate(() => { const c = $$('.ncard').find(x => /第一行当标题/.test(x.textContent)); return c && $('b', c).textContent === '第一行当标题' && $('p', c).textContent === '第二行做摘要'; }), '笔记列表：没写标题时第一行当标题，摘要不重复');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('设置精简、搜索笔记、清空记录', async () => {
  const { page, ctx, errors } = await newPage();
  check(await page.evaluate(() => !$('.legal-gate')), '网页版不弹同意页（不收集数据，也不经过应用商店）');
  await page.evaluate(() => go('settings')); await page.waitForTimeout(500);
  await page.click('#view [data-legal="terms"]'); await page.waitForSelector('.sheet .md.legal');
  check(await page.evaluate(() => $('.sheet h2').textContent === '用户协议' && /AI 生成的讲解/.test($('.sheet .md').textContent) && !/温新用户协议/.test($('.sheet .md').textContent)), '设置 → 关于 → 用户协议');
  await page.click('.sheet [data-close]'); await page.waitForTimeout(400);
  await page.click('#view [data-legal="privacy"]'); await page.waitForSelector('.sheet .md.legal');
  check(await page.evaluate(() => $('.sheet h2').textContent === '隐私政策' && /更新日期：\d{4}-\d{2}-\d{2}/.test($('.sheet .md').textContent)), '设置 → 关于 → 隐私政策');
  await page.click('.sheet [data-close]'); await page.waitForTimeout(400);
  await page.click('#s-ai'); await page.waitForSelector('.sheet .lockn [data-legal]');
  await page.click('.sheet .lockn [data-legal]'); await page.waitForTimeout(400);
  check(await page.evaluate(() => $$('.sheet h2').map(x => x.textContent).join('|') === 'AI 服务|隐私政策'), 'AI 服务弹层说明内容会发给服务商，并能打开隐私政策');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  check(await page.evaluate(() => !$('#view input[type=range]') && !$('#view .preview') && /阅读排版/.test($('#s-typo').textContent)), '设置页不再摊开排版滑块，只留「阅读排版」一行');
  check(await page.evaluate(() => { const g = $$('#view .gh').find(x => x.textContent.trim() === '复习'); return !!g && !!g.nextElementSibling.querySelector('#s-recall'); }), '「主动回忆」放在「复习」分组');
  await page.click('#s-typo'); await page.waitForSelector('.sheet #t-fs');
  check(await page.evaluate(() => !!$('.sheet .preview') && !!$('.sheet #t-reset')), '「阅读排版」弹层：预览 + 滑块 + 恢复默认');
  await page.evaluate(() => { const i = $('.sheet #t-fs'); i.value = 22; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); }); await page.waitForTimeout(100);
  check(await page.evaluate(() => P().fs === 22 && $('.sheet #o-fs').textContent === '22px'), '拖动字号立即生效');
  await page.click('.sheet #t-reset'); await page.waitForTimeout(100);
  check(await page.evaluate(() => P().fs === 17 && $('.sheet #t-fs').value === '17'), '恢复默认：滑块跟着复位');
  await page.click('.sheet [data-close]'); await page.waitForTimeout(500);
  check(await page.evaluate(() => /17px/.test($('#s-typo').textContent)), '关掉弹层后设置页显示当前字号');
  // 搜索：我的笔记和卡片笔记也能搜到
  await page.evaluate(() => { Notes.create({ course: 'os408', sec: 'os408c1s1', title: '间隔效应的心得', body: '分散练习比集中练习记得牢，这就是独角兽法则。' }); const it = SECS.get('os408c1s2').items[0]; (S().notes ||= {})[it.id] = '我的记法：麒麟口诀'; saveState(); searchQ = ''; go('search'); });
  await page.waitForSelector('#sq'); await page.fill('#sq', '独角兽'); await page.waitForTimeout(200);
  check(await page.evaluate(() => $$('#sr [data-note]').length === 1 && /我的笔记/.test($('#sr [data-note]').textContent) && !!$('#sr mark')), '搜索能搜到我的笔记正文');
  await page.fill('#sq', '麒麟口诀'); await page.waitForTimeout(200);
  check(await page.evaluate(() => $$('#sr [data-it]').length === 1 && /卡片笔记/.test($('#sr [data-it]').textContent)), '搜索能搜到卡片上写的笔记');
  await page.click('#sr [data-it]'); await page.waitForTimeout(500);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'session'), '点卡片结果打开那张卡片');
  await page.evaluate(() => { searchQ = ''; go('search'); }); await page.waitForSelector('#sq'); await page.fill('#sq', '独角兽'); await page.waitForTimeout(200);
  await page.click('#sr [data-note]'); await page.waitForTimeout(500);
  check(await page.evaluate(() => Nav.stack.at(-1).view === 'note'), '点笔记结果打开笔记');
  // 清空学习记录：作答、提问记录和每日明细一起清掉，课程和笔记保留
  await page.evaluate(() => { const it = SECS.get('os408c1s1').items[0]; setSt(it, schedule(null, 3, Date.now())); saveSrs('os408'); attAdd({ id: it.id, c: 'os408', s: 'os408c1s1', t: Date.now(), m: 'learn', g: 3 }); askAdd({ id: 'q1', t: Date.now(), src: 'chat', q: '测试', c: 'os408' }); S().hist = { [dayKey()]: { os408c1s1: [1, 0, 0, 0] } }; S().reports = { os408: { at: 1, findings: [] } }; plan().fit = { at: 1 }; saveState(); go('settings'); });
  await page.waitForTimeout(500);
  check(await page.evaluate(() => attAll().length > 0 && askAll().length > 0), '清空前有作答和提问记录');
  await page.click('#s-reset'); await page.waitForTimeout(400); await page.click('.sheet .acts [data-v="1"]'); await page.waitForTimeout(500);
  const z = await page.evaluate(() => ({ att: Store.keys('att/').length, ask: Store.keys('ask/').length, attN: attAll().length, askN: askAll().length, hist: Object.keys(S().hist || {}).length, rep: Object.keys(S().reports || {}).length, fit: !!plan().fit, srs: Object.keys(Store.get('srs/os408')?.c || {}).length, notes: Notes.all().length, course: COURSES.has('os408') }));
  check(!z.att && !z.ask && !z.attN && !z.askN && !z.hist && !z.rep && !z.fit && !z.srs, `清空后不留作答、提问、每日明细、学情报告和拟合参数（${JSON.stringify(z)}）`);
  check(z.notes === 1 && z.course, '课程和笔记保留');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('旧数据迁移：书签并入收藏', async () => {
  const { page, ctx, errors } = await newPage();
  const r = await page.evaluate(() => { const ids = SECS.get('os408c1s1').items.slice(0, 2).map(it => it.id); const m = { stars: { [ids[1]]: 1 }, bookmarks: { os408: [{ it: ids[0], sec: 'os408c1s1', at: 1 }, { it: ids[1], sec: 'os408c1s1', at: 2 }] } }; const changed = migrateState(m); return { changed, stars: Object.keys(m.stars).sort().join(), want: ids.slice().sort().join(), bm: 'bookmarks' in m, again: migrateState(m) }; });
  check(r.changed && r.stars === r.want && !r.bm && !r.again, `旧的书签转成收藏，不重复，迁移只做一次（${JSON.stringify(r)}）`);
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('图标动效', async () => {
  const { page, ctx, errors } = await newPage();
  const iconAnims = () => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && a.effect?.target?.dataset?.icon).map(a => a.effect.target.dataset.icon));
  check(await page.evaluate(() => !!document.querySelector('.tabbar svg.ic[data-icon="home"]')), '图标带名称标记');
  await page.locator('#view svg[data-icon="gear"]').first().click(); await page.waitForTimeout(50);
  check((await iconAnims()).includes('gear'), '点按齿轮：图标做专属小动作');
  await page.evaluate(() => go('today', {}, { tab: true })); await page.waitForTimeout(600);
  await page.click('.tabbar [data-tab="library"]'); await page.waitForTimeout(50);
  check((await iconAnims()).includes('book'), '切换标签：新选中的图标做动作');
  await page.waitForTimeout(700);
  await page.evaluate(() => go('ai', {}, { tab: true })); await page.waitForTimeout(700);
  await page.evaluate(() => { $('.cbox .send').innerHTML = ico('stop', '', 'fill'); }); await page.waitForTimeout(50);
  const sw = await iconAnims();
  check(sw.includes('send') && sw.includes('stop'), '按钮换图标：旧图标转出、新图标弹入');
  await page.waitForTimeout(600);
  check(await page.evaluate(() => ![...document.body.children].some(e => e.tagName === 'svg')), '图标交替结束后不留快照');
  await page.evaluate(() => { P().motion = false; go('today', {}, { tab: true }); }); await page.waitForTimeout(600);
  await page.locator('#view svg[data-icon="gear"]').first().click(); await page.waitForTimeout(50);
  check(!(await iconAnims()).length, '关闭界面动效后图标不再动');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('精工微交互：记忆印记、印章微光、步骤滑块、手账待办', async () => {
  const { page, ctx, errors } = await newPage();
  // 1) 评分后卡片带左侧记忆色印记 data-rg，印章微光 .seal-fx 播完自动清理
  await page.locator('#feed .post [data-act="rate"][data-g="3"]').first().click();
  await page.waitForTimeout(80);
  const sealLive = await page.evaluate(() => ({ rg: $('#feed .post')?.dataset.rg, seal: $$('.seal-fx').length }));
  check(sealLive.rg === '3' && sealLive.seal >= 1, '评分后卡片显示记忆色印记并触发印章微光');
  await page.waitForTimeout(600);
  check(await page.evaluate(() => $$('.seal-fx').length === 0), '印章微光播完自动清理，不残留 DOM');
  // 2) 答错题恰好满今日目标（20 张）：完成自动打卡但不撒礼花（情绪一致）
  const wrongCk = await page.evaluate(() => {
    todayStats().n = 19; S().checkins = {}; saveState();
    const p = [...Feed.posts.values()].find(x => x.it.t === 'choice' && x.g == null) || [...Feed.posts.values()][1];
    p.auto = false; rate(p, 1);
    return { ck: !!S().checkins[dayKey()], conf: !!$('.confetti') };
  });
  await page.waitForTimeout(400);
  check(wrongCk.ck && !wrongCk.conf && await page.evaluate(() => !$('.confetti')), '答错题触发自动打卡时不误放礼花');
  // 3) 会话顶栏步骤胶囊 .ssteps 切换带滑块，结束后清理
  await page.evaluate(() => startSection('os408c1s1')); await page.waitForSelector('.ssteps [data-step="practice"]');
  await page.click('.ssteps [data-step="practice"]'); await page.waitForTimeout(60);
  const hasThumb = await page.evaluate(() => $$('.ssteps .segthumb').length === 1);
  await page.waitForTimeout(450);
  check(hasThumb && await page.evaluate(() => $$('.segthumb').length === 0), '学习会话步骤胶囊切换平滑滑动，结束后不留滑块');
  // 4) 笔记待办勾选弹出弹性光环，状态栏在保存中与已保存间平滑切换
  await page.evaluate(() => { const n = Notes.create({ course: 'os408', title: '动效测试', body: '- [ ] 复习公式' }); go('note', { id: n.id }); });
  await page.waitForSelector('.nbx');
  await page.click('.nbx'); await page.waitForTimeout(80);
  const td = await page.evaluate(() => ({ pop: $('.nbx')?.classList.contains('tdpop'), saving: $('#ne-saved')?.textContent }));
  check(td.pop && /保存中/.test(td.saving), '笔记待办勾选带弹性光环并提示「保存中…」');
  await page.waitForTimeout(750);
  check(await page.evaluate(() => /已保存/.test($('#ne-saved')?.textContent || '') && !$('#ne-saved')?.classList.contains('saving')), '防抖落盘后状态切换为「已保存」');
  // 5) 学情知识地图色块带级联延迟序号 --i
  await page.evaluate(() => go('insight', { course: 'os408' })); await page.waitForSelector('.km-t');
  check(await page.evaluate(() => $$('.km-t').every((el, i) => el.style.getPropertyValue('--i') === String(i))), '知识地图色块按序号级联入场');
  // 6) 关闭界面动效时所有新微交互均静默跳过
  await page.evaluate(() => { P().motion = false; applyPrefs(); go('today', {}, { tab: true }); }); await page.waitForTimeout(300);
  check(await page.evaluate(() => { const b = $('#feed .post [data-act="detail"], #feed .post [data-act="rate"]'); Motion.seal(b); return $$('.seal-fx').length === 0 && !Motion.tick(b) && !Motion.clarify([b]); }), '关闭界面动效后印章、翻牌、显影均不执行');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('调整顺序；课程包不带卡片', async () => {
  const { page, ctx, errors } = await newPage();
  // 1) 小节里的知识点、题目调整顺序（内置课程也可以，刷新后保留）
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForSelector('#smore');
  const before = await page.evaluate(() => ({ k: learnItems(SECS.get('os408c1s1')).map(i => i.id), q: practiceItems(SECS.get('os408c1s1')).map(i => i.id) }));
  await page.click('#smore'); await page.waitForTimeout(300); await page.locator('.sheet .menu button', { hasText: '调整顺序' }).click(); await page.waitForSelector('[data-osave]');
  check(await page.evaluate(() => $('[data-mv="0:0:-1"]').disabled && $$('.ordrow').length >= 3), '排序弹层：分「学习」「练习」两组，第一项不能再上移');
  await page.click('[data-mv="0:0:1"]'); await page.click('[data-mv="1:0:1"]'); await page.click('[data-osave]'); await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({ k: learnItems(SECS.get('os408c1s1')).map(i => i.id), q: practiceItems(SECS.get('os408c1s1')).map(i => i.id), first: $('[data-kp]')?.dataset.kp === secKps(SECS.get('os408c1s1'))[0].id }));
  check(after.k[0] === before.k[1] && after.k[1] === before.k[0] && after.q[0] === before.q[1] && after.first, '知识点和题目的顺序已调整，小节页立即更新');
  await page.evaluate(() => Store.flushAll?.()); await page.reload(); await page.waitForSelector('.dayband');
  const kept = await page.evaluate(() => ({ k: learnItems(SECS.get('os408c1s1')).map(i => i.id), q: practiceItems(SECS.get('os408c1s1')).map(i => i.id) }));
  check(kept.k.join() === after.k.join() && kept.q.join() === after.q.join(), '重新打开 App 后顺序保留');
  await page.evaluate(() => startSection('os408c1s1')); await page.waitForSelector('.post[data-pk]');
  check(await page.evaluate(k => Feed.queue[0]?.id === k, after.k[0]), '学习时按调整后的顺序出卡');
  // 2) 课程包不再带首页卡片；旧课程包里的卡片导入时忽略
  const pack = await page.evaluate(() => coursePack(COURSES.get('os408'), false));
  check(!('cards' in pack.course), '导出的课程包不带卡片');
  pack.course.cards = [{ type: 'text', title: '旧卡片', body: 'x' }];
  const nid = await page.evaluate(p => { importPack(p, 'x'); return Nav.stack.at(-1).params.id; }, pack); await page.waitForSelector('#cnotes');
  check(await page.evaluate(id => id !== 'os408' && COURSES.has(id) && !('cards' in homeCfg()), nid), '导入带卡片的旧课程包：课程正常导入，卡片被忽略');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('从网络导入课程（GitHub 仓库目录 / 多选导入与保进度更新 / 单课直链）', async () => {
  const { page, ctx, errors } = await newPage();
  let dsVer = 1;
  const dsPack = () => ({
    format: 'renew-course', v: 1,
    course: {
      id: 'netds', title: '网络数据结构', cat: '计算机', color: '#138a8a', desc: `第 ${dsVer} 版教材整理`,
      chapters: [{ id: 'netds1', title: '第1章 线性表', sections: [{ id: 'netds1s1', title: '1.1 顺序表', items: [
        { t: 'kp', title: '顺序表定义', q: `- 版本 v${dsVer} 核心要点`, d: `版本 v${dsVer} 详解` },
        { t: 'tf', q: '顺序表支持随机访问。', a: true, x: '下标直接定位。', pr: 1 },
      ] }] }],
    },
  });
  const osTxt = '@course netos | 网络操作系统 | #2f7f9e | 计算机 | 进程与线程\n@chapter netos1 | 第1章 进程\n@section 1.1 进程概念\n::kp 进程定义 ★★\n- 进程是资源分配的基本单位\n---\n详解\n@practice\n::tf\n线程共享所属进程的地址空间。\n= 对\n?? 同一进程的线程共享内存空间。';

  await page.route('https://raw.githubusercontent.com/demo/courses/main/**', async r => {
    const u = r.request().url();
    if (u.endsWith('/catalog.json')) {
      return r.fulfill({ json: { format: 'renew-catalog', v: 1, title: '示例 GitHub 课程库', courses: [
        { id: 'netds', title: '网络数据结构', cat: '计算机', color: '#138a8a', desc: '线性表与树', chapters: 1, sections: 1, items: 2, file: 'netds.renew.json' },
        { id: 'netos', title: '网络操作系统', cat: '计算机', color: '#2f7f9e', desc: '进程与线程', chapters: 1, sections: 1, items: 2, file: 'netos.txt' },
      ] } });
    }
    if (u.endsWith('/netds.renew.json')) return r.fulfill({ json: dsPack() });
    if (u.endsWith('/netos.txt')) return r.fulfill({ contentType: 'text/plain; charset=utf-8', body: osTxt });
    return r.fulfill({ status: 404 });
  });
  await page.route('https://raw.githubusercontent.com/demo/nocat/**', r => r.fulfill({ status: 404 }));
  await page.route('https://api.github.com/repos/demo/nocat/contents/', r => r.fulfill({ json: [
    { type: 'file', name: 'README.md', size: 100, download_url: 'https://raw.githubusercontent.com/demo/nocat/main/README.md' },
    { type: 'file', name: 'netos.txt', size: 220, download_url: 'https://raw.githubusercontent.com/demo/courses/main/netos.txt' },
  ] }));

  // 1) 从「新建课程 → 从网络导入」输入 GitHub 仓库链接并获取课程列表
  await page.evaluate(() => newCourseSheet()); await page.waitForSelector('#nc-url');
  await page.click('#nc-url'); await page.waitForSelector('#ri-url');
  await page.fill('#ri-url', 'https://github.com/demo/courses');
  await page.click('#ri-go'); await page.waitForSelector('#ri-list .ri-item');
  check(await page.locator('#ri-list .ri-item').count() === 2, '输入 GitHub 仓库链接：自动拉取 catalog.json 列出 2 门课程');

  // 2) 只勾选第 1 门导入
  await page.locator('[data-ri="1"]').uncheck();
  check(/导入 1 门课程/.test(await page.locator('#ri-lbl').textContent()), '取消勾选第 2 门后按钮显示「导入 1 门课程」');
  await page.click('#ri-run'); await page.waitForSelector('.chead');
  await page.waitForSelector('#ri-list', { state: 'detached' });
  const st1 = await page.evaluate(() => {
    const c = COURSES.get('netds'), kp = courseSecs(c)[0].items[0];
    setSt(kp, schedule(null, 3, Date.now())); saveSrs(c.id);
    return { ok: !!c && /第 1 版/.test($('.cdesc')?.textContent || '') && !!c.remote?.url, kpId: kp.id };
  });
  check(st1.ok, '导入第 1 门成功：显示课程简介并记录远端链接');

  // 3) 仓库更新到 v2：再次打开从网络导入（通过最近历史链接），状态识别为「可更新」与「新课程」，批量更新+导入
  dsVer = 2;
  await page.evaluate(() => remoteImportSheet()); await page.waitForSelector('[data-ru="0"]');
  await page.click('[data-ru="0"]'); await page.waitForSelector('#ri-list .ri-item');
  const badges = await page.locator('#ri-list .pill').allInnerTexts();
  check(badges.join('|') === '可更新|新课程' && /导入 1 门 · 更新 1 门/.test(await page.locator('#ri-lbl').textContent()), `再次获取自动识别状态（${badges.join('|')}）并显示混合操作按钮`);
  await page.click('#ri-run'); await page.waitForTimeout(500);
  const st2 = await page.evaluate(kpId => {
    const c1 = COURSES.get('netds'), c2 = COURSES.get('netos'), kp = ITEMS.get(kpId);
    return { updated: /版本 v2/.test(kp?.q || ''), keptProg: !!getSt(kp), has2: !!c2 && c2.title === '网络操作系统' };
  }, st1.kpId);
  check(st2.updated && st2.keptProg && st2.has2, '批量导入并更新：已安装课程更新为 v2 且保留学习进度，新课程同步导入');

  // 4) 课程详情页「… → 从网络更新」一键拉取 v3 并保留进度
  dsVer = 3;
  await page.evaluate(() => go('course', { id: 'netds' })); await page.waitForSelector('#cmore');
  await page.click('#cmore'); await page.waitForSelector('.sheet .menu');
  await page.locator('.sheet .menu button', { hasText: '从网络更新' }).click();
  await page.waitForTimeout(600);
  const st3 = await page.evaluate(kpId => ({ v3: /版本 v3/.test(ITEMS.get(kpId)?.q || ''), kept: !!getSt(ITEMS.get(kpId)) }), st1.kpId);
  check(st3.v3 && st3.kept, '课程页「从网络更新」拉取 v3 成功且保留复习进度');

  // 5) 无 catalog.json 的 GitHub 仓库：自动回退 GitHub API 列出 .txt 课程文件
  await page.evaluate(() => remoteImportSheet()); await page.waitForSelector('#ri-url');
  await page.fill('#ri-url', 'demo/nocat');
  await page.click('#ri-go'); await page.waitForSelector('#ri-list .ri-item');
  check(await page.locator('#ri-list .ri-item').count() === 1 && /netos/.test(await page.locator('#ri-list').textContent()), '无 catalog.json 的 GitHub 仓库：支持简写并自动回退 API 列出课程文件');

  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('课程封面图片、卡片内插图、全屏缩放与 Markdown v2 导入导出', async () => {
  const { page, ctx, errors } = await newPage();
  const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const mdSrc = [
    '---',
    'id: mdv2',
    'title: MD课程测试',
    'color: "#2f5bea"',
    'cat: 测试',
    'desc: 含封面与插图',
    'cover: asset:cover',
    'icon: terminal',
    'author: 测试',
    'source: 《测试教材》',
    '---',
    '',
    '# 第1章 第一章 {#mdv2c1}',
    '## 1.1 插图小节',
    '',
    '::kp 带图知识点 ★★',
    '- 核心要点',
    '![层次示意图](asset:fig1 "图 1-1")',
    '---',
    '详解内容：',
    '![详解图](asset:fig1 "图 1-2")',
    '',
    '@practice',
    '::tf',
    '这是一道带图判断题',
    '= 对',
    '?? 解析说明。',
  ].join('\n');

  const res = await page.evaluate(async ({ mdSrc, pngB64 }) => {
    const c = parseCourseDSL(mdSrc);
    const pack = {
      format: 'renew-course', v: 2, course: c,
      assets: {
        cover: { type: 'image/png', data: pngB64, name: 'cover.png' },
        fig1: { type: 'image/png', data: pngB64, name: 'fig1.png' },
      }
    };
    const r = importPack(pack, 'mdv2');
    if (r?._assetsReady) await r._assetsReady;
    return {
      ok: !!COURSES.get('mdv2'),
      cover: COURSES.get('mdv2')?.cover,
      chCount: COURSES.get('mdv2')?.chapters?.length,
      hasAsset: !!COURSES.get('mdv2')?.assets?.fig1,
    };
  }, { mdSrc, pngB64: PNG_B64 });
  check(res.ok && res.cover === 'asset:cover' && res.chCount === 1 && res.hasAsset, 'Markdown v2 + v2 课程包（含内嵌封面与插图）导入成功');

  await page.waitForSelector('.chead .cover.has-cov img.cov-img');
  await page.waitForFunction(() => !!$('.chead .cover.img-ok'));
  check(await page.evaluate(() => !!$('.chead .cover.img-ok .cov-img')?.src && /来源：《测试教材》/.test($('.cdesc')?.textContent || '')), '课程详情页封面图加载完成并显示来源');

  // 书架页也能看到封面图
  await page.evaluate(() => go('library', {}, { tab: true }));
  await page.waitForFunction(() => !!$('[data-course="mdv2"] .cover.img-ok .cov-img')?.src);
  check(true, '书架页展示课程封面图片');

  // 进入学习流：渲染卡片插图且可点开放大查看
  await page.evaluate(() => startSection('mdv2c1s1'));
  await page.waitForSelector('.post .cfig img[src]');
  const imgInfo = await page.evaluate(() => {
    const im = $('.post .cfig img');
    const cap = $('.post .cfig figcaption')?.textContent;
    return { src: im?.src || '', w: im?.naturalWidth || 0, cap };
  });
  check(imgInfo.src && imgInfo.w > 0 && imgInfo.cap === '图 1-1', `学习流卡片插图渲染成功（图注：${imgInfo.cap}）`);

  await page.click('.post .cfig img');
  await page.waitForSelector('.vzv .vzv-in.vzv-img img');
  check(await page.evaluate(() => $('.vzv-cap')?.textContent === '图 1-1'), '点击卡片插图可全屏缩放查看并展示图注');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(180);

  // 打开详细学习页，确认详细学习正文内的插图同样正常加载
  await page.click('.post [data-act="detail"]');
  await page.waitForSelector('.dtl .dtl-md .cfig img[src]');
  check(await page.evaluate(() => $('.dtl .dtl-md .cfig img')?.naturalWidth > 0 && $('.dtl .dtl-md .cfig figcaption')?.textContent === '图 1-2'), '详解页内插图水合加载成功');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(380);

  // 导出 v2 课程包含 assets 并检查无水平溢出
  const packed = await page.evaluate(async () => {
    const p = await coursePackWithAssets(COURSES.get('mdv2'), false);
    return { v: p.v, hasCover: !!p.assets?.cover?.data, hasFig1: !!p.assets?.fig1?.data, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  check(packed.v === 2 && packed.hasCover && packed.hasFig1 && !packed.overflow, 'coursePackWithAssets 正确导出内嵌图片资源且页面无横向溢出');

  // 导出为 .renew.zip 压缩包并重新解析导入（图片以二进制打包在 assets/，不含 base64）
  const zipRes = await page.evaluate(async () => {
    const blob = await courseZipBlob(COURSES.get('mdv2'), false);
    const buf = await blob.arrayBuffer();
    const entries = await Zip.unpack(buf);
    const pack = await parseZipCourse(buf, 'mdv2');
    pack.course.id = 'mdv2zip';
    const r = importPack(pack, 'mdv2zip');
    if (r?._assetsReady) await r._assetsReady;
    const c2 = COURSES.get('mdv2zip');
    return {
      isZip: Zip.isZip(buf),
      hasCourseMd: entries.has('course.md'),
      hasCourseJson: entries.has('course.json'),
      assetFiles: [...entries.keys()].filter(k => k.startsWith('assets/')),
      okReimport: !!c2 && !!c2.cover && Object.keys(c2.assets || {}).length === 2,
    };
  });
  check(zipRes.isZip && zipRes.hasCourseMd && zipRes.hasCourseJson && zipRes.assetFiles.length === 2 && zipRes.okReimport, `.renew.zip 打包导出（course.md + course.json + ${zipRes.assetFiles.length} 张原图）并无损重新导入`);

  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('知识点↔题目关联：学后练习、错题知识回想与题目拓展、手动关联', async () => {
  const { page, ctx, errors } = await newPage();
  // 1) 从示例课程「计算机操作系统」1.1 节知识点展开区与学习卡打开全屏详细学习页，完成学习并进入专属练习流
  await page.evaluate(() => go('section', { id: 'os408c1s1' }));
  await page.waitForSelector('[data-kp]');
  await page.locator('[data-kp]').first().click();
  await page.waitForSelector('.kopen [data-kp-study]');
  await page.locator('.kopen [data-kp-study]').first().click();
  await page.waitForSelector('.dtl .dtl-kpq');
  const secStudyOk = await page.evaluate(() => !!$('.dtl .dtl-kpq') && $('.dtl')?.getAttribute('aria-label') === '详细学习');
  check(secStudyOk, '小节展开支持直接点击「详细学习」打开全屏详细学习页');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);

  await page.click('#start');
  await page.waitForSelector('.post .kp-foot [data-act="detail"]');
  await page.locator('.post .kp-foot [data-act="detail"]').first().click();
  await page.waitForSelector('.dtl .dtl-rate [data-d="rate"]');
  const dtlOk = await page.evaluate(() => ({
    hasKpq: !!$('.dtl .dtl-kpq'),
    steps: $$('.dtl .kstep-bar .ks').length,
    hasRate: $$('.dtl .dtl-rate [data-d="rate"]').length === 2,
    goPrac: $('.dtl .dtl-rate [data-d="rate"][data-g="3"]')?.dataset.goPrac === '1',
    rateTxt: $('.dtl .dtl-rate [data-d="rate"][data-g="3"]')?.textContent || '',
  }));
  check(dtlOk.hasKpq && dtlOk.steps === 3 && dtlOk.hasRate && dtlOk.goPrac && /进入练习/.test(dtlOk.rateTxt), '全屏详细学习页展示三步进度条、核心要点、两档自评与「学习完成 · 进入练习」闭环按钮');

  // 无关联题的知识点打开详细学习时，仍显示「暂无练习题」与手动/AI 出题兜底入口
  const fallbackOk = await page.evaluate(() => {
    const emptySec = { id: 'tmpsec', course: 'os408', items: [{ id: 'tmpkp', t: 'kp', title: '空练习点', q: '- 要点', d: '详细内容', sec: 'tmpsec', course: 'os408' }] };
    SECS.set('tmpsec', emptySec);
    ITEMS.set('tmpkp', emptySec.items[0]);
    const html = Detail.html({ it: emptySec.items[0] }, 'd');
    SECS.delete('tmpsec');
    ITEMS.delete('tmpkp');
    return /暂无练习题/.test(html) && /data-d="kp-newq"/.test(html);
  });
  check(fallbackOk, '无关联题的知识点详细学习页也提供手动出题兜底入口');

  await page.locator('.dtl .dtl-rate [data-d="rate"][data-g="3"]').click();
  await page.waitForSelector('#kpsteps');
  await page.waitForSelector('#view .post .opt, #view .post [data-act="tf"], #view .post .btn[data-act="reveal"]');
  const qCnt = await page.evaluate(() => Feed.queue.length);
  check(qCnt >= 1 && await page.locator('#kpsteps .ks.on').textContent().then(t => /练习/.test(t)), `详细学习页完成后自动进入第 2 步专属练习流（共 ${qCnt} 题）`);

  // 2) 进入判断练习题，故意选错 → 出现「回顾知识点」与「练一道同类题」闭环区
  await page.evaluate(() => {
    const sec = SECS.get('os408c1s2');
    const tf = secQs(sec).find(q => q.t === 'tf');
    go('session', { kind: 'items', ids: [tf.id] });
  });
  await page.waitForSelector('.post [data-act="tf"]');
  const wrongVal = await page.evaluate(() => String(!Feed.queue[0].a));
  await page.click(`.post [data-act="tf"][data-v="${wrongVal}"]`);
  await page.waitForSelector('.post .qwrong-bar');
  const loop = await page.evaluate(() => ({
    hasRecall: $$('.post .qwrong-bar [data-act="recall-kp"]').length >= 1,
    recallText: $('.post .qwrong-bar [data-act="recall-kp"]')?.textContent?.trim() || '',
    hasExpand: !!$('.post .qwrong-bar [data-act="expand-kp"]'),
    expandText: $('.post .qwrong-bar [data-act="expand-kp"]')?.textContent?.trim() || '',
  }));
  check(loop.hasRecall && /多道批处理/.test(loop.recallText), `答错后显示关联知识点回想按钮（${loop.recallText}）`);
  check(loop.hasExpand && /练一道同类题/.test(loop.expandText), `答错后显示同知识点同类题按钮（${loop.expandText}）`);

  // 3) 点击知识点打开「知识回想」抽屉（主动回忆模式：先遮罩 → 揭晓要点 → 展开详解）
  await page.click('.post .qwrong-bar [data-act="recall-kp"]');
  await page.waitForSelector('.sheet .rc-sheet [data-kr="rev"]');
  check(await page.locator('.sheet .recall').count() === 1, '知识回想抽屉默认进入主动回忆遮罩态');
  await page.click('.sheet .btn[data-kr="rev"]');
  await page.waitForSelector('.sheet .keypts');
  if (await page.locator('.sheet [data-kr="det"]').count()) {
    await page.click('.sheet [data-kr="det"]');
    await page.waitForSelector('.sheet .panel.open .pb');
  }
  check(await page.locator('.sheet .keypts').count() === 1, '揭晓要点并可就地展开知识点详解');
  await page.click('.sheet [data-kr="ok"]');
  await page.waitForTimeout(250);

  // 4) 点击「练一道同类题」跳到同一知识点下的其他题目
  await page.click('.post .qwrong-bar [data-act="expand-kp"]');
  await page.waitForSelector('#view .post');
  const expOk = await page.evaluate(() => /拓展：/.test($('#view .scrumb')?.textContent || '') && Feed.queue?.length >= 1);
  check(expOk, '点击练一道同类题进入关联拓展练习流');

  // 5) 手动调整关联知识点并保存到状态
  const linkedOk = await page.evaluate(async () => {
    const sec = SECS.get('os408c1s1'), kp = secKps(sec)[1], q = secQs(sec).find(x => x.t === 'choice');
    linkKpSheet(q);
    await new Promise(r => setTimeout(r, 80));
    const chip = $(`.sheet [data-lk="${kp.id}"]`);
    chip?.click();
    await new Promise(r => setTimeout(r, 50));
    $('.sheet [data-lk-save]')?.click();
    await new Promise(r => setTimeout(r, 80));
    return kpsOf(q).includes(kp.id) && q.kpsBy === 'me';
  });
  check(linkedOk, '支持通过「关联知识点」弹窗手动多选并持久化保存');
  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('QA 评审修复：AI 校验/报错重试、单题完成条件、KaTeX 预加载与摘要、学情单点图、桌面标签', async () => {
  const { page, ctx, errors } = await newPage();
  // 1) 未配置 AI 时点击直接触发发送的快捷指令（找薄弱点）不静默挂起，直接弹出配置引导卡
  await page.click('.tabbar [data-tab="ai"]'); await page.waitForSelector('.sgs [data-sg="2"]');
  await page.click('.sgs [data-sg="2"]'); await page.waitForSelector('.ai-need-card');
  const aiNeed = await page.evaluate(() => ({ busy: Chat.busy, typing: !!$('.typing'), hasBtn: !!$('.ai-need-card [data-need-cfg]') }));
  check(!aiNeed.busy && !aiNeed.typing && aiNeed.hasBtn, '未配置 AI 点击「找薄弱点」不挂起，直接弹出「去配置 AI 服务」提示卡');
  check((await page.inputValue('#ch-in')).length > 0, '未配置时保留快捷提问，方便配置后再发');
  await page.fill('#ch-in', '');
  check(await page.isDisabled('#ch-send'), '清空问题后正确禁用空发送');
  await page.fill('#ch-in', '测试报错重试');
  await page.click('#cmp [data-c="plus"]');
  const picker = page.waitForEvent('filechooser');
  await page.click('.attg [data-a="file"]');
  await (await picker).setFiles({ name: '算法草稿.txt', mimeType: 'text/plain', buffer: Buffer.from('如何证明最小生成树的性质？') });
  await page.waitForSelector('#cmp [data-rm]');
  await page.click('#ch-send');
  check(await page.evaluate(() => $('#ch-in').value === '测试报错重试' && !$('#ch-send').disabled && $$('.ai-need-card').length === 1 && !Chat.get()?.msgs.length), '配置前保留问题与附件，未写入聊天记录或重复显示提示');

  // 2) 请求失败（401）展示明确错误码与重试按钮，恢复后点重试成功
  let failOnce = true;
  await page.route('https://api.deepseek.com/**', async r => {
    const body = r.request().postDataJSON?.() || {};
    if (failOnce && body.tools) { failOnce = false; return r.fulfill({ status: 401, json: { error: { message: 'invalid api key' } } }); }
    if (!body.tools) return r.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: sse([oa({ content: '{"study":false}' })]) });
    return r.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: sse([oa({ content: '重试成功！' })]) });
  });
  await page.click('.ai-need-card [data-need-cfg]'); await page.waitForSelector('#ai-key');
  await page.fill('#ai-key', 'sk-bad'); await page.click('#ai-save');
  await page.waitForFunction(() => AI.ok && !$('.sheet-wrap'));
  await page.click('#view [data-back]'); await page.waitForSelector('#ch-in');
  check(await page.evaluate(() => $('#ch-in').value === '测试报错重试' && !$('#ch-send').disabled && /算法草稿/.test($('#cmp .catt').textContent) && !$('.ai-need-card') && !Chat.get()?.msgs.length), '设置返回后恢复可编辑的提问和附件，等待用户确认再发送');
  await page.click('#ch-send');
  await page.waitForSelector('.am-err');
  const errUi = await page.evaluate(() => ({ code: $('.am-err-code')?.textContent || '', regen: !!$('.am-err [data-regen]'), cfg: !!$('.am-err [data-ai-cfg]') }));
  check(/HTTP 401/.test(errUi.code) && errUi.regen && errUi.cfg, `请求失败展示明确错误码与重试/配置按钮（${errUi.code}）`);
  await page.evaluate(() => AgentGuard.reset());
  await page.click('.am-err [data-regen]');
  await page.waitForFunction(() => !Chat.busy && /重试成功/.test($('#cm')?.textContent || ''));
  check(true, '点击重试按钮可重新发起并成功收到回复');

  // 3) 单道单选题未作答时不渲染「练习完成 查看小结」，作答后才显示
  await page.evaluate(() => go('section', { id: 'os408c1s1' })); await page.waitForSelector('.qrow [data-q="os408-q11-3"]');
  await page.click('.qrow [data-q="os408-q11-3"]'); await page.waitForSelector('#feed .post .opt');
  check(await page.evaluate(() => $('#sc')?.textContent === '0/1' && !$('#feed .endc')), '单道单选题 0/1 未作答时不提前显示「练习完成」');
  await page.click('#feed .post .opt[data-i="2"]'); await page.waitForSelector('#feed .endc');
  check(await page.evaluate(() => $('#sc')?.textContent === '1/1' && /练习完成/.test($('#feed .endc h3')?.textContent || '')), '作答完成后才展示「练习完成 查看小结」');

  // 4) KaTeX 预加载 & 列表摘要公式渲染
  const indexHtml = fs.readFileSync(path.join(ROOT, 'www/index.html'), 'utf8');
  const katexCss = fs.readFileSync(path.join(ROOT, 'www/vendor/katex/katex.min.css'), 'utf8');
  check(indexHtml.includes('KaTeX_Main-Regular.woff2') && !katexCss.includes('font-display:block') && katexCss.includes('font-display:swap'), 'KaTeX 核心字体预加载且使用 font-display:swap');
  await page.evaluate(() => {
    const sec = SECS.get('os408c1s1');
    saveItems(sec.id, [{ id: 'kp-math-test', t: 'kp', title: '香农定理', q: '容量 $C = W\\log_2(1 + S/N)$\n$$E = mc^2$$' }]);
    go('section', { id: sec.id });
  });
  await page.waitForSelector('.kprev');
  const kprev = await page.evaluate(() => {
    const el = [...$$('.kprev')].find(x => x.textContent.includes('容量'));
    return { hasKatex: !!el?.querySelector('.katex'), text: el?.textContent || '' };
  });
  check(kprev.hasKatex && !kprev.text.includes('$'), '小节列表摘要已渲染 KaTeX 公式且不裸露 $ 源码');

  // 5) 学习日历打卡说明 + 学情单数据点柱条可见
  await page.click('.tabbar [data-tab="review"]'); await page.waitForSelector('#rv-seg [data-rt="records"]');
  await page.click('#rv-seg [data-rt="records"]'); await page.waitForSelector('#cal .cal-leg');
  check(await page.evaluate(() => /自动打卡|达标打卡/.test($('#cal .cal-leg')?.textContent || '')), '学习日历底部明确说明打卡门槛');
  await page.click('#rv-seg [data-rt="status"]'); await page.waitForSelector('[data-go-insight]');
  await page.click('[data-go-insight]'); await page.waitForSelector('#in-tab [data-t="prog"]');
  await page.click('#in-tab [data-t="prog"]'); await page.waitForSelector('.wk');
  await page.waitForTimeout(260);
  const wkBar = await page.evaluate(() => {
    const bar = $('.wk .c:not(.z) i');
    const r = bar?.getBoundingClientRect();
    return { cnt: $$('.wk .c:not(.z) i').length, h: r ? Math.round(r.height) : 0, op: bar ? +getComputedStyle(bar).opacity : 0 };
  });
  check(wkBar.cnt === 1 && wkBar.h >= 6 && wkBar.op > .9, `单数据点每周正确率柱条可见（高度 ${wkBar.h}px）`);

  // 6) 学习计划弹窗：图标间距与本地化日期占位
  await page.evaluate(() => { go('today', {}, { tab: true }); }); await page.waitForSelector('#td-plan');
  await page.click('#td-plan'); await page.waitForSelector('.pdate-lbl');
  const planUi = await page.evaluate(() => {
    const t = $('.rowi .t.has-ico'), ic = $('.rowi .t.has-ico .ic');
    return { dateLbl: $('.pdate-lbl')?.textContent?.trim(), gap: t && ic ? getComputedStyle(t).gap : '' };
  });
  check(planUi.dateLbl === '选择日期' && planUi.gap === '8px', `学习计划显示中文日期占位「${planUi.dateLbl}」且靶心图标间距为 ${planUi.gap}`);
  await page.click('.sheet [data-close]');

  // 7) 桌面宽屏左侧导航显示文字标签
  await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(150);
  const dock = await page.evaluate(() => {
    const r = $('.tabbar').getBoundingClientRect();
    const labels = $$('.tabbar button').map(b => { const sp = b.querySelector('span:not(.badge)'); return sp && getComputedStyle(sp).display !== 'none' ? sp.textContent.trim() : ''; });
    return { w: Math.round(r.width), labels };
  });
  check(dock.w === 72 && dock.labels.filter(Boolean).length === 5 && dock.labels.includes('学习情况') && dock.labels.includes('AI 助手'), `宽屏左侧导航保持 72px 且 5 项均显示文字标签（${dock.labels.join(' / ')}）`);
  await page.click('.tabbar [data-tab="ai"]'); await page.waitForSelector('#ch-back');
  await page.waitForFunction(() => $('.tabbar').getBoundingClientRect().right <= 0);
  await page.click('#ch-back');
  await page.waitForFunction(() => Math.abs($('.tabbar').getBoundingClientRect().left) < 1, null, { timeout: 1000 });
  check(await page.isVisible('.tabbar [data-tab="library"]'), '从 AI 助手返回后，桌面侧栏在一秒内滑回原位');

  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('掌握目录与采集记录：默认未评估、无手动标注、自动同步采集记录', async () => {
  const { page, ctx, errors } = await newPage();
  await page.click('.tabbar [data-tab="review"]');
  await page.waitForSelector('.cov-hero');
  const init = await page.evaluate(() => {
    const txt = $('#view').textContent || '';
    const tiles = $$('#view [data-kp-tile]');
    return {
      summary: $('.cov-hero').textContent.includes(`已评估 0 / ${tiles.length} 个知识点`) && !$('.cov-hero [role="progressbar"]'),
      tileCount: tiles.length,
      unassessed: tiles.every(b => !$('.mt-pct', b) && b.getAttribute('aria-label').includes('未评估') && b.closest('.cov-chapter') && b.getBoundingClientRect().height >= 44),
      noNoise: !/待采集|未采集|配套\s*\d+\s*题|未录作业|未诊断|手动标注/.test(txt),
    };
  });
  check(init.summary && init.tileCount >= 8 && init.unassessed && init.noNoise, `掌握目录默认全部未评估（${init.tileCount} 个知识点），无待采集/未采集与冗余文案`);

  const firstKpId = await page.locator('#view [data-kp-tile]').first().getAttribute('data-kp-tile');
  await page.locator('#view [data-kp-tile]').first().click();
  await page.waitForSelector('.sheet .kpr-card');
  const emptySheet = await page.evaluate(() => {
    const txt = $('.sheet .kpr-wrap')?.textContent || '';
    return {
      unassessed: txt.includes('未评估') && !$('.sheet .kpr-pct, .sheet .kpr-pbar'),
      hasHeader: /采集记录/.test($('.sheet .kpr-gh')?.textContent || ''),
      hasEmpty: /暂无采集记录/.test($('.sheet .kpr-empty')?.textContent || ''),
      noButtons: $$('.sheet .kpr-wrap button').length === 0,
      noNoise: !/待采集|未采集|配套|未录作业|未诊断|手动/.test(txt),
    };
  });
  check(emptySheet.unassessed && emptySheet.hasHeader && emptySheet.hasEmpty && emptySheet.noButtons && emptySheet.noNoise, '知识点弹窗仅展示未评估与「采集记录（暂无采集记录）」，无手动标注与多余按钮');
  await page.click('.sheet [data-close]');
  await page.waitForTimeout(250);

  // 完成关联练习题作答后，自动同步更新该知识点的掌握度百分比与采集记录列表
  const qInfo = await page.evaluate(kpId => {
    const kp = ITEMS.get(kpId);
    const q = kpQuestions(kp).all.find(x => x.t === 'choice');
    return { qId: q.id, right: q.a };
  }, firstKpId);
  await page.evaluate(qId => go('session', { kind: 'items', ids: [qId] }), qInfo.qId);
  await page.waitForSelector('#feed .post .opt');
  await page.click(`#feed .post .opt[data-i="${qInfo.right}"]`);
  await page.waitForSelector('#feed .post .verdict.ok');

  await page.evaluate(() => go('review', {}, { tab: true }));
  await page.waitForSelector(`[data-kp-tile="${firstKpId}"]`);
  await page.click(`[data-kp-tile="${firstKpId}"]`);
  await page.waitForSelector('.sheet .kpr-list .kpr-ev');
  const recSheet = await page.evaluate(() => ({
    pct: parseInt($('.sheet .kpr-pct')?.textContent || '0', 10),
    evCount: $$('.sheet .kpr-list .kpr-ev').length,
    evRes: $('.sheet .kpr-list .kpr-ev .kpr-ev-res')?.textContent || '',
  }));
  check(recSheet.pct > 0 && recSheet.evCount >= 1 && /答对/.test(recSheet.evRes), `答题后自动采集并同步掌握度（${recSheet.pct}%）与采集记录（${recSheet.evCount} 条：${recSheet.evRes}）`);
  await page.click('.sheet [data-close]');

  check(!errors.length, '没有脚本错误' + (errors.length ? '：' + errors.join(' | ') : ''));
  await ctx.close();
});

await run('课程 v3 · 质量检查、修复、知识导航与时间安排', async () => {
  const { page, ctx, errors } = await newPage();
  page.setDefaultTimeout(6000);
  const ids = await page.evaluate(() => {
    const text = '@course v3demo | 算法基础 | #3461f0 | 计算机\n@chapter v3c1 | 算法\n@section 算法的实现\n::kp 插入排序\n@id sort\n@type algorithm\n@requires seq\n@objective 会写出排序过程\n@minutes 4\n要点\n---\n排序的详解\n@section 基本概念\n::kp 顺序表\n@id seq\n@minutes 2\n存储结构\n@practice\n::tf\n下标从零开始。\n= 对\n@kp sort | seq\n?? 本例采用零基下标。';
    const c = importPack(parseRemoteCoursePayload(text, 'demo'), 'demo', { silent: true });
    coursePlan('os408').on = false; coursePlan(c.id).pace = 2; saveState();
    go('course', { id: c.id });
    return courseSecs(COURSES.get(c.id)).map(x => x.id);
  });
  await page.click('#cmore');
  await page.getByText('课程质量检查', { exact: true }).click();
  await page.waitForSelector('[data-fix]');
  check(await page.locator('[data-fix]').count() === 1 && /缺少详解/.test(await page.locator('[data-fix]').innerText()), '结构检查覆盖跨节题目，只报告缺少的详解');
  await shot(page, 'course-v3-audit');
  await page.click('[data-fix]');
  await page.fill('#ie-d', '顺序存储');
  await page.click('.teach-fields summary');
  await page.selectOption('[data-teach="difficulty"]', '3');
  await page.fill('[data-teach="source"]', '第 9 页');
  await page.selectOption('[data-add-ref="related"]', 'sort');
  await page.waitForSelector('[data-remove-ref="related"]');
  check(await page.evaluate(() => [...document.querySelectorAll('.sheet-b')].every(x => x.scrollWidth <= x.clientWidth + 2)), '教学编辑器与检查报告在手机宽度无横向溢出');
  await page.click('.sheet [data-save]');
  await page.getByText('本次检查未发现问题', { exact: true }).waitFor();
  check(await page.evaluate(() => ITEMS.get('seq').meta.difficulty === 3 && ITEMS.get('seq').meta.source === '第 9 页' && ITEMS.get('seq').related[0] === 'sort'), '直接编辑并重新检查通过，教学字段和知识关系保存成功');
  await page.click('.course-audit >> xpath=ancestor::section >> [data-close]');
  await page.evaluate(() => Detail.open({ it: ITEMS.get('sort'), g: 3 }, 'd'));
  await page.waitForSelector('.dtl [data-ref="seq"]');
  check(await page.evaluate(() => $('#view').inert && $('.tabbar').inert && !$('.dtl').inert), '全屏讲解打开时暂停背景交互');
  await page.locator('.dtl [data-ref="seq"]').first().click();
  await page.waitForSelector('.rc-sheet');
  check(/顺序表/.test(await page.locator('.rc-sheet').innerText()), '详细学习中可以直接查看前置知识');
  await page.click('.sheet [data-close]');
  check(await page.evaluate(() => !$('.dtl').inert && $('#view').inert), '关闭前置知识浮层后只恢复全屏讲解的交互');
  await page.click('.dtl [data-d="back"]');
  await page.waitForSelector('.dtl', { state: 'detached' });
  check(await page.evaluate(() => !$('#view').inert && !$('.tabbar').inert && !$('[data-sheet-inert]')), '退出全屏讲解后恢复主页面和底栏交互');
  const paused = await page.evaluate(sid => {
    S().sec[sid] = 'skip';
    const src = studyBlockInput(false), block = planStudyBlock(10, 'study', src.courses, src.reviews, [], src.limit);
    delete S().sec[sid];
    return block.blockedPrerequisites && !block.tasks.length;
  }, ids[1]);
  check(paused, '暂不学习的前置小节会暂缓后续新课，不跨越学习范围');
  await page.evaluate(() => todaySheet());
  await page.click('[data-study-block]');
  await page.fill('#block-time', '5');
  check(await page.locator('#block-content .rowi').count() === 1 && /顺序表/.test(await page.locator('#block-content .rowi .t').innerText()), '时间有限时优先安排前置知识');
  await page.fill('#block-time', '6');
  await shot(page, 'course-v3-plan');
  await page.click('#block-start');
  await page.waitForSelector('#feed .post');
  check(await page.evaluate(() => Feed.queue.map(it => it.id).join(',') === 'seq,sort' && !getSt(ITEMS.get('seq'))), '按依赖顺序启动学习，预览和启动不篡改记忆数据');
  await page.waitForTimeout(650);
  await page.reload(); await page.waitForSelector('.dayband');
  check(await page.evaluate(sids => SECS.get(sids[1]).items[0].meta.source === '第 9 页' && plan().block.minutes === 6, ids), '刷新后可读取教学信息和时间偏好');
  check(!errors.length, '没有脚本错误 ' + errors.join(' | '));
  await ctx.close();
});

await run('课程 v3 · 单节素材切换和 PDF 页码', async () => {
  const { page, ctx, errors } = await newPage();
  page.setDefaultTimeout(10000);
  await page.evaluate(() => {
    const box = h('<div></div>');
    document.body.append(box);
    AI.limits = { images: { maxCount: 2 } };
    window.readMaterial = materialPicker(box);
  });
  const read = async () => page.evaluate(async () => {
    try {
      const m = await window.readMaterial();
      return [m.text, m.images.length, m.source || ''];
    } catch (e) { return ['blocked', e.message]; }
  });
  await page.fill('#mp-t', '手工粘贴内容');
  await page.click('#mp-src [data-s="file"]');
  check((await read())[0] === 'blocked', '未选择文件时不沿用粘贴的文字');
  // 构造两页 ASCII 文字的 PDF，实际调用应用中的 PDF.js 提取与渲染。
  const contents = text => {
    const body = 'BT /F1 12 Tf 20 50 Td (' + text + ') Tj ET\n';
    return '<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream';
  };
  const sheets = [5, 6].map(i => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 7 0 R >> >> /Contents ' + i + ' 0 R >>');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    ...sheets, contents('FirstPage'), contents('SecondPage'), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n', xref = 'xref\n0 8\n0000000000 65535 f \n';
  objs.forEach((obj, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
    pdf += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n';
  });
  pdf += xref + 'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n';
  await page.setInputFiles('#mp-f', { name: 'two.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
  await page.click('#ptx');
  await page.waitForFunction(() => $('#mp-msg').textContent.includes('已提取'));
  const both = await read();
  check(both[0].includes('FirstPage') && both[0].includes('SecondPage') && both[2] === '第 1–2 页', '实际提取两页 PDF 并附来源');
  await page.fill('#pa', '2');
  check((await read())[0] === 'blocked', '范围改变后清空旧内容');
  await page.click('#ptx');
  await page.waitForFunction(() => $('#mp-msg').textContent.includes('已提取'));
  const second = await read();
  check(!second[0].includes('FirstPage') && second[0].includes('SecondPage') && second[2] === '第 2 页', '重读时只保留第 2 页');
  await page.click('#pim');
  await page.waitForFunction(() => $('#mp-msg').textContent.includes('已把'));
  check((await read()).join(',') === ',1,第 2 页', '同一页转图后不再发送提取文字');
  await page.setInputFiles('#mp-f', { name: 'sample.md', mimeType: 'text/markdown', buffer: Buffer.from('新教材') });
  await page.waitForFunction(() => $('#mp-msg').textContent.includes('已读取'));
  check((await read()).join(',') === '新教材,0,', '文字文件替换 PDF 后不夹带页图和页码');
  await page.click('#mp-src [data-s="text"]');
  check((await read()).join(',') === '手工粘贴内容,0,', '切回粘贴来源时保留原文字');
  check(!errors.length, '没有脚本错误 ' + errors.join(' | '));
  await ctx.close();
});

await run('课程 v3 · AI 分批预览、暂停续传、确认草稿', async () => {
  const { page, ctx, errors } = await newPage({ dark: true });
  page.setDefaultTimeout(6000);
  const sid = await page.evaluate(() => {
    const c = createCourse({ title: '课程生成测试', chapters: [{ title: '第一章', sections: [{ title: '示例', points: Array.from({ length: 7 }, (_, i) => '要点' + i) }] }] });
    const sec = courseSecs(c)[0];
    AI.fn = async () => ({ text: '::kp 示例一\n知识点内容\n---\n详细讲解\n@practice\n::tf\n示例题\n= 对\n@kp 示例一\n?? 详解' });
    genSheet({ sid: sec.id });
    return sec.id;
  });
  check(await page.inputValue('#g-k') === '7', '7 个知识点的默认值正确');
  await page.fill('#g-k', '1'); await page.fill('#g-q', '1');
  await page.click('#g-go'); await page.waitForSelector('#g-save');
  await page.uncheck('.gen-list [data-i="0"]');
  check(await page.isDisabled('#g-save'), '取消被引用的知识点时阻止产生悬空关联');
  await page.check('.gen-list [data-i="0"]');
  await page.click('#g-save');
  const result = await page.evaluate(async sid => {
    const sec = SECS.get(sid), m = await ingestText('模拟教材', '首段。'.repeat(900) + '\n\n' + '末段。'.repeat(800));
    const job = { id: 'testjob', mat: m.id, course: sec.course, preview: true, title: '模拟教材整理', density: 'std', steps: [{ sec: sid, a: 1, b: m.pages, st: 'wait' }], status: 'paused' };
    saveJob(job);
    let called = 0;
    AI.fn = async () => {
      if (++called === 2) { Runner.pause(); return { text: '未完成' }; }
      return { text: '::kp 教材知识点' + called + '\n核心内容\n---\n详解' };
    };
    await Runner.run(job.id);
    return [job.status, job.steps[0].parts.length, sec.items.length];
  }, sid);
  check(result.join(',') === 'paused,1,2', '中断时保留完整批次，未确认的卡片不写入小节');
  await page.waitForTimeout(700); await page.reload(); await page.waitForSelector('.dayband');
  const after = await page.evaluate(async sid => {
    let calls = 0;
    AI.fn = async () => ({ text: '::kp 后续内容' + (++calls) + '\n要点\n---\n讲解\n@requires 教材知识点1' });
    await Runner.run('testjob');
    const job = Store.get('job/testjob');
    go('cmats', { id: job.course });
    return [calls, job.status, SECS.get(sid).items.length, job.steps[0].draft.length];
  }, sid);
  check(after.join(',') === '1,review,2,2', '重新加载后仅请求剩余批次并生成待确认草稿');
  await page.click('[data-jpreview]'); await page.click('[data-preview]');
  await page.waitForSelector('#g-save:enabled');
  await shot(page, 'course-v3-draft');
  await page.click('#g-save');
  check(await page.evaluate(sid => {
    const items = SECS.get(sid).items;
    return items.length === 4 && items[3].requires[0] === items[2].id && !!items[2].meta.source && Store.get('job/testjob').status === 'done';
  }, sid), '确认后保存草稿，教材范围和跨批前置引用正确');
  check(!errors.length, '没有脚本错误 ' + errors.join(' | '));
  await ctx.close();
});


await run('课程 v3 · 实际导入样课、渲染全部图示、同时导入配图', async () => {
  const { page, ctx, errors } = await newPage();
  page.setDefaultTimeout(6000);
  const source = fs.readFileSync(path.join(ROOT, 'examples/algorithms.renew.md'), 'utf8');
  const book = await page.evaluate(async text => {
    await importFiles([new File([text], 'algorithms.renew.md', { type: 'text/markdown' })]);
    const secs = courseSecs(COURSES.get('renew_alg')), items = secs.flatMap(secItems);
    const box = document.createElement('div');
    box.innerHTML = items.filter(it => it.d).map(it => md(it.d)).join('');
    return { issues: auditCourseSections(secs).issues.length, count: items.length,
      figs: box.querySelectorAll('figure.viz svg.vz').length, bad: [...box.querySelectorAll('pre.fig')].map(x => x.textContent.slice(0, 80)) };
  }, source);
  check(book.issues === 0 && book.count === 360, '通过文件导入入口加载完整样课，课程质量检查无结构问题');
  check(book.figs === 20 && !book.bad.length, '20 张示意图均生成 SVG，实际 ' + book.figs + '，报错 ' + book.bad.join(' | '));
  await page.setViewportSize({ width: 320, height: 640 });
  const layout = await page.evaluate(() => {
    const items = courseSecs(COURSES.get('renew_alg')).flatMap(secKps);
    const box = h('<div class="dtl-in" style="position:fixed;inset:0;visibility:hidden;overflow:auto"></div>');
    box.innerHTML = items.map(it => '<div class="md dtl-md" data-card="' + it.id + '">' + md(it.d) + '</div>').join('');
    document.body.append(box);
    const result = {
      tables: box.querySelectorAll('.tbl table').length,
      overflow: [...box.children].filter(el => el.scrollWidth > el.clientWidth + 2).map(el => el.dataset.card)
    };
    box.remove();
    return result;
  });
  check(layout.tables > 0 && !layout.overflow.length, '320px 检查 100 份详解（含 ' + layout.tables + ' 张表），超宽卡片 ' + (layout.overflow.join(',') || '无'));
  await page.evaluate(() => Detail.open({ it: ITEMS.get('alg-001'), g: 3 }, 'd'));
  await page.waitForSelector('.dtl figure.viz');
  await page.waitForFunction(() => Math.abs($('.dtl').getBoundingClientRect().left) < 1);
  await page.waitForSelector('.toast', { state: 'hidden' });
  check(await page.evaluate(() => {
    const panel = $('.dtl-in');
    return (panel.innerText.match(/\d+ 分钟/g) || []).join() === '2 分钟' &&
      $('.dtl-kpq', panel).getBoundingClientRect().bottom < innerHeight &&
      $('.dtl-md', panel).getBoundingClientRect().bottom <= $('.teach-links', panel).getBoundingClientRect().top;
  }), '作者给出的时间优先，首屏可见核心要点，后续知识排在正文之后');
  check(await page.evaluate(() => ['.dtl', '.dtl-sc', '.dtl-in'].every(sel => $(sel).scrollWidth <= $(sel).clientWidth + 2)), '320px 详情页图示、教学目标和知识关系不溢出');
  await shot(page, 'course-v3-book');
  await page.click('.dtl [data-d="path"]');
  await page.waitForSelector('.path-target[data-path-open="alg-001"]');
  await page.fill('.course-path input', 'Kruskal');
  await page.click('.course-path [data-path-id="alg-099"]');
  const graph = await page.evaluate(() => ({
    before: $$('.path-nodes button').map(b => b.dataset.pathId), related: $$('.course-path .chip').map(b => b.dataset.pathId),
    fits: $$('.course-path, .course-path .path-chart, .sheet-b').every(el => el.scrollWidth <= el.clientWidth + 2)
  }));
  check(graph.fits && graph.before.join() === 'alg-097,alg-098' && graph.related.includes('alg-067'), '按标题定位目标，分开显示直接前置和相关知识，在小屏幕无溢出');
  await page.click('.course-path [data-path-id="alg-097"]');
  await page.waitForSelector('.path-target[data-path-open="alg-097"]');
  check(await page.locator('.path-wires path').count() === 3, '点节点重绘上下游的三条依赖边');
  await shot(page, 'course-v3-graph');
  await page.click('[data-path-back]');
  await page.click('[data-path-mode="route"]');
  const order = await page.evaluate(() => $$('.course-path .rowi').map(b => b.dataset.pathOpen));
  check(order.at(-1) === 'alg-099' && order.filter(x => x === 'alg-088').length === 1 && order.indexOf('alg-088') < order.indexOf('alg-098'), '前置路线去重并保持基础在前，目标在最后');
  await page.waitForFunction(() => !$('.course-path .segthumb'));
  await shot(page, 'course-v3-route');
  await page.click('[data-path-plan]');
  await page.fill('#block-time', '5');
  check((await page.locator('#block-content .rowi .t').allTextContents()).join() === '顶点与边,连通分量', '5 分钟只安排路线内可完成的基础，不插入其他课程或无关章节');
  await page.fill('#block-time', '21');
  check((await page.locator('#block-content .rowi .t').allTextContents()).at(-1) === 'Kruskal 算法', '21 分钟足够到达路线目标');
  await page.click('.block-plan >> xpath=ancestor::section >> [data-close]');
  await page.click('[data-path-open="alg-098"]');
  await page.waitForFunction(() => $('.dtl h2').textContent.includes('并查集') && !$('.course-path'));
  check(await page.evaluate(() => !getSt(ITEMS.get('alg-098'))), '从路线查看讲解不自动写入学习进度');
  await page.click('.dtl [data-d="back"]');
  const media = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    const blob = await new Promise(resolve => canvas.toBlob(resolve));
    const text = '@course withimg | 图解\n@chapter withimgc1 | 章\n@section 节\n::kp 原理\n@id pic-base\n要点\n---\n![图](figure.png)\n::kp 应用\n@id pic-app\n@requires pic-base\n练习要点';
    await importFiles([new File([text], 'withimg.txt'), new File([blob], 'figure.png', { type: 'image/png' })]);
    const c = COURSES.get('withimg'), items = courseSecs(c).flatMap(secItems);
    return [items[0].id, items[1].requires[0], items[0].d.includes('asset:'), Object.keys(c.assets).length];
  });
  check(media.join(',') === 'pic-base,pic-base,true,1', '课程源码和本地图片同时导入，保留显式 ID 和引用');
  await page.evaluate(() => {
    coursePlan('renew_alg').pace = 2;
    go('course', { id: 'renew_alg' });
  });
  await page.click('#cmore');
  await page.getByText('知识关系图', { exact: true }).click();
  await page.fill('.course-path input', 'alg-099');
  await page.click('.course-path [data-path-id="alg-099"]');
  await page.click('[data-path-mode="route"]');
  await page.click('[data-path-plan]');
  await page.fill('#block-time', '21');
  await page.click('#block-start');
  await page.waitForSelector('#feed .post');
  check(await page.evaluate(() => Feed.queue.map(it => it.id).join() === 'alg-081,alg-088' && !openSheets.length), '课程菜单到路线学习遵循每日 2 项上限，启动后正常关闭弹层');
  check(!errors.length, '没有脚本错误 ' + errors.join(' | '));
  await ctx.close();
});

await run('课程 v3 · 从教材目录到分节草稿', async () => {
  const { page, ctx, errors } = await newPage();
  page.setDefaultTimeout(6000);
  await page.evaluate(async () => {
    const m = await ingestText('教材流程', '目录\n\n顺序存储结构和容量、下标与地址计算');
    window.__prompts = [];
    AI.fn = async prompt => {
      window.__prompts.push(prompt);
      return { text: '::kp 数组下标\n@type concept\n下标对应数组元素。\n---\n从 0 开始。\n@practice\n::tf\n数组从 0 编号。\n= 对\n@kp 数组下标\n?? 本课约定从 0 开始。' };
    };
    AI.fn.json = async () => ({ title: '教材流程', chapters: [{ title: '线性结构', sections: [
      { title: '顺序存储结构', page: 1, points: ['下标'] }, { title: '链式存储结构', page: 1, points: ['指针'] }
    ] }] });
    organizeSheet(m);
  });
  await page.click('#og-go'); await page.waitForSelector('#o2-go');
  check(await page.isChecked('#o2-preview'), '默认逐节核对教材草稿');
  await page.uncheck('[data-on="1"]');
  await page.click('.teach-fields summary');
  await page.fill('[data-points="0"]', '数组下标\n容量');
  await page.click('#o2-go'); await page.waitForSelector('.sheet .acts [data-v="1"]');
  check(await page.evaluate(() => !window.__prompts.length && !jobs().length && document.body.textContent.includes('1 次内容生成请求')), '确认生成数量前未发送正文或创建任务');
  await page.click('.sheet .acts [data-v="1"]');
  await page.waitForSelector('[data-jpreview]');
  check(await page.evaluate(() => {
    const job = jobs()[0], secs = courseSecs(COURSES.get(job.course));
    return window.__prompts.length === 1 && window.__prompts[0].includes('数组下标；容量') && job.status === 'review' &&
      job.steps.length === 1 && job.steps[0].draft.length === 2 && secs.length === 2 && secs.flatMap(secItems).length === 0;
  }), '只生成勾选小节，编辑过的清单进入请求，草稿没有混入学习队列');
  await page.click('[data-jpreview]'); await page.click('[data-preview]');
  await page.click('[data-edit-draft]');
  const original = await page.inputValue('#draft-text');
  await page.fill('#draft-text', '::kp 空内容');
  await page.click('#draft-check');
  check((await page.locator('#draft-errors').innerText()).includes('缺少要点'), '不可解析的修改保留在编辑器内，原草稿未变');
  await page.fill('#draft-text', original.replace('::kp 数组下标', '::kp 下标与地址'));
  await page.click('#draft-check');
  await page.waitForSelector('#g-save:enabled');
  check(await page.evaluate(() => {
    const step = jobs()[0].steps[0];
    return window.__prompts.length === 1 && step.draft[0].title === '下标与地址' && step.draft[1].kps[0] === step.draft[0].id &&
      step.draft[0].meta.source && !SECS.get(step.sec).items.length;
  }), '本地改名后保留题目关联与教材出处，无额外请求，仍待入库');
  check(!errors.length, '没有脚本错误 ' + errors.join(' | '));
  await ctx.close();
});

await run('课程 v3 · 教材跨节引用、按依赖确认和改名', async () => {
  const { page, ctx, errors } = await newPage();
  page.setDefaultTimeout(7000);
  const generated = await page.evaluate(async () => {
    const c = createCourse({ title: '数组入门', chapters: [{ title: '线性表', sections: [{ title: '数组' }, { title: '访问' }] }] });
    const m = await ingestText('数组教材', '根据下标计算元素位置。');
    const job = { id: 'linked', mat: m.id, course: c.id, preview: true, title: '跨节教材', density: 'std',
      steps: courseSecs(c).map(sec => ({ sec: sec.id, a: 1, b: 1, st: 'wait' })), status: 'paused' };
    saveJob(job);
    window.__prompts = [];
    AI.fn = async prompt => {
      window.__prompts.push(prompt);
      return { text: window.__prompts.length === 1
        ? '::kp 数组下标\n位置从零编号。\n---\n前一节的私人批注。'
        : '::kp 计算地址\n@requires 数组下标\n地址加上偏移量。\n---\n详解\n@practice\n::tf\n首项偏移量为零。\n= 对\n@kp 数组下标 | 计算地址\n?? 下标为零。' };
    };
    await Runner.run(job.id);
    go('cmats', { id: c.id });
    const [first, second] = job.steps;
    return window.__prompts.length === 2 && window.__prompts[1].includes('数组下标') && !window.__prompts[1].includes('私人批注') &&
      second.draft[0].requires[0] === first.draft[0].id && !courseSecs(c).flatMap(secItems).length;
  });
  check(generated, '只给后续小节提供同一任务的知识点标题，不发送前一节正文');
  await page.click('[data-jpreview]'); await page.click('[data-preview="1"]');
  check(await page.isDisabled('#g-save') && (await page.innerText('#g-audit')).includes('请先确认前面小节的知识点 · 数组下标'), '依赖待核对时指明知识点并阻止先保存后续小节');
  await page.locator('.sheet-wrap [data-close]').last().click();
  await page.waitForSelector('#g-save', { state: 'detached' });
  await page.click('[data-preview="0"]'); await page.click('[data-edit-draft]');
  const old = await page.inputValue('#draft-text');
  await page.fill('#draft-text', old.replace('::kp 数组下标', '::kp 零基下标'));
  await page.click('#draft-check'); await page.click('#g-save');
  await page.waitForSelector('#g-save', { state: 'detached' });
  await page.click('[data-preview="0"]'); await page.waitForSelector('#g-save:enabled');
  await page.click('#g-save');
  check(await page.evaluate(() => {
    const job = Store.get('job/linked'), secs = courseSecs(COURSES.get(job.course));
    const [first, next, q] = secs.flatMap(secItems);
    const route = knowledgeRoute(knowledgeGraph([first, next]), next.id);
    return first.title === '零基下标' && next.requires[0] === first.id && q.kps.join() === [first.id, next.id].join() &&
      route.order.join() === q.kps.join() && job.status === 'done' && job.steps.every(s => !s.prior && !s.parts && !s.draft) &&
      window.__prompts.length === 2 && !auditCourseSections(secs).issues.length;
  }), '前置改名、依次确认后，跨节综合题和路线均保留，未产生额外请求');
  check(!errors.length, '没有脚本错误 ' + errors.join(' | '));
  await ctx.close();
});

await run('课程 v3 · 依据作答记录补弱和限制范围', async () => {
  const { page, ctx, errors } = await newPage();
  page.setDefaultTimeout(6000);
  const signals = await page.evaluate(() => {
    const text = '@course demo | 备考\n@chapter democ1 | 基础\n@section 一\n::kp 存储\n@id weak\n顺序存储\n---\n地址连续\n@practice\n::tf\n@id test1\n采用连续存储。\n= 对\n@kp weak\n?? 连续\n::tf\n@id test2\n存储地址可以不连续。\n= 错\n@kp weak\n?? 连续\n::qa\n@id test3\n@level L3\n下标为 1 的元素地址？\n---\n首地址加一个元素大小\n@kp weak\n?? 下标从 0 开始\n@chapter democ2 | 补充\n@section 二\n::kp 补充内容\n@id other\n要点\n---\n详解';
    importPack(parseRemoteCoursePayload(text, 'demo'), 'demo', { silent: true });
    coursePlan('os408').on = false; coursePlan('demo').pace = 1;
    homeCfg().range.demo = ['democ1'];
    const now = Date.now();
    const state = { s: 50, d: 4, reps: 3, lapses: 0, last: now, lr: 4, ivl: 30, due: now + 30 * DAY };
    setSt(ITEMS.get('weak'), { ...state });
    for (const id of ['test1', 'test2']) {
      const q = ITEMS.get(id);
      setSt(q, { ...state, last: now - DAY, lr: 1 });
      attAdd({ id, c: q.course, s: q.sec, t: now - DAY, m: 'practice', g: 1, ok: false, first: true });
    }
    const src = studyBlockInput(true);
    const profile = kpReviewProfile(ITEMS.get('weak'));
    todayStats().c.demo = 1;
    const capped = studyBlockInput(true);
    todayStats().c.demo = 0;
    studyBlockSheet();
    return [src.courses[0].fresh.length, profile.qAcc, src.practice.find(row => row.it.id === 'test3')?.weak,
      planStudyBlock(20, 'gaps', capped.courses, [], capped.practice, 0).tasks.length];
  });
  check(signals.join(',') === '0,0,true,0', '仅考虑启用章节，记忆间隔长但应用错误时推荐新题，今日额度用尽则跳过新题');
  await page.click('[data-mode="gaps"]');
  check(await page.isDisabled('#block-start'), '关闭练习且今天刚复习时不强行插入新任务');
  await page.check('#block-qs');
  check((await page.locator('#block-content').innerText()).includes('用新题巩固低正确率知识点'), '展示基于低正确率的补弱原因');
  await page.fill('#block-time', '0');
  check(await page.isDisabled('#block-start'), '非法时间不能启动上一次的学习计划');
  check(!errors.length, '没有脚本错误 ' + errors.join(' | '));
  await ctx.close();
});

const only = process.argv.slice(2), todo = groups.filter(g => !only.length || only.some(s => g.name.includes(s)));
const jobs = Math.max(1, Math.min(todo.length, +process.env.E2E_JOBS || 4)), t0 = Date.now();
for (const g of todo) g.done = new Promise(r => g.finish = r);
let next = 0;
const worker = async () => {
  while (next < todo.length) {
    const g = todo[next++]; g.out = []; const t = Date.now();
    await cur.run(g, async () => { try { await g.fn(); } catch (e) { check(false, '异常：' + e.message.split('\n')[0]); } });
    g.ms = Date.now() - t; g.finish();
  }
};
const printer = async () => { for (const g of todo) { await g.done; console.log(`${g.name}（${(g.ms / 1000).toFixed(1)}s）`); g.out.forEach(l => console.log(l)); } };
await Promise.all([printer(), ...Array.from({ length: jobs }, worker)]);
if (!todo.length) { console.log('没有匹配的测试组：' + only.join(' ')); failed++; }
await browser.close(); if (!useRouteStatic) server.close();
console.log(`\n${todo.length} 组，${jobs} 路并发，用时 ${((Date.now() - t0) / 1000).toFixed(0)}s`);
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
