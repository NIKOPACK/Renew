import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arb, forAll, forAllAsync, loadSrc } from './prop.mjs';

function makeLs(backing = new Map()) {
  return {
    getItem: k => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => backing.set(k, String(v)),
    removeItem: k => backing.delete(k),
  };
}

function makeFakeIndexedDB(backing = new Map(), opts = { failPut: false, abortTx: false }) {
  const mkReq = () => ({ result: undefined, onsuccess: null, onerror: null });
  const db = {
    objectStoreNames: { contains: () => true },
    transaction(st, mode) {
      const listeners = [];
      const tx = {
        error: new Error(opts.abortTx ? 'QuotaExceededError' : 'IDBError'),
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore() {
          return {
            put(v, k) {
              const req = mkReq();
              listeners.push(() => {
                if (opts.abortTx || (typeof opts.failPut === 'function' ? opts.failPut(k, v) : opts.failPut)) {
                  tx.onabort?.();
                } else {
                  backing.set(String(k), structuredClone(v));
                  req.result = k;
                  tx.oncomplete?.();
                }
              });
              return req;
            },
            delete(k) {
              const req = mkReq();
              listeners.push(() => {
                backing.delete(String(k));
                tx.oncomplete?.();
              });
              return req;
            },
            getAllKeys() {
              const req = mkReq();
              req.result = [...backing.keys()];
              return req;
            },
            getAll() {
              const req = mkReq();
              req.result = [...backing.values()].map(v => structuredClone(v));
              return req;
            },
          };
        },
      };
      queueMicrotask(() => {
        if (listeners.length) listeners.forEach(fn => fn());
        else if (opts.abortAll) tx.onabort?.();
        else tx.oncomplete?.();
      });
      return tx;
    },
  };
  return {
    open() {
      const r = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => r.onsuccess?.());
      return r;
    },
  };
}

function bootWebSession(idbBacking, lsBacking, idbOpts = {}) {
  const listeners = new Map();
  const doc = {
    visibilityState: 'visible',
    documentElement: { dataset: {}, classList: { add() {} } },
    addEventListener(ev, fn) { (listeners.get(ev) || listeners.set(ev, []).get(ev)).push(fn); },
  };
  const g = loadSrc(['000-util.js', '005-store.js', 'src/platform/common.js'], {
    window: { Capacitor: null },
    document: doc,
    addEventListener(ev, fn) { (listeners.get(ev) || listeners.set(ev, []).get(ev)).push(fn); },
    localStorage: makeLs(lsBacking),
    indexedDB: makeFakeIndexedDB(idbBacking, idbOpts),
    navigator: {},
    Platform: {},
    setTimeout: (fn, ms, ...a) => { const t = globalThis.setTimeout(fn, ms, ...a); t.unref?.(); return t; },
  });
  return {
    g,
    trigger: ev => { for (const fn of listeners.get(ev) || []) fn(); },
  };
}

test('属性[3556360/7968c96/0aec795]：WebDocs 在 IDB 中止/满额重启/删写竞态/pagehide 下永不丢新数据且不复活已删文档', async () => {
  const opGen = r => ({
    ops: arb.array(r2 => ({
      kind: r2.pick(['write', 'drop', 'flush']),
      key: r2.pick(['srs/c1', 'sec/s1', 'note/n1', 'app/state']),
      val: r2.int(1, 500),
      idbFails: r2.bool(0.55),
    }), 5, 16)(r),
    stillFullOnBoot: r.bool(0.5),
    triggerPagehideBeforeRestart: r.bool(0.6),
  });

  await forAllAsync(opGen, async ({ ops, stillFullOnBoot, triggerPagehideBeforeRestart }) => {
    const idbBacking = new Map([['app/state', { v: 2, _t: 1 }], ['srs/keep', { c: { k0: { reps: 1 } }, _t: 1 }]]);
    const lsBacking = new Map();
    const idbOpts = { failPut: false, abortTx: false };
    const model = new Map([['app/state', { v: 2, _t: 1 }], ['srs/keep', { c: { k0: { reps: 1 } }, _t: 1 }]]);
    let seqT = 10;

    let sess = bootWebSession(idbBacking, lsBacking, idbOpts);
    await sess.g.WebDocs.loadDocs();

    for (const op of ops) {
      idbOpts.abortTx = op.idbFails;
      if (op.kind === 'write') {
        const doc = { v: op.val, _t: ++seqT };
        sess.g.WebDocs.writeDoc(op.key, doc);
        model.set(op.key, doc);
      } else if (op.kind === 'drop') {
        sess.g.WebDocs.dropDoc(op.key);
        model.delete(op.key);
      } else {
        await sess.g.WebDocs.flush();
      }
    }

    if (triggerPagehideBeforeRestart) {
      idbOpts.abortTx = true; // 模拟页面关闭/刷新瞬间新建的 IDB 事务被中止
      sess.trigger('pagehide');
    } else {
      idbOpts.abortTx = false;
      await sess.g.WebDocs.flush();
    }

    // 第一次重启：如果存储仍满，迁不进去的留在 localStorage，但原有 IDB 数据绝不能丢失
    const boot1Opts = { abortTx: stillFullOnBoot };
    const sess1 = bootWebSession(idbBacking, lsBacking, boot1Opts);
    const docs1 = structuredClone(await sess1.g.WebDocs.loadDocs());
    assert.deepEqual(docs1['srs/keep'], { c: { k0: { reps: 1 } }, _t: 1 }, '已有 IDB 文档不得因迁回失败而丢失');

    // 验证如果最后一步通过 pagehide 兜底或 flush 落盘，所有模型中的文档都与最新 _t 一致，且已删除文档不复活
    if (triggerPagehideBeforeRestart || !stillFullOnBoot) {
      for (const [k, want] of model) {
        assert.deepEqual(docs1[k], want, `key ${k} mismatch after reboot`);
      }
      for (const k of Object.keys(docs1)) {
        assert.ok(model.has(k), `deleted key ${k} resurrected`);
      }
    }

    // 空间腾出后再次重启：所有遗留 localStorage 文档必须迁回 IDB 并清空 keys
    const sess2 = bootWebSession(idbBacking, lsBacking, { abortTx: false });
    const docs2 = structuredClone(await sess2.g.WebDocs.loadDocs());
    assert.equal(lsBacking.has('xl:keys'), false);
    for (const [k, want] of model) assert.deepEqual(docs2[k], want, `key ${k} missing after final recovery`);
    for (const k of Object.keys(docs2)) assert.ok(model.has(k), `deleted key ${k} resurrected on final recovery`);
  }, { runs: 60 });
});

