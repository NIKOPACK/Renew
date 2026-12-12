/* ============ 平台：独立 App（Capacitor 原生壳）与普通浏览器 ============ */
/* 原生环境：学习数据和文件写入 App 私有目录（Filesystem），保存走系统分享面板，震动/通知/返回键用原生插件。
   普通浏览器：数据存 localStorage + IndexedDB，保存走浏览器下载。
   两者的 AI 都使用用户自己填写的 API Key 直连模型服务（见 ai/clients.js）。
   插件通过 Capacitor 注入的 window.Capacitor.Plugins 访问，不需要打包器。 */
const APP_VERSION = '__VERSION__';
const isDarkUI = () => { const s = document.documentElement.dataset.skin; return s ? s === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const VENDOR = { pdf: 'vendor/pdf.min.js', pdfWorker: 'vendor/pdf.worker.min.js', mammoth: 'vendor/mammoth.browser.min.js', anthropic: 'vendor/anthropic-sdk.js' };

/* ---- 原生文件系统：学习数据每个文档一个 JSON 文件，先写临时文件再改名，避免写一半损坏 ---- */
const NativeFS = {
  D: 'DATA',
  docPath: p => 'docs/' + encodeURIComponent(p) + '.json',
  pending: new Map(), drops: new Set(), timer: 0, wait: 0,
  gen: new Map(), // 每个文档的写入 / 删除次数：写失败要放回队列时，用它判断期间有没有更新的内容
  async loadDocs() {
    const fs = Plug('Filesystem'), out = {};
    let files = [];
    try { files = (await fs.readdir({ path: 'docs', directory: this.D })).files || []; }
    catch { try { await fs.mkdir({ path: 'docs', directory: this.D, recursive: true }); } catch {} }
    const names = files.map(f => typeof f === 'string' ? f : f.name), json = names.filter(n => n.endsWith('.json'));
    const read = async name => JSON.parse((await fs.readFile({ path: 'docs/' + name, directory: this.D, encoding: 'utf8' })).data);
    await Promise.all(json.map(async name => {
      let p; try { p = decodeURIComponent(name.slice(0, -5)); } catch { return; }
      try { out[p] = await read(name); return; } catch {}
      // 读不出或内容损坏：先用上次写入留下的临时文件；坏文件改名保留（不再以 .json 结尾，不会被读到，也不会被之后的保存覆盖）
      let doc = null; if (names.includes(name + '.tmp')) try { doc = await read(name + '.tmp'); } catch {}
      try { await fs.rename({ from: 'docs/' + name, to: `docs/${name}.${Date.now()}.bad`, directory: this.D, toDirectory: this.D }); } catch {}
      if (doc) { out[p] = doc; this.writeDoc(p, doc); }
      console.warn(doc ? '文档损坏，已从临时文件恢复' : '文档损坏，原文件已改名保留', p);
    }));
    if (!json.length) Object.assign(out, await WebDocs.loadDocs()); // 首次启动：迁移浏览器里已有的数据
    return out;
  },
  writeDoc(p, o) { this.gen.set(p, (this.gen.get(p) || 0) + 1); this.drops.delete(p); this.pending.set(p, o); this.later(400); },
  dropDoc(p) { this.gen.set(p, (this.gen.get(p) || 0) + 1); this.pending.delete(p); this.drops.add(p); this.later(400); },
  saveKeys() {},
  later(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => { this.timer = 0; this.flush(); }, ms); },
  // 一次只跑一轮写入：上一轮还没写完时再开一轮，两轮会共用同一个 .tmp 文件，旧内容可能后写完、盖掉新内容
  busy: Promise.resolve(),
  flush() { clearTimeout(this.timer); this.timer = 0; return (this.busy = this.busy.then(() => this._flush()).catch(() => {})); },
  async _flush() {
    const fs = Plug('Filesystem'), jobs = [...this.pending].map(([p, o]) => [p, o, this.gen.get(p)]), dels = [...this.drops]; this.pending.clear(); this.drops.clear();
    let failed = false;
    await Promise.all([
      ...dels.map(p => fs.deleteFile({ path: this.docPath(p), directory: this.D }).catch(() => {})),
      ...jobs.map(async ([p, o, g]) => {
        const data = JSON.stringify(o), to = this.docPath(p), tmp = to + '.tmp'; // 到写文件时才序列化，点击时不做
        const requeue = () => { if (this.gen.get(p) === g) { this.pending.set(p, o); failed = true; } };
        try { await fs.writeFile({ path: tmp, data, directory: this.D, encoding: 'utf8', recursive: true }); }
        catch { requeue(); return; } // 临时文件写不进（如存储满了）就不碰正式文件，免得截断完好的旧数据
        try { await fs.rename({ from: tmp, to, directory: this.D, toDirectory: this.D }); }
        catch {
          try { await fs.writeFile({ path: to, data, directory: this.D, encoding: 'utf8', recursive: true }); await fs.deleteFile({ path: tmp, directory: this.D }).catch(() => {}); }
          catch { requeue(); } // 改名和直写都失败：保留完整的 .tmp 以便重启恢复，放回队列稍后重试
        }
      })
    ]);
    // 重试间隔逐次加倍，最长 1 分钟；这一轮期间又有新的写入时，它已经排了 400ms 后的一轮，失败的文档跟着一起重试
    if (failed) { this.wait = Math.min((this.wait || 1000) * 2, 60000); if (!this.timer) this.later(this.wait); }
    else if (jobs.length) this.wait = 0;
  },
  blobs: {
    async put(k, blob) { await Plug('Filesystem').writeFile({ path: 'blobs/' + k, data: await blobToB64(blob), directory: 'DATA', recursive: true }); lsSet('bt:' + k, blob.type || ''); },
    async get(k) { try { const r = await Plug('Filesystem').readFile({ path: 'blobs/' + k, directory: 'DATA' }); return b64ToBlob(r.data, lsGet('bt:' + k) || ''); } catch { return null; } },
    async del(k) { try { await Plug('Filesystem').deleteFile({ path: 'blobs/' + k, directory: 'DATA' }); } catch {} lsDel('bt:' + k); }
  }
};

