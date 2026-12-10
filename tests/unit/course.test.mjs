import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const g = load(
  ['000-util.js', '015-content.js', '025-derive.js', '035-dsl.js', '116-zip.js', '125-export.js', '130-import.js'],
  {
    TextEncoder,
    TextDecoder,
    Blob,
    CompressionStream,
    DecompressionStream,
    URL,
    S: () => ({ hidden: {}, hiddenCourses: {}, sec: {}, stars: {}, cur: {}, checkins: {}, plan: { maxReview: 200 } }),
    getSt: () => null,
    plain: s => String(s || '').trim(),
    lsGet: () => null,
    lsSet: () => {},
  },
);

test('parseDSL：跳过 #! 注释、上限 3 颗星并保留随堂小测与 @practice 划分', () => {
  const src = [
    '#! 文件头注释',
    '::kp 核心概念 ★★★★★',
    '- 要点一',
    '---',
    '详解一',
    '::tf',
    '随堂判断题',
    '= 对',
    '?? 成立',
    '@practice',
    '::choice',
    '练习单选题',
    'A. 错',
    'B. 对',
    '= B',
    '?? 选 B',
  ].join('\n');
  const { items, errors } = g.parseDSL(src, 'c1s1');
  assert.equal(errors.length, 0);
  assert.equal(items.length, 3);
  assert.equal(items[0].imp, 3);
  assert.equal(items[1].pr, undefined); // 随堂小测
  assert.equal(items[2].pr, 1);         // 本节练习
});

test('courseDSL → parseCourseDSL：导出整课文本后再导入无损保留 @practice 与多文件 @course 续写', () => {
  const txt = [
    '#! 多文件整课测试',
    '@course alg | 算法导论 | #138a8a | 计算机 | 依据原书整理',
    '@chapter alg1 | 第1章 基础',
    '@section 1.1 插入排序',
    '::kp 循环不变式 ★★',
    '- 初始化、保持、终止',
    '---',
    '三步证明法',
    '::cloze',
    '循环不变式包含{{初始化}}、保持和终止。',
    '?? 三要素。',
    '@practice',
    '::tf',
    '插入排序最坏时间复杂度为 $O(n^2)$。',
    '= 对',
    '?? 逆序时每次都要比较到队首。',
    '@course alg',
    '@chapter alg2 | 第2章 分治',
    '@section 2.1 归并排序',
    '::kp 分治三步',
    '- 分解、解决、合并',
    '---',
    '时间复杂度 $O(n\\log n)$',
  ].join('\n');

  const c1 = g.parseCourseDSL(txt);
  assert.equal(c1.id, 'alg');
  assert.equal(c1.title, '算法导论');
  assert.equal(c1.desc, '依据原书整理');
  assert.equal(c1.chapters.length, 2);
  assert.equal(c1._errors.length, 0);

  // 通过 courseDSL 导出整课单一文本，再重新解析，确认随堂小测和本节练习边界不变
  const exported = g.courseDSL(c1);
  assert.equal(exported.match(/^@course /gm).length, 1);
  assert.match(exported, /^@practice$/m);
  const c2 = g.parseCourseDSL(exported);
  assert.equal(c2._errors.length, 0);
  const s1Items = c2.chapters[0].sections[0].items;
  assert.equal(s1Items.length, 3);
  assert.equal(s1Items[1].t, 'cloze');
  assert.equal(s1Items[1].pr, undefined);
  assert.equal(s1Items[2].t, 'tf');
  assert.equal(s1Items[2].pr, 1);
});

test('parseCourseDSL：收集格式错误到 _errors 而非静默丢弃', () => {
  const broken = [
    '@course errc | 错课 | #138a8a | 测试',
    '@chapter e1 | 第1章',
    '@section 1.1 测试节',
    '::choice',
    '缺答案的题',
    'A. 1',
    'B. 2',
    '?? 没写等号',
  ].join('\n');
  const c = g.parseCourseDSL(broken);
  assert.equal(c.chapters[0].sections[0].items.length, 0);
  assert.equal(c._errors.length, 1);
  assert.match(c._errors[0], /1\.1 测试节/);
});

