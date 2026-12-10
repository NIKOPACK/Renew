import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arb, forAll, forAllAsync, loadSrc } from './prop.mjs';

function makeCourseHarness() {
  const docs = { 'app/state': null };
  const toasts = [];
  const state = {
    v: 2, plan: { courses: {}, maxReview: 200, retention: 0.9, extPerDay: 25 },
    sec: {}, cur: {}, stats: {}, checkins: {}, stars: {}, hidden: {}, hiddenCourses: {}, log: [],
  };
  docs['app/state'] = state;
  const g = loadSrc(
    ['000-util.js', '005-store.js', '010-state.js', '015-content.js', '020-fsrs.js', '025-derive.js', '035-dsl.js', '067-homecfg.js', '116-zip.js', '125-export.js', '130-import.js'],
    {
      TextEncoder,
      TextDecoder,
      Blob,
      URL,
      CompressionStream,
      DecompressionStream,
      document: {
        addEventListener() {},
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: () => ({ innerHTML: '', content: { firstElementChild: { className: '', textContent: '', remove() {} } } }),
        body: { append() {} },
      },
      PALETTE: ['#138a8a', '#2f7f9e', '#c05621'],
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      Platform: { writeDoc() {}, dropDoc() {}, saveKeys() {} },
      toast: msg => toasts.push(msg),
      plain: s => String(s || '').trim(),
      Nav: { tab: 'today', stack: [] },
      render() {},
      Motion: { haptic() {} },
      sheet: () => ({ body: {}, close() {} }),
      confirmBox: async () => true,
      busySheet: () => ({ msg() {}, s: { close() {} } }),
    },
  );
  Object.assign(g.Store.docs, docs);
  g.toast = msg => toasts.push(msg);
  return { g, toasts };
}

test('属性[5dac038/820c3ec]：h36 确定性处理 UTF-8，courseDSL → parseCourseDSL 无损往返保留结构与 @practice 边界', () => {
  const { g } = makeCourseHarness();
  forAll(
    arb.string('abcdefghijklmnopqrstuvwxyz中文αβ🚀0123456789 _-!?', 0, 50),
    s => {
      const h1 = g.h36(s);
      const h2 = g.h36(s);
      assert.equal(h1, h2);
      assert.match(h1, /^[0-9a-z]+$/);
    },
    { runs: 100 },
  );

  const courseGen = r => {
    const cid = 'c' + arb.safeId(2, 10)(r);
    const title = '课程_' + arb.safeId(2, 8)(r);
    const chCount = r.int(1, 3);
    const chapters = [];
    for (let ci = 0; ci < chCount; ci++) {
      const secCount = r.int(1, 3);
      const sections = [];
      for (let si = 0; si < secCount; si++) {
        const learnN = r.int(1, 3);
        const pracN = r.int(0, 3);
        const items = [];
        for (let k = 0; k < learnN; k++) {
          if (k === 0) items.push({ t: 'kp', title: `概念_${ci}_${si}_${k}`, imp: r.int(1, 3), q: '- 要点一\n- 要点二', d: '详细讲解' });
          else items.push({ t: 'tf', q: `随堂判断 ${ci}_${si}_${k}`, a: r.bool(), x: '判断解析' });
        }
        for (let k = 0; k < pracN; k++) {
          const ty = r.pick(['choice', 'multi', 'tf', 'cloze', 'qa']);
          if (ty === 'choice') items.push({ t: 'choice', pr: 1, q: `单选_${k}`, o: ['选项甲', '选项乙', '选项丙'], a: r.int(0, 2), x: '单选解析' });
          else if (ty === 'multi') items.push({ t: 'multi', pr: 1, q: `多选_${k}`, o: ['甲', '乙', '丙'], a: [0, 2], x: '多选解析' });
          else if (ty === 'tf') items.push({ t: 'tf', pr: 1, q: `判断_${k}`, a: r.bool(), x: '判断解析' });
          else if (ty === 'cloze') items.push({ t: 'cloze', pr: 1, q: `填空 {{关键答案${k}}} 完成`, x: '填空解析' });
          else items.push({ t: 'qa', pr: 1, q: `问答_${k}`, a: `参考答案_${k}`, x: '问答解析' });
        }
        sections.push({ id: `${cid}c${ci + 1}s${si + 1}`, title: `${ci + 1}.${si + 1} 节`, points: [], items });
      }
      chapters.push({ id: `${cid}c${ci + 1}`, title: `第${ci + 1}章`, sections });
    }
    return { id: cid, title, cat: '测试', color: '#2f5bea', desc: '说明', chapters };
  };

  forAll(courseGen, c1 => {
    const dsl = g.courseDSL(c1);
    const c2 = g.parseCourseDSL(dsl);
    assert.equal(c2._errors.length, 0, 'DSL errors: ' + c2._errors.join('; '));
    assert.equal(c2.id, c1.id);
    assert.equal(c2.chapters.length, c1.chapters.length);
    for (let ci = 0; ci < c1.chapters.length; ci++) {
      const s1s = c1.chapters[ci].sections, s2s = c2.chapters[ci].sections;
      assert.equal(s2s.length, s1s.length);
      for (let si = 0; si < s1s.length; si++) {
        const it1 = s1s[si].items, it2 = s2s[si].items;
        assert.equal(it2.length, it1.length);
        for (let k = 0; k < it1.length; k++) {
          assert.equal(it2[k].t, it1[k].t);
          assert.equal(Boolean(it2[k].pr), Boolean(it1[k].pr));
        }
      }
    }
  }, { runs: 60 });
});