/** @type {PlatformAPI} */
const Platform = {
  id: NATIVE ? 'app' : 'web', native: NATIVE, aiConfigurable: true,
  /* 首次启动请用户同意用户协议和隐私政策（应用商店要求）；不同意时 Android 退出 App，iOS 不允许主动退出 */
  needConsent: NATIVE, exit: NATIVE && CAP.getPlatform() === 'android' ? () => Plug('App')?.exitApp() : null,
  aiNeed: '先在「设置 → AI 服务」里填写 API Key', aiNeedShort: '先设置 AI 服务',
  cloudLabel: '', cloudSub: '', cloudNote: '',
  async init() {
    // 网页版：请浏览器把本站存储标为持久，空间紧张时不被自动清理。只在 Chromium 内核上调用（按使用情况自动决定、不弹窗；Firefox 会弹窗询问）
    if (!NATIVE) { if (navigator.userAgentData && navigator.storage?.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {}); return; }
    document.documentElement.classList.add('native', 'native-' + CAP.getPlatform());
  },
  started() {
    if (!NATIVE) return;
    const app = Plug('App');
    app?.addListener('backButton', () => {
      if (VizView.cur) return VizView.cur();
      const sh = $$('.sheet-wrap').filter(x => x.style.pointerEvents !== 'none').pop(); if (sh) return $('[data-close]', sh).click();
      if ($('.legal-gate')) return (app.minimizeApp || app.exitApp).call(app); // 还没同意协议：返回键只能离开 App
      if (Detail.cur) return Detail.cur();
      const b = $('#view [data-back]') || $('#view [data-close-s]') || $('#ch-back') || $('body > [data-navfix] [data-back], body > [data-navfix] [data-close-s]'); if (b) return b.click(); // 转场中返回栏临时在 body 上
      if (Nav.tab !== 'today') return go('today', {}, { tab: true });
      (app.minimizeApp || app.exitApp).call(app);
    });
    app?.addListener('appStateChange', ({ isActive }) => { if (!isActive) { Store.flushAll(); Reminder.sync(); } else if (Nav.stack[Nav.stack.length - 1]?.view === 'today') refresh(); });
    this.onTheme(); Reminder.sync();
    Plug('SplashScreen')?.hide?.();
  },
  onTheme() { if (NATIVE) Plug('StatusBar')?.setStyle({ style: isDarkUI() ? 'DARK' : 'LIGHT' }).catch(() => {}); },
  ...(NATIVE ? { loadDocs: () => NativeFS.loadDocs(), writeDoc: (p, o) => NativeFS.writeDoc(p, o), dropDoc: p => NativeFS.dropDoc(p), saveKeys() {}, flush: () => NativeFS.flush(), blobs: NativeFS.blobs } : { ...WebDocs, blobs: IdbBlobs }),
  cloudDb: async () => null, cloudFiles: async () => null,
  async cloudBlob() { throw new Error('这个文件不在这台设备上，请重新导入原文件'); },
  aiConfig: AIConfig, imgConfig: ImgConfig, anConfig: AnConfig,
  async ai() { const cfg = await AIConfig.get(); return cfg && !aiConfigProblem(cfg) ? AIClient.create(cfg) : null; },
  async save(name, blob) {
    if (NATIVE) {
      try {
        const r = await Plug('Filesystem').writeFile({ path: 'share/' + name, data: await blobToB64(blob), directory: 'CACHE', recursive: true });
        await Plug('Share').share({ title: name, files: [r.uri] }); return true;
      } catch (e) { return /cancel/i.test(e?.message || '') ? false : null; }
    }
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); return true;
  },
  haptic(k) {
    const hp = Plug('Haptics'); if (!NATIVE || !hp) return webHaptic(k);
    if (k === 'ok' || k === 'bad') hp.notification({ type: k === 'ok' ? 'SUCCESS' : 'ERROR' }).catch(() => {}); else hp.impact({ style: 'LIGHT' }).catch(() => {});
  },
  notify: NATIVE && Plug('LocalNotifications') ? {
    async permission() { const n = Plug('LocalNotifications'); let p = await n.checkPermissions(); if (p.display !== 'granted') p = await n.requestPermissions(); return p.display === 'granted'; },
    async cancelAll() { const n = Plug('LocalNotifications'), p = await n.getPending(); if (p.notifications?.length) await n.cancel({ notifications: p.notifications.map(x => ({ id: x.id })) }); },
    async schedule(list) { if (list.length) await Plug('LocalNotifications').schedule({ notifications: list.map(x => ({ id: x.id, title: x.title, body: x.body, schedule: { at: x.at, allowWhileIdle: true } })) }); }
  } : null
};