test('parseRemoteSource：识别 GitHub 仓库、子目录、blob 单文件、简写与普通链接', () => {
  const r1 = g.parseRemoteSource('https://github.com/alice/renew-courses');
  assert.equal(r1.kind, 'github');
  assert.equal(r1.owner, 'alice');
  assert.equal(r1.repo, 'renew-courses');
  assert.equal(r1.path, '');

  const r2 = g.parseRemoteSource('https://github.com/alice/renew-courses/tree/main/packs');
  assert.equal(r2.kind, 'github');
  assert.equal(r2.branch, 'main');
  assert.equal(r2.path, 'packs');

  const r3 = g.parseRemoteSource('https://github.com/alice/renew-courses/blob/main/ds.renew.json');
  assert.equal(r3.kind, 'url');
  assert.equal(r3.url, 'https://raw.githubusercontent.com/alice/renew-courses/main/ds.renew.json');

  const r4 = g.parseRemoteSource('alice/renew-courses');
  assert.equal(r4.kind, 'github');
  assert.equal(r4.owner, 'alice');

  const r5 = g.parseRemoteSource('https://example.com/courses/catalog.json');
  assert.equal(r5.kind, 'url');
  assert.equal(r5.url, 'https://example.com/courses/catalog.json');

  assert.throws(() => g.parseRemoteSource('javascript:alert(1)'), /只支持/);
});

test('pickGitHubCourseFiles 与 parseCatalogJson：过滤非课程文件、优先 .renew.json 并解析相对路径', () => {
  const picked = g.pickGitHubCourseFiles([
    { type: 'file', name: 'README.md', download_url: 'https://raw/README.md', size: 100 },
    { type: 'file', name: 'ds.txt', download_url: 'https://raw/ds.txt', size: 200 },
    { type: 'file', name: 'ds.renew.json', download_url: 'https://raw/ds.renew.json', size: 300 },
    { type: 'file', name: 'os.txt', download_url: 'https://raw/os.txt', size: 400 },
  ]);
  assert.deepEqual([...picked.map(x => x.file)], ['ds.renew.json', 'os.txt']);

  const cat = g.parseCatalogJson(
    { format: 'renew-catalog', v: 1, title: '示例库', courses: [{ id: 'ds', title: '数据结构', file: 'packs/ds.renew.json', chapters: 4, sections: 12, items: 80 }] },
    'https://raw.githubusercontent.com/alice/repo/main/catalog.json',
    'fallback',
  );
  assert.equal(cat.title, '示例库');
  assert.equal(cat.items.length, 1);
  assert.equal(cat.items[0].url, 'https://raw.githubusercontent.com/alice/repo/main/packs/ds.renew.json');
});