test('属性[d9b3df6/5dac038/cb36491]：importPack / updateFromPack 过滤残缺卡片、清洗安全字段、忽略旧 cards 并保留 remote 与进度', () => {
  const gen = r => {
    const cid = 'c' + arb.safeId(3, 10)(r);
    const validItems = [
      { id: 'kp1', t: 'kp', title: '核心点', q: '- 要点' },
      { id: 'q1', t: 'choice', q: '选哪个', o: ['A', 'B'], a: 0, pr: 1 },
      { id: 'q2', t: 'multi', q: '多选', o: ['A', 'B', 'C'], a: [0, 1], pr: 1 },
      { id: 'q3', t: 'tf', q: '判断', a: true, pr: 1 },
    ];
    const malformed = arb.array(r2 => r2.pick([
      null,
      'not-an-obj',
      { id: 'bad1', t: 'choice', q: '缺选项' },
      { id: 'bad2', t: 'choice', q: '只有一个选项', o: ['A'], a: 0 },
      { id: 'bad3', t: 'multi', q: '选项不是数组', o: 'AB', a: [0] },
      { id: 'bad4', t: 'unknown_type', q: '未知题型' },
    ]), 1, 6)(r);
    const mixed = r.shuffle([...validItems, ...malformed]);
    return {
      cid,
      mixed,
      badColor: arb.xssPayload()(r),
      remoteUrl: `https://example.com/${cid}.json`,
    };
  };

  forAll(gen, ({ cid, mixed, badColor, remoteUrl }) => {
    const { g } = makeCourseHarness();
    const pack1 = {
      format: 'renew-course',
      v: 1,
      course: {
        id: cid,
        title: '外部课程',
        color: badColor,
        cards: [{ type: 'text', title: '废弃首页卡片', body: 'x' }],
        chapters: [{ id: 'ch1', title: '第一章', sections: [{ id: 's1', title: '第一节', items: mixed }] }],
      },
    };
    const res1 = g.importPack(pack1, 'ext', { silent: true, remote: { url: remoteUrl, at: 100 } });
    assert.ok(res1 && res1.id);
    const c = g.COURSES.get(res1.id);
    assert.match(c.color, /^#[0-9a-f]{6}$/i);
    assert.equal('cards' in c, false);
    assert.equal(c.remote?.url, remoteUrl);
    const sec = g.courseSecs(c)[0];
    assert.equal(sec.items.length, 4, 'only the 4 valid items must survive filtering');
    for (const it of sec.items) {
      assert.ok(g.TYPES.includes(it.t));
      if (it.t === 'choice' || it.t === 'multi') assert.ok(Array.isArray(it.o) && it.o.length >= 2);
    }

    // 给原题加上复习进度，再用新包原地更新，进度与 remote 来源必须保留且依然过滤残缺卡片
    const kp = sec.items.find(x => x.t === 'kp');
    g.srsDoc(c.id).c[kp.id] = { reps: 3, ivl: 12, s: 12, d: 5, last: 1000, due: 2000, lapses: 0, lr: 3 };
    const pack2 = {
      format: 'renew-course',
      v: 1,
      course: {
        id: cid,
        title: '外部课程 v2',
        chapters: [{ id: 'ch1', title: '第一章', sections: [{ id: 's1', title: '第一节', items: [...mixed] }] }],
      },
    };
    g.importPack(pack2, 'ext', { silent: true, remote: { url: remoteUrl, at: 200 } });
    const updated = g.COURSES.get(c.id);
    assert.equal(updated.title, '外部课程 v2');
    assert.equal(updated.remote?.at, 200);
    assert.equal(g.courseSecs(updated)[0].items.length, 4);
    assert.equal(g.srsDoc(c.id).c[kp.id]?.reps, 3);
  }, { runs: 50 });
});

test('属性[d9b3df6]：updateRemoteCourse 拒绝任意非 http(s) 协议链接', async () => {
  const { g, toasts } = makeCourseHarness();
  await forAllAsync(
    arb.pick(['javascript:alert(1)', 'file:///etc/passwd', 'data:text/plain,hi', 'ftp://example.com/a.json', 'chrome://settings']),
    async badUrl => {
      toasts.length = 0;
      await g.updateRemoteCourse({ id: 'c1', title: '课', remote: { url: badUrl } });
      assert.ok(toasts.some(t => /链接无效/.test(t)));
    },
    { runs: 10 },
  );
});

test('属性[116-zip]：Zip 打包解包对任意 UTF-8 路径与二进制数据往返一致，拦截路径穿越并忽略 __MACOSX', async () => {
  const g = loadSrc(['116-zip.js'], { TextEncoder, TextDecoder, Blob, CompressionStream, DecompressionStream });
  const entryGen = r => {
    const n = r.int(1, 5);
    const entries = [];
    for (let i = 0; i < n; i++) {
      const name = (r.bool() ? '目录/' : '') + `文件_${i}_${arb.safeId(1, 6)(r)}.` + r.pick(['md', 'txt', 'png']);
      const isBin = name.endsWith('.png');
      const data = isBin
        ? Uint8Array.from({ length: r.int(4, 64) }, () => r.int(0, 255))
        : ('温新课程内容_' + i + ' ').repeat(r.int(1, 30));
      entries.push({ name, data, store: isBin || r.bool() });
    }
    return entries;
  };
  await forAllAsync(entryGen, async entries => {
    const blob = await g.Zip.pack([...entries, { name: '__MACOSX/._junk', data: 'ignored' }]);
    const unpacked = await g.Zip.unpack(await blob.arrayBuffer());
    assert.equal(unpacked.has('__MACOSX/._junk'), false);
    assert.equal(unpacked.size, entries.length);
    for (const e of entries) {
      const got = unpacked.get(e.name);
      assert.ok(got, `missing ${e.name}`);
      const want = typeof e.data === 'string' ? new TextEncoder().encode(e.data) : e.data;
      assert.deepEqual([...got], [...want]);
    }
  }, { runs: 40 });

  // 危险路径必须被拒绝
  await forAllAsync(
    arb.pick(['../evil.txt', 'a/../../evil.txt', 'a\\..\\b.txt']),
    async badPath => {
      const blob = await g.Zip.pack([{ name: badPath, data: 'x' }]);
      await assert.rejects(async () => g.Zip.unpack(await blob.arrayBuffer()), /不安全的路径/);
    },
    { runs: 10 },
  );
});

test('属性[c1712fb/cb36491]：migrateState 幂等迁移书签至收藏，migrateHomeCards 只在无目标日期时迁移未过期倒计时', () => {
  const { g } = makeCourseHarness();
  const gen = r => ({
    bms: arb.array(arb.safeId(2, 8), 0, 5)(r),
    existingStars: arb.array(arb.safeId(2, 8), 0, 3)(r),
    hasExistingTarget: r.bool(),
    futureDay: '2099-12-31',
    pastDay: '2020-01-01',
  });
  forAll(gen, ({ bms, existingStars, hasExistingTarget, futureDay, pastDay }) => {
    const m = g.defaultState();
    for (const id of existingStars) m.stars[id] = 1;
    if (bms.length) m.bookmarks = { c1: bms.map(it => ({ it })) };
    const firstChanged = g.migrateState(m);
    assert.equal(firstChanged, bms.length > 0);
    assert.equal('bookmarks' in m, false);
    for (const id of [...existingStars, ...bms]) assert.equal(m.stars[id], 1);
    assert.equal(g.migrateState(m), false, 'second migration must be a no-op');

    g.Store.docs['app/state'] = m;
    g.COURSES.set('c1', { id: 'c1', chapters: [] });
    if (hasExistingTarget) g.coursePlan('c1').target = '2090-01-01';
    g.migrateHomeCards([
      { type: 'count', course: 'c1', date: pastDay },
      { type: 'count', course: 'c1', date: futureDay },
      { type: 'text', course: 'c1', body: 'hi' },
    ]);
    assert.equal(g.coursePlan('c1').target, hasExistingTarget ? '2090-01-01' : futureDay);
  }, { runs: 60 });
});