function bootNativeFS(filesMap, opts = { failTmp: false, failRename: false, failDirect: false, webLs: new Map() }) {
  const activePerPath = new Map();
  let maxConcurrentFlushes = 0;
  const fs = {
    async readdir({ path: dir }) {
      const prefix = dir + '/';
      return { files: [...filesMap.keys()].filter(k => k.startsWith(prefix)).map(k => ({ name: k.slice(prefix.length) })) };
    },
    async mkdir() {},
    async readFile({ path: p }) {
      if (!filesMap.has(p)) throw new Error('ENOENT');
      return { data: filesMap.get(p) };
    },
    async writeFile({ path: p, data }) {
      if (p.endsWith('.tmp')) {
        const cur = (activePerPath.get(p) || 0) + 1;
        activePerPath.set(p, cur);
        maxConcurrentFlushes = Math.max(maxConcurrentFlushes, cur);
        await new Promise(r => setTimeout(r, 2));
        activePerPath.set(p, (activePerPath.get(p) || 1) - 1);
        if (typeof opts.failTmp === 'function' ? opts.failTmp(p) : opts.failTmp) throw new Error('ENOSPC');
      } else if (typeof opts.failDirect === 'function' ? opts.failDirect(p) : opts.failDirect) {
        throw new Error('ENOSPC');
      }
      filesMap.set(p, data);
    },
    async rename({ from, to }) {
      if (typeof opts.failRename === 'function' ? opts.failRename(from, to) : opts.failRename) throw new Error('EXDEV');
      if (!filesMap.has(from)) throw new Error('ENOENT');
      filesMap.set(to, filesMap.get(from));
      filesMap.delete(from);
    },
    async deleteFile({ path: p }) { filesMap.delete(p); },
  };
  const g = loadSrc(['000-util.js', '005-store.js', 'src/platform/common.js', 'src/platform/device.js'], {
    window: { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { Filesystem: fs } } },
    document: { documentElement: { dataset: {}, classList: { add() {} } }, addEventListener() {}, visibilityState: 'visible' },
    addEventListener() {},
    localStorage: makeLs(opts.webLs),
    indexedDB: makeFakeIndexedDB(new Map()),
    navigator: {},
    matchMedia: () => ({ matches: false }),
    aiConfigProblem: () => null,
    AIClient: { create: () => () => {} },
    Blob,
    URL,
    setTimeout: (fn, ms, ...a) => { const t = globalThis.setTimeout(fn, ms, ...a); t.unref?.(); return t; },
  });
  return { g, getMaxConcurrent: () => maxConcurrentFlushes };
}

