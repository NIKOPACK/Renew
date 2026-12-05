import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const g = load(
  ['000-util.js', '015-content.js', '025-derive.js', '035-dsl.js', '125-export.js', '130-import.js'],
  {
    TextEncoder,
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
  assert.deepEqual(picked.map(x => x.file), ['ds.renew.json', 'os.txt']);

  const cat = g.parseCatalogJson(
    { format: 'renew-catalog', v: 1, title: '示例库', courses: [{ id: 'ds', title: '数据结构', file: 'packs/ds.renew.json', chapters: 4, sections: 12, items: 80 }] },
    'https://raw.githubusercontent.com/alice/repo/main/catalog.json',
    'fallback',
  );
  assert.equal(cat.title, '示例库');
  assert.equal(cat.items.length, 1);
  assert.equal(cat.items[0].url, 'https://raw.githubusercontent.com/alice/repo/main/packs/ds.renew.json');
});
