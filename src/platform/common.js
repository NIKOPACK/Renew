/* ============ 平台公共部分（网页存储、震动） ============ */
/* 各平台文件定义同一个 Platform 对象，核心代码只通过它访问存储、文件、AI、保存、震动和通知：
   init() / started()                      启动前后的钩子
   loadDocs() / writeDoc / dropDoc / saveKeys / flush   学习数据（文档）的本机持久化
   cloudDb() / cloudFiles() / cloudBlob(id)  可选的云端数据库与文件（只有 claude.ai 有）
   blobs.put/get/del                         本机文件（资料原件、页面文本）
   ai()                                      返回 AI 调用函数（与 claude.ai sample 接口一致），不可用时为 null
   save(name, blob)                          保存/分享文件：true 已保存，false 用户取消，null 不支持
   haptic(kind) / notify / onTheme()         震动、本地通知、状态栏配色
   aiConfig / anConfig                       对话模型、分析模型的配置（API Key 只存在本机）；imgConfig 只用于清掉旧版本的图片模型配置 */
const CAP = window.Capacitor, NATIVE = !!(CAP && CAP.isNativePlatform && CAP.isNativePlatform());
const Plug = name => (CAP && CAP.Plugins && CAP.Plugins[name]) || null;
const b64ToBlob = (b64, type = '') => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };
const blobToB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
/* ---- 模型配置：App 存在原生 Preferences，网页存在 localStorage（不进学习数据、不进备份、不上云） ---- */
const LocalConf = (pref, ls) => ({
  async get() {
    try { if (NATIVE) { const r = await Plug('Preferences').get({ key: pref }); return r.value ? JSON.parse(r.value) : null; } } catch {}
    return lsGet(ls);
  },
  async set(cfg) {
    if (NATIVE) { try { await Plug('Preferences').set({ key: pref, value: JSON.stringify(cfg) }); return; } catch {} }
    lsSet(ls, cfg);
  }
});
const AIConfig = LocalConf('ai', 'aicfg'), ImgConfig = LocalConf('aiimg', 'imgcfg'), AnConfig = LocalConf('aian', 'ancfg'); // AnConfig：学情分析单独用的模型（可选）
const IDB = { // 网页环境的本机库：f 存二进制文件，d 存学习文档（保留早期库名 xueliu 以兼容已有数据）
  db: null,
  open() {
    return this.db ||= new Promise((res, rej) => {
      try {
        const r = indexedDB.open('xueliu', 2);
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('f')) db.createObjectStore('f');
          if (!db.objectStoreNames.contains('d')) db.createObjectStore('d');
        };
        r.onsuccess = () => res(r.result);
        r.onerror = () => { this.db = null; rej(r.error); };
      } catch (e) { this.db = null; rej(e); }
    });
  },
  async tx(mode, fn, st = 'f') {
    const db = await this.open();
    // 写入要等真正落盘才算完成（strict）；存储满等情况下事务会直接 abort，不 reject 的话调用方会一直等、也不会改存别处
    return new Promise((res, rej) => {
      const t = db.transaction(st, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined), req = fn(t.objectStore(st));
      t.oncomplete = () => res(req?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('IndexedDB 事务中止'));
    });
  },
  put(k, v, st = 'f') { return this.tx('readwrite', s => s.put(v, k), st); },
  get(k, st = 'f') { return this.tx('readonly', s => s.get(k), st); },
  del(k, st = 'f') { return this.tx('readwrite', s => s.delete(k), st); },
  async all(st = 'd') {
    const db = await this.open();
    return new Promise((res, rej) => {
      // 同一个事务里一次取出全部键和值（两者顺序一致），比游标逐条读快
      const t = db.transaction(st, 'readonly'), s = t.objectStore(st), ks = s.getAllKeys(), vs = s.getAll();
      t.oncomplete = () => { const out = {}; ks.result.forEach((k, i) => { out[String(k)] = vs.result[i]; }); res(out); };
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('IndexedDB 事务中止'));
    });
  }
};
const WebDocs = {
  idb: false, inflight: new Set(),
  // 写入先进待写表，400ms 后合并成一次写入（评分一次会改好几份文档），点击时不做序列化和写盘；页面隐藏时 flushAll 会立刻写完
  pend: new Map(), tm: 0,
  gen: new Map(), // 每个文档的写入 / 删除次数：写失败时用它判断期间有没有更新的写入或删除，有就不再存这份旧的
  _drain() {
    clearTimeout(WebDocs.tm); WebDocs.tm = 0;
    for (const [p, o] of WebDocs.pend) { const g = WebDocs.gen.get(p); WebDocs._track(IDB.put(p, o, 'd').catch(() => { if (WebDocs.gen.get(p) === g) WebDocs.lsKeep(p, o); })); }
    WebDocs.pend.clear();
  },
  _track(p) { WebDocs.inflight.add(p); p.finally(() => WebDocs.inflight.delete(p)); return p; },
  async loadDocs() {
    const lsDocs = {};
    for (const k of (lsGet('keys') || [])) { const v = lsGet('d:' + k); if (v) lsDocs[k] = v; }
    let out;
    try { out = await IDB.all('d'); } catch { WebDocs.idb = false; return lsDocs; }
    WebDocs.idb = true;
    // localStorage 里的文档（旧版本的数据，或 IndexedDB 写失败时存的）比 IndexedDB 里的新就迁回去。
    // 某份迁不进去（比如存储还是满的）就留在 localStorage 等下次启动再迁，IndexedDB 里的其他数据照常载入
    const left = [];
    await Promise.all(Object.entries(lsDocs).map(async ([k, v]) => {
      if (out[k] && (v._t || 0) <= (out[k]._t || 0)) return lsDel('d:' + k);
      out[k] = v;
      try { await IDB.put(k, v, 'd'); lsDel('d:' + k); } catch { left.push(k); }
    }));
    if (left.length) lsSet('keys', left); else if (Object.keys(lsDocs).length || lsGet('keys')) lsDel('keys');
    return out;
  },
  writeDoc(p, o) {
    WebDocs.gen.set(p, (WebDocs.gen.get(p) || 0) + 1);
    if (WebDocs.idb) { WebDocs.pend.set(p, o); WebDocs.tm ||= setTimeout(WebDocs._drain, 400); }
    else lsSet('d:' + p, o);
  },
  dropDoc(p) {
    WebDocs.gen.set(p, (WebDocs.gen.get(p) || 0) + 1); WebDocs.pend.delete(p);
    if (WebDocs.idb) WebDocs._track(IDB.del(p, 'd').catch(() => {}));
    lsDel('d:' + p);
  },
  saveKeys(keys) { if (!WebDocs.idb) lsSet('keys', keys); },
  // IndexedDB 写入失败时改存 localStorage，并登记到 keys：下次启动 loadDocs 按 keys 读回来，比 IndexedDB 里的新就迁回去
  lsKeep(p, o) { lsSet('d:' + p, o); const ks = lsGet('keys') || []; if (!ks.includes(p)) lsSet('keys', [...ks, p]); },
  // 页面要关了或切到后台（刷新、跳走、关标签页）：这时新开的 IndexedDB 事务可能被中止，待写的文档先同步存一份到 localStorage，下次启动取 _t 新的那份
  keepPend() { for (const [p, o] of WebDocs.pend) WebDocs.lsKeep(p, o); },
  async flush() { if (document.visibilityState === 'hidden') WebDocs.keepPend(); WebDocs._drain(); await Promise.all([...WebDocs.inflight]); }
};
addEventListener('pagehide', () => { WebDocs.keepPend(); WebDocs._drain(); });
const IdbBlobs = { put: (k, b) => IDB.put(k, b), get: k => IDB.get(k), del: k => IDB.del(k) };
const webHaptic = k => { if (navigator.vibrate) navigator.vibrate(k === 'bad' ? [16, 60, 16] : k === 'ok' ? 14 : 8); };