test('parseCourseDSL & courseSourceMD：支持 YAML Frontmatter、# 章 {#id} / ## 节与封面插图往返', () => {
  const src = [
    '---',
    'id: os2027',
    'title: 王道2027操作系统',
    'color: "#2f5bea"',
    'cat: 408考研',
    'desc: 依据《2027年操作系统》整理',
    'cover: ./assets/cover.jpg',
    'icon: terminal',
    'author: 王道',
    'source: 2027指导',
    '---',
    '',
    '# 第1章 概述 {#os1}',
    '## 1.1 基本概念',
    '',
    '::kp 操作系统特征 ★★',
    '- 并发、共享、虚拟、异步',
    '---',
    '```c',
    '# not a chapter heading',
    '```',
    '![层次结构](./assets/layer.png "图 1-1")',
    '',
    '@practice',
    '::tf',
    '并发和并行含义相同。',
    '= 错',
    '?? 并发是宏观同时，并行是微观同时。',
  ].join('\n');

  const c = g.parseCourseDSL(src);
  assert.equal(c.id, 'os2027');
  assert.equal(c.title, '王道2027操作系统');
  assert.equal(c.cover, './assets/cover.jpg');
  assert.equal(c.icon, 'terminal');
  assert.equal(c.author, '王道');
  assert.equal(c.source, '2027指导');
  assert.equal(c.chapters.length, 1);
  assert.equal(c.chapters[0].id, 'os1');
  assert.equal(c.chapters[0].sections[0].items.length, 2);
  assert.equal(c.chapters[0].sections[0].items[0].t, 'kp');
  assert.match(c.chapters[0].sections[0].items[0].d, /# not a chapter heading/);
  assert.equal(c.chapters[0].sections[0].items[1].pr, 1);
  assert.equal(c._errors.length, 0);

  // 远端相对路径解析（跳过代码块内，重写封面和插图）
  g.resolveRelativeCourseMedia(c, 'https://example.com/courses/os2027.md');
  assert.equal(c.cover, 'https://example.com/courses/assets/cover.jpg');
  assert.match(c.chapters[0].sections[0].items[0].d, /https:\/\/example\.com\/courses\/assets\/layer\.png/);

  // courseSourceMD 导出后再解析无损往返
  const mdOut = g.courseSourceMD(c);
  const c2 = g.parseCourseDSL(mdOut);
  assert.equal(c2._errors.length, 0);
  assert.equal(c2.cover, c.cover);
  assert.equal(c2.chapters[0].id, 'os1');
  assert.equal(c2.chapters[0].sections[0].items.length, 2);
  assert.equal(c2.chapters[0].sections[0].items[1].pr, 1);
});

test('pickGitHubCourseFiles & parseCatalogJson：发现 .renew.zip / .md 课程、优先级与保留 cover', () => {
  const picked = g.pickGitHubCourseFiles([
    { type: 'file', name: 'README.md', download_url: 'https://raw/README.md', size: 100 },
    { type: 'file', name: 'os.txt', download_url: 'https://raw/os.txt', size: 200 },
    { type: 'file', name: 'os.md', download_url: 'https://raw/os.md', size: 250 },
    { type: 'file', name: 'net.txt', download_url: 'https://raw/net.txt', size: 300 },
    { type: 'file', name: 'ds.md', download_url: 'https://raw/ds.md', size: 350 },
    { type: 'file', name: 'ds.renew.json', download_url: 'https://raw/ds.renew.json', size: 400 },
    { type: 'file', name: 'ds.renew.zip', download_url: 'https://raw/ds.renew.zip', size: 500 },
  ]);
  assert.deepEqual([...picked.map(x => x.file)], ['ds.renew.zip', 'net.txt', 'os.md']);

  const cat = g.parseCatalogJson(
    { format: 'renew-catalog', v: 1, title: '库', courses: [{ id: 'os', title: 'OS', file: 'os.renew.zip', cover: 'assets/os/cover.jpg', images: 5 }] },
    'https://example.com/repo/catalog.json',
    'fallback',
  );
  assert.equal(cat.items[0].cover, 'https://example.com/repo/assets/os/cover.jpg');
  assert.equal(cat.items[0].images, 5);
});

test('parseZipCourse：支持官方 .renew.zip（mdSig 命中/手改 course.md 后重解析）与自建目录 zip', async () => {
  const md1 = '---\nid: zdemo\ntitle: "ZIP课程"\ncover: "assets/cover.png"\n---\n\n# 第1章 {#z1}\n\n## 1.1\n\n::kp 概念\n- 要点\n---\n![图](assets/fig.png)\n';
  const json1 = {
    format: 'renew-course', v: 2, mdSig: g.h36(md1),
    course: { id: 'zdemo', title: 'JSON标题', chapters: [{ id: 'z1', title: '第1章', sections: [{ id: 'z1s1', title: '1.1', items: [{ id: 'k1', t: 'kp', title: '概念', q: '- 要点', d: '![图](asset:f1)' }] }] }], cover: 'asset:cover' },
    assets: { cover: { type: 'image/png', path: 'assets/cover.png' }, f1: { type: 'image/png', path: 'assets/fig.png' } },
  };
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

  // 1) mdSig 一致：直接命中 course.json
  const z1 = await (await g.Zip.pack([
    { name: 'course.md', data: md1 },
    { name: 'course.json', data: JSON.stringify(json1) },
    { name: 'assets/cover.png', data: png, store: true },
    { name: 'assets/fig.png', data: png, store: true },
  ])).arrayBuffer();
  const p1 = await g.parseZipCourse(z1);
  assert.equal(p1.course.title, 'JSON标题');
  assert.ok(p1.assets.cover.blob instanceof Blob);
  assert.ok(p1.assets.f1.blob instanceof Blob);

  // 2) 手改 course.md 后 mdSig 不再匹配：自动改用 course.md 重新解析
  const mdEdited = md1.replace('ZIP课程', '修改后的标题');
  const z2 = await (await g.Zip.pack([
    { name: 'course.md', data: mdEdited },
    { name: 'course.json', data: JSON.stringify(json1) },
    { name: 'assets/cover.png', data: png, store: true },
    { name: 'assets/fig.png', data: png, store: true },
  ])).arrayBuffer();
  const p2 = await g.parseZipCourse(z2);
  assert.equal(p2.course.title, '修改后的标题');
  assert.match(p2.course.cover, /^asset:/);
  assert.match(p2.course.chapters[0].sections[0].items[0].d, /asset:/);

  // 3) 带单层顶层目录的普通 .zip（无 course.json）
  const z3 = await (await g.Zip.pack([
    { name: 'my-course/intro.md', data: md1 },
    { name: 'my-course/assets/cover.png', data: png, store: true },
    { name: 'my-course/assets/fig.png', data: png, store: true },
  ])).arrayBuffer();
  const p3 = await g.parseZipCourse(z3);
  assert.equal(p3.course.title, 'ZIP课程');
  assert.equal(Object.keys(p3.assets).length, 2);
});

test('知识点↔题目关联：@kp / {#alias} 解析、随堂自动关联、ID 不变、导出往返、importPack 重映射与学后/错题查询', () => {
  const docs = {};
  let seq = 0;
  const g2 = load(
    ['000-util.js', '015-content.js', '025-derive.js', '028-mastery.js', '035-dsl.js', '116-zip.js', '125-export.js', '130-import.js'],
    {
      TextEncoder,
      TextDecoder,
      Blob,
      CompressionStream,
      DecompressionStream,
      URL,
      DAY: 864e5,
      retr: () => 0.9,
      attAll: () => [],
      Att: { ver: 0, ev: null },
      pfaNext: () => null,
      lastWrong: () => null,
      CAUSES: [],
      S: () => ({ hidden: {}, hiddenCourses: {}, sec: {}, stars: {}, cur: {}, checkins: {}, plan: { maxReview: 200 } }),
      getSt: it => g2.__sts[it.id] || null,
      plain: s => String(s || '').trim(),
      lsGet: () => null,
      lsSet: () => {},
      newId: p => `${p}${++seq}`,
      PALETTE: ['#3461f0'],
      applySecOrder: () => {},
      Store: {
        get: k => docs[k],
        put: (k, v) => { docs[k] = v; },
        drop: k => { delete docs[k]; },
        keys: p => Object.keys(docs).filter(k => k.startsWith(p)),
      },
      srsDoc: () => ({ c: {} }),
      saveSrs: () => {},
      saveState: () => {},
      coursePlan: () => ({ on: true, pace: 20, target: '' }),
      logEvent: () => {},
      toast: () => {},
      __sts: {},
    },
  );

  const rawDsl = [
    '@course kpdemo | 关联测试 | #3461f0 | 测试',
    '@chapter kpdemo1 | 第1章',
    '@section 1.1 第一节',
    '::kp 进程调度 {#sched} ★★',
    '- 核心概念',
    '---',
    '进程调度详解',
    '::tf',
    '随堂测试：调度决定谁使用 CPU。',
    '= 对',
    '?? 紧跟在知识点后的随堂小测应自动关联。',
    '',
    '::kp 死锁条件 ★★',
    '- 互斥、占有且等待、不可抢占、循环等待',
    '---',
    '死锁详解',
    '',
    '@practice',
    '::choice',
    '下列哪项属于死锁必要条件？',
    'A. 互斥条件',
    'B. 随机调度',
    '= A',
    '@kp 死锁条件',
    '?? 见死锁四个必要条件。',
    '::multi',
    '综合题：进程调度与死锁的关系',
    'A. 互斥',
    'B. 调度策略',
    '= AB',
    '@kp sched | 死锁条件',
    '?? 同时考查了两个知识点。',
  ].join('\n');

  // 验证 {#alias} 与 @kp 不改变 stableCardId
  const plainSame = g2.parseDSL('::kp 进程调度 ★★\n- 核心概念\n---\n进程调度详解', 's1');
  const aliasSame = g2.parseDSL('::kp 进程调度 {#sched} ★★\n- 核心概念\n---\n进程调度详解', 's1');
  assert.equal(g2.stableCardId('s1', plainSame.items[0], new Set()), g2.stableCardId('s1', aliasSame.items[0], new Set()));
  assert.equal(aliasSame.items[0].title, '进程调度');

  // 导入整课文本（触发 rekey + 映射）
  const parsed = g2.parseCourseDSL(rawDsl);
  assert.equal(parsed._errors.length, 0);
  parsed._rekey = 1;
  const r1 = g2.importPack({ course: parsed }, 'kpdemo', { silent: true });
  assert.equal(r1.id, 'kpdemo');
  const sec = g2.SECS.get('kpdemo1s1') || g2.courseSecs(g2.COURSES.get('kpdemo'))[0];
  const kp1 = sec.items.find(x => x.title === '进程调度');
  const kp2 = sec.items.find(x => x.title === '死锁条件');
  const inlineQ = sec.items.find(x => x.t === 'tf');
  const choiceQ = sec.items.find(x => x.t === 'choice');
  const multiQ = sec.items.find(x => x.t === 'multi');
  assert.deepEqual([...(inlineQ.kps || [])], [kp1.id]);
  assert.deepEqual([...(choiceQ.kps || [])], [kp2.id]);
  assert.deepEqual([...(multiQ.kps || [])], [kp1.id, kp2.id]);

  // 导出再解析：courseDSL 与 courseSourceMD 都无损保留关联
  const round = g2.parseCourseDSL(g2.courseSourceMD(g2.COURSES.get('kpdemo')));
  assert.equal(round._errors.length, 0);
  const rs = round.chapters[0].sections[0].items;
  assert.equal(rs[3].kps.length, 1);
  assert.equal(rs[4].kps.length, 2);

  // _copy 另存一份：新生成的不同 ID，kps 依然精准重映射指向新课的 KP
  const packCopy = g2.coursePack(g2.COURSES.get('kpdemo'), false);
  packCopy._copy = 1;
  const r2 = g2.importPack(packCopy, 'kpdemo-copy', { silent: true });
  assert.notEqual(r2.id, 'kpdemo');
  const copySec = g2.courseSecs(g2.COURSES.get(r2.id))[0];
  const cKp2 = copySec.items.find(x => x.title === '死锁条件');
  const cChoice = copySec.items.find(x => x.t === 'choice');
  assert.deepEqual([...cChoice.kps], [cKp2.id]);

  // 学后练与错题拓展查询（含未练优先与变式优先）
  g2.__sts[inlineQ.id] = { reps: 1, lapses: 0, lr: 3 };
  const kp1Qs = g2.kpQuestions(kp1);
  assert.equal(kp1Qs.isInferred, false);
  assert.equal(kp1Qs.all.length, 2);
  const relChoice = g2.relatedQuestions(choiceQ);
  assert.equal(relChoice.scope, 'kp');
  assert.equal(relChoice.kps[0].id, kp2.id);
  assert.ok(relChoice.items.some(q => q.id === multiQ.id));
  assert.ok(!relChoice.items.some(q => q.id === choiceQ.id));
});