test('属性[3556360/7968c96]：NativeFS 严格串行写入、.tmp 恢复、.bad 保留、不覆盖坏文件、失败指数退避', async () => {
  const gen = arb.record({
    corruptValidTmp: arb.bool(),
    corruptNoTmp: arb.bool(),
    hasStaleWebDoc: arb.bool(),
    writes: arb.array(arb.record({ key: arb.pick(['srs/c1', 'note/n1']), v: arb.int(1, 100) }), 2, 6),
    failBoth: arb.bool(0.4),
  });

  await forAllAsync(gen, async ({ corruptValidTmp, corruptNoTmp, hasStaleWebDoc, writes, failBoth }) => {
    const filesMap = new Map();
    if (corruptValidTmp) {
      filesMap.set('docs/' + encodeURIComponent('srs/rec') + '.json', '{broken json');
      filesMap.set('docs/' + encodeURIComponent('srs/rec') + '.json.tmp', JSON.stringify({ c: { k: { reps: 7 } }, _t: 55 }));
    }
    if (corruptNoTmp) {
      filesMap.set('docs/' + encodeURIComponent('note/bad1') + '.json', '{broken without tmp');
    }
    const webLs = new Map();
    if (hasStaleWebDoc) {
      webLs.set('xl:keys', JSON.stringify(['srs/stale']));
      webLs.set('xl:d:srs/stale', JSON.stringify({ c: { old: 1 }, _t: 1 }));
    }
    const opts = { failTmp: failBoth, failRename: false, failDirect: failBoth, webLs };
    const { g, getMaxConcurrent } = bootNativeFS(filesMap, opts);

    const loaded = structuredClone(await g.NativeFS.loadDocs());
    if (corruptValidTmp) {
      assert.deepEqual(loaded['srs/rec'], { c: { k: { reps: 7 } }, _t: 55 });
      assert.ok([...filesMap.keys()].some(k => k.includes('srs%2Frec.json') && k.endsWith('.bad')));
    }
    if (corruptNoTmp) {
      assert.equal(loaded['note/bad1'], undefined);
      assert.ok([...filesMap.keys()].some(k => k.includes('note%2Fbad1.json') && k.endsWith('.bad')));
    }
    if (corruptValidTmp || corruptNoTmp) {
      assert.equal(loaded['srs/stale'], undefined, 'docs 目录有 json 文件时绝不能误当成首次迁移盖掉原生状态');
    }

    // 触发并发 flush：必须严格串行执行，且失败时放回队列按退避重试、写入成功时清零退避
    for (const w of writes) g.NativeFS.writeDoc(w.key, { v: w.v, _t: w.v });
    await Promise.all([g.NativeFS.flush(), g.NativeFS.flush()]);
    assert.ok(getMaxConcurrent() <= 1, `concurrent tmp writes detected: ${getMaxConcurrent()}`);
    if (failBoth) {
      assert.ok(g.NativeFS.wait >= 2000 && g.NativeFS.wait <= 60000);
      assert.ok(g.NativeFS.pending.size > 0);
      // 期间有新写入时，新写入保留在 pending 并以 400ms timer 为准
      g.NativeFS.writeDoc('srs/c1', { v: 999, _t: 999 });
      opts.failTmp = false; opts.failDirect = false;
      await g.NativeFS.flush();
      assert.equal(g.NativeFS.wait, 0);
      assert.equal(JSON.parse(filesMap.get('docs/' + encodeURIComponent('srs/c1') + '.json')).v, 999);
    } else {
      assert.equal(g.NativeFS.wait, 0);
    }
    clearTimeout(g.NativeFS.timer);
  }, { runs: 35 });
});

test('属性[2f9248e/4dc2113]：mergeLog 保留并集、字段更丰富者优先、按时间排序、_t 取最大值', () => {
  const g = loadSrc(['000-util.js', '005-store.js'], {
    document: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Platform: {},
  });
  const recGen = r => {
    const isAsk = r.bool();
    const t = r.int(1, 50) * 1000;
    const base = isAsk
      ? { id: 'q' + r.int(1, 8), src: r.pick(['card', 'chat']), t }
      : { id: 'it' + r.int(1, 8), t, k: r.bool() ? 'a' : '' };
    if (r.bool()) base.cause = r.pick(['calc', 'concept', 'slip']);
    if (r.bool()) base.ms = r.int(100, 9000);
    if (r.bool()) base.why = '原因';
    return base;
  };
  forAll(
    arb.record({
      a: arb.array(recGen, 0, 12),
      at: arb.int(0, 100),
      b: arb.array(recGen, 0, 12),
      bt: arb.int(0, 100),
    }),
    ({ a, at, b, bt }) => {
      const m = g.mergeLog({ a, _t: at }, { a: b, _t: bt });
      assert.equal(m._t, Math.max(at, bt));
      const key = r => r.id && /^q/.test(r.id) && r.src ? r.id : (r.id || r.s) + '|' + r.t + '|' + (r.k || '');
      const union = new Map();
      for (const r of [...b, ...a]) {
        const k = key(r), prev = union.get(k);
        if (!prev || Object.keys(r).length >= Object.keys(prev).length) union.set(k, r);
      }
      assert.equal(m.a.length, union.size);
      for (let i = 1; i < m.a.length; i++) assert.ok(m.a[i - 1].t <= m.a[i].t);
      for (const r of m.a) assert.equal(Object.keys(r).length, Object.keys(union.get(key(r))).length);
    },
    { runs: 100 },
  );
});
