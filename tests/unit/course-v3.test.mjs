import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { load } from './load.mjs';

function env() {
  const docs = {}, st = { hidden: {}, stars: {}, notes: {}, sec: {} };
  const g = load(['000-util.js', '006-docs.js', '015-content.js', '025-derive.js', '028-mastery.js', '035-dsl.js', '036-course-audit.js', '037-course-path.js', '050-ai.js', '068-study-block.js',
    '094-course-generation.js', '116-zip.js', '120-materials.js', '125-export.js', '130-import.js'], {
    TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Blob, URL,
    S: () => st, plain: String, PALETTE: ['#3461f0'], coursePlan() {}, logEvent() {}, saveState() {}, saveSrs() {},
    Store: { get: k => docs[k], put: (k, v) => { docs[k] = v; }, keys: p => Object.keys(docs).filter(k => k.startsWith(p)), drop: k => { delete docs[k]; } },
    srsDoc: cid => docs['srs/' + cid] ||= { c: {} }, getSt: it => docs['srs/' + it.course]?.c[it.id],
  });
  return g;
}
const raw = `@course path | 关系测试 | #345678 | 测试
@chapter pathc1 | 基础
@section 引入
::kp 同名 {#base}
@id intro
@type concept
@difficulty 2
@minutes 3
@objective 能说明原理
@objective 能给出反例
@source 第 12–13 页
@related later
摘要
---
详解
@section 应用
::kp 同名 {#later}
@id next
@requires base
摘要二
---
详细
@practice
::tf
@id test
@level L3
题干
= 错
@kp intro | later
?? 解析`;
const data = obj => JSON.parse(JSON.stringify(obj));
const sections = c => c.chapters.flatMap(ch => ch.sections);
const cards = c => sections(c).flatMap(s => s.items);
const install = (g, text) => g.importPack(g.parseRemoteCoursePayload(text, 'demo'), 'demo', { silent: true });
test('v3：跨节别名、同名知识、详解和前后向引用，Markdown/TXT/ZIP/JSON 往返', async () => {
  const g = env();
  install(g, raw);
  const c = g.COURSES.get('path');
  const [a, b, q] = cards(c);
  assert.deepEqual(data(a.meta), { type: 'concept', difficulty: 2, estimatedMinutes: 3, objectives: ['能说明原理', '能给出反例'], source: '第 12–13 页' });
  assert.deepEqual([...b.requires], ['intro']);
  assert.deepEqual([...a.related], ['next']);
  assert.deepEqual([...q.kps], ['intro', 'next']);
  assert.equal(q.meta.level, 'L3');
  const pack = g.coursePack(c);
  assert.equal(pack.v, 3);
  const zip = await g.parseZipCourse(await (await g.courseZipBlob(c)).arrayBuffer());
  assert.equal(zip.v, 3);
  const expected = data(cards(pack.course));
  for (const round of [g.parseCourseDSL(g.courseDSL(c)), g.parseCourseDSL(g.courseSourceMD(c)), zip.course]) {
    assert.deepEqual(data(cards(round).map(g.stripItem)), expected);
  }
  const copy = g.importPack({ ...pack, _copy: 1 }, '', { silent: true });
  const [ca, cb, cq] = cards(g.COURSES.get(copy.id));
  assert.notEqual(ca.id, a.id);
  assert.deepEqual([...ca.related], [cb.id]);
  assert.deepEqual([...cb.requires], [ca.id]);
  assert.deepEqual([...cq.kps], [ca.id, cb.id]);
  const { issues, ...counts } = g.auditCourseSections(sections(c));
  assert.deepEqual(counts, { kp: 2, questions: 1, covered: 2, details: 2, linked: 1 });
  assert.deepEqual([...issues].map(x => x.code), ['duplicate-title']);
});
test('旧课导出固定主键，改标题、移节和更新后保留学习状态，重复主键拒绝覆盖', () => {
  const g = env();
  install(g, '@course legacy | 旧课\n@chapter legacyc1 | 章\n@section 甲\n::kp 原标题\n内容\n---\n详细');
  const c = g.COURSES.get('legacy'), id = cards(c)[0].id;
  g.srsDoc(c.id).c[id] = { reps: 3 };
  g.S().stars[id] = 1; g.S().notes[id] = '我的笔记';
  const text = g.courseDSL(c).replace('::kp 原标题', '@section 乙\n::kp 改名');
  assert.equal(install(g, text).action, 'updated');
  assert.equal(g.ITEMS.get(id).sec, 'legacyc1s2');
  assert.equal(g.ITEMS.get(id).title, '改名');
  assert.equal(g.getSt(g.ITEMS.get(id)).reps, 3);
  assert.equal(g.S().notes[id], '我的笔记');
  assert.equal(g.S().stars[id], 1);
  assert.equal(install(g, text + '\n::kp 冲突\n@id ' + id + '\n内容'), null);
  assert.equal(g.ITEMS.get(id).title, '改名');
});
test('更新保护：损坏的卡片和空包不会替换已有课程，也不改变本地记录', () => {
  const g = env();
  install(g, raw);
  const c = g.COURSES.get('path'), sec = g.SECS.get('pathc1s1');
  const record = { reps: 2 };
  g.srsDoc(c.id).c.intro = record;
  const doc = data(g.Store.get('sec/' + sec.id));
  for (const change of [
    pack => { for (const s of sections(pack.course)) s.items = []; },
    pack => { cards(pack.course)[1].requires = 'intro'; },
    pack => { cards(pack.course)[0].q = { text: '错误类型' }; },
    pack => { cards(pack.course)[2].t = 'choice'; },
    pack => { cards(pack.course)[2].a = '错误'; },
    pack => { Object.assign(cards(pack.course)[2], { t: 'choice', o: ['一', '二'], a: 2 }); },
    pack => { Object.assign(cards(pack.course)[2], { t: 'multi', o: ['一', '二'], a: [0, 0] }); },
    pack => { cards(pack.course)[0].meta.objectives = '错误类型'; },
    pack => { cards(pack.course)[0].unresolved = { related: '错误类型' }; },
    pack => { sections(pack.course)[0].items = [null]; },
  ]) {
    const pack = g.coursePack(c);
    change(pack);
    assert.equal(g.importPack(pack, '', { silent: true }), null);
    assert.equal(g.COURSES.get(c.id), c);
    assert.equal(g.SECS.get(sec.id), sec);
    assert.equal(g.ITEMS.get('intro'), sec.items[0]);
    assert.equal(g.getSt(sec.items[0]), record);
    assert.deepEqual(data(g.Store.get('sec/' + sec.id)), doc);
  }
  assert.equal(install(g, raw.replace('@minutes 3', '@minutes -2')), null);
  assert.equal(g.COURSES.get(c.id), c);
  assert.equal(g.validPackItem({ t: 'qa', q: '待核对题目', unk: 1 }), true);
});
test('知识图：循环、自依赖、缺失引用、孤立知识、未关联练习和无效答案', () => {
  const g = env();
  const c = g.parseCourseDSL(raw.replace('@related later', '@requires later\n@related missing').replace('@kp intro | later', '@kp 不存在'));
  const its = cards(c); its[2].a = null;
  const a = g.auditCourseSections(sections(c));
  assert.deepEqual([...new Set(a.issues.map(x => x.code))].sort(), ['answer', 'cycle', 'duplicate-title', 'orphan', 'reference', 'unlinked']);
  assert.equal(a.covered, 0);
  const chain = Array.from({ length: 12000 }, (_, i) => ({ id: String(i), t: 'kp', requires: [String(i + 1)] }));
  const graph = g.knowledgeGraph(chain), order = g.prerequisiteOrder(graph, ['0']);
  assert.equal(order.order[0], '11999');
  assert.equal(order.order.length, 12000);
  assert.equal(order.cycles.length, 0);
  // B 和 C 相互依赖，D 受阻但不能被诊断为环上的点。
  const dependencies = { D: ['C'], C: ['B'], B: ['A', 'C'], A: [] };
  const blocked = Object.entries(dependencies).map(([id, requires]) => ({ t: 'kp', title: id, id, requires }));
  const cycles = g.auditCourseSections([{ items: blocked }]).issues.filter(x => x.code === 'cycle');
  assert.equal(cycles.length, 1);
  assert.equal(cycles[0].message, '前置知识循环 · C → B → C');
  assert.equal(cycles[0].item.id, 'B');
  assert.equal(g.prerequisiteOrder(g.knowledgeGraph([{ id: 'x', t: 'kp', requires: ['x'] }])).cycles.length, 1);
  assert.equal(g.parseDSL('::kp 标题\n@difficulty 6\n@minutes -1\n@level L1\n要点', 's').errors.length, 3);
  const fenced = g.parseDSL('::kp 源码\n要点\n---\n```txt\n@requires A\n@minutes 3\n```', 's').items[0];
  assert.equal(fenced.meta, undefined);
  assert.equal(fenced.d, '```txt\n@requires A\n@minutes 3\n```');
});
test('知识关系图：按目标展开，去重共享基础，排除无关环，缺前置时不提供错误路线', () => {
  const g = env();
  const requirements = { goal: ['left', 'right'], left: ['base'], right: ['base'], base: [], cycle: ['cycle'] };
  const items = Object.entries(requirements).map(([id, requires]) => ({ id, t: 'kp', requires }));
  const graph = g.knowledgeGraph(items);
  assert.deepEqual(data(g.knowledgeRoute(graph, 'goal')), { order: ['base', 'left', 'right', 'goal'], issue: '' });
  assert.match(g.knowledgeRoute(graph, 'cycle').issue, /循环/);
  const hidden = g.knowledgeGraph(items.filter(it => it.id !== 'base'));
  assert.equal(g.knowledgeRoute(hidden, 'goal').order.length, 0);
  assert.match(g.knowledgeRoute(hidden, 'goal').issue, /缺失/);
  graph.nodes.get('left').unresolved = { requires: ['未知前置'] };
  assert.match(g.knowledgeRoute(graph, 'goal').issue, /缺失/);
});
test('Python 与 App 双端生成一致，严格检查拒绝循环，ZIP 重新编译保留 ID', async t => {
  const g = env();
  const dir = mkdtempSync(path.join(tmpdir(), 'renew-v3-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'c.txt'), zip = path.join(dir, 'out.renew.zip');
  const run = (...args) => spawnSync('python3', ['scripts/build_content.py', ...args, file], { encoding: 'utf8' });
  writeFileSync(file, raw);
  assert.match(run('--help').stdout, /--check \[--strict\]/);
  assert.equal(run('--unknown').status, 2);
  const r = run('--pack', zip);
  assert.equal(r.status, 0, r.stderr);
  const files = await g.Zip.unpack(new Uint8Array(readFileSync(zip)).buffer);
  const pack = JSON.parse(new TextDecoder().decode(files.get('course.json')));
  assert.equal(pack.v, 3);
  for (const text of [raw, new TextDecoder().decode(files.get('course.md'))]) {
    const parsed = g.parseCourseDSL(text);
    assert.deepEqual(data(cards(parsed).map(g.stripItem)), cards(pack.course));
  }
  // 课程标题含引号、来源有反斜线时，重复编辑和打包也不能叠加转义。
  install(g, raw);
  const course = g.COURSES.get('path');
  const fields = { title: 'A 与 "B"', desc: '第一行\n第二行', source: '讲义\\notes' };
  Object.assign(course, fields);
  writeFileSync(file, g.courseSourceMD(course));
  assert.equal(run('--pack', zip).status, 0);
  const repack = await g.Zip.unpack(new Uint8Array(readFileSync(zip)).buffer);
  const fromPython = JSON.parse(new TextDecoder().decode(repack.get('course.json'))).course;
  const reloaded = g.parseCourseDSL(new TextDecoder().decode(repack.get('course.md')));
  for (const [key, value] of Object.entries(fields)) {
    assert.equal(fromPython[key], value);
    assert.equal(reloaded[key], value);
  }
  writeFileSync(file, raw.replace('@related later', '@requires later'));
  const bad = run('--check', '--strict');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /前置知识循环/);
  const plot = ['```plot', 'slider n 1..10 = 6', 'f x', '```'].join('\n');
  writeFileSync(file, raw.replace('详解', plot));
  const reserved = run('--check', '--strict');
  assert.equal(reserved.status, 1);
  assert.match(reserved.stdout, /保留字/);
  writeFileSync(file, raw + '\n' + raw.replace('@course path ', '@course another '));
  const duplicate = run(path.join(dir, 'data'));
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /内置课程.*卡片 ID 重复/);
});
test('分批生成：7、13、0 张和长文本，失败可从上次成功批次继续，跨批关联准确', async () => {
  const g = env(); install(g, raw);
  for (const n of [7, 13, 0]) {
    const batches = g.generationBatches({ kpN: n, qN: 7 });
    assert.equal(batches.reduce((s, b) => s + b.kpN, 0), n);
    assert.equal(batches.reduce((s, b) => s + b.qN, 0), 7);
    assert.ok(batches.every(b => b.kpN <= 6 && b.qN <= 8));
  }
  assert.throws(() => g.generationBatches({ kpN: 0, qN: 0 }));
  assert.equal(g.generationBatches({ kpN: 1, qN: 18 })[0].kpN, 1);
  const long = '一段资料。中文📘\n'.repeat(7500);
  assert.equal(g.generationBatches({ material: long }).map(b => b.material).join(''), long);
  assert.equal(g.generationBatches({ kpN: 0, material: long }).map(b => b.material).join(''), long);
  const sec = g.SECS.get('pathc1s1'), batches = g.generationBatches({ kpN: 7, qN: 4 });
  let calls = 0;
  g.AI.fn = async () => {
    calls++;
    if (calls === 2) return { text: '::kp 不完整\n要点', truncated: true };
    return { text: calls === 1 ? '::kp 批次一\n要点\n---\n详解' : '::tf\n题\n= 对\n@kp 批次一\n?? 原因' };
  };
  const opts = { signal: new AbortController().signal, texts: [] };
  await assert.rejects(g.generateCardBatches(sec, batches, opts), e => e.code === 'truncated');
  assert.equal(opts.texts.length, 1);
  const { items } = await g.generateCardBatches(sec, batches, opts);
  assert.equal(calls, 3);
  assert.equal(items.length, 2);
  assert.deepEqual([...items[1].kps], [items[0].id]);
  assert.equal(g.selectedCardAudit(sec, items).issues.length, 0);
  assert.equal(g.selectedCardAudit(sec, [items[1]]).issues[0].code, 'reference');
});

test('教材跨节引用：仅传同一任务的近期唯一标题，草稿改名保留 ID 和待确认关联', () => {
  const g = env(); install(g, raw);
  const [a, b] = sections(g.COURSES.get('path'));
  const draft = (id, title) => ({ id, t: 'kp', title, q: '不要发送这段草稿正文', d: '详解' });
  const prev = { sec: a.id, st: 'draft', draft: [
    ...Array.from({ length: 38 }, (_, i) => draft('temp' + i, '要点' + i)),
    draft('u', '链表'), draft('v', '链表'), draft('w', '过长标题'.repeat(15)), draft('x', '标题|分隔'),
    { id: 'question', t: 'qa', q: '问题正文' }, draft('last', '数组下标')
  ] };
  const step = { sec: b.id, st: 'wait' };
  const job = { course: 'path', steps: [prev, step, { sec: a.id, st: 'draft', draft: [draft('future', '未学习')] }] };
  const prior = g.earlierBookKps(job, step);
  assert.equal(prior.length, 36);
  assert.deepEqual(data(prior.at(-1)), { id: 'last', title: '数组下标' });
  const prompt = g.generationPrompt(b, { kpN: 1, qN: 1 }, 0, 1, '', { prior });
  assert.ok(prompt.includes('要点37；数组下标'));
  for (const text of ['要点0；', '过长标题', '标题|分隔', '不要发送这段草稿正文', '问题正文', '未学习']) assert.ok(!prompt.includes(text));
  const result = g.generatedCards(b, ['::kp 地址计算\n@requires 数组下标\n给出公式\n---\n解释\n@practice\n::tf\n判断\n= 对\n@kp 数组下标 | 地址计算\n?? 解释'], [], 'g', { prior });
  assert.deepEqual(data(result.items[0].requires), ['last']);
  assert.deepEqual(data(result.items[1].kps), ['last', result.items[0].id]);
  const waiting = g.selectedCardAudit(b, result.items, g.earlierBookKps(job, step, true));
  assert.ok(waiting.issues.some(x => x.code === 'pending' && x.message.includes('数组下标')));
  const edit = '::kp 下标\n@id last\n要点\n---\n详解';
  const edited = text => g.generatedCards(a, [text], [], 'edit', { editing: prev.draft });
  assert.equal(edited(edit).items[0].id, 'last');
  assert.ok(edited(edit + '\n' + edit).errors.length > 0);
  assert.notEqual(edited(edit.replace('@id last', '@id intro')).items[0].id, 'intro');
  assert.notEqual(g.generatedCards(a, [edit], []).items[0].id, 'last');
  const saved = edited(edit).items[0];
  g.addItem(saved, a, false); g.finishBookStep(prev, [saved]);
  assert.deepEqual(data(g.earlierBookKps(job, step)), [{ id: 'last', title: '下标' }]);
  assert.deepEqual(data(g.earlierBookKps(job, step, true)), []);
  assert.equal(g.selectedCardAudit(b, result.items).issues.length, 0);
});

test('教材分批同时处理长文本和扫描页，末页、清单、草稿状态完整', () => {
  const g = env();
  const m = { pages: 9, kind: 'pdf', scanned: true };
  const pages = ['文'.repeat(32000), '', '', '', '', '', '', '', '终'.repeat(200)];
  const batches = g.bookBatches(m, pages, { a: 1, b: 9 }, 'std', 3);
  const scans = batches.filter(b => b.scan);
  assert.deepEqual(data(scans.map(b => [b.scan.a, b.scan.b])), [[2, 4], [5, 7], [8, 8]]);
  const text = batches.map(b => b.material).join('');
  assert.equal(text.split('文').length - 1, 32000);
  assert.ok(text.endsWith('终'.repeat(200)));
  const points = Array.from({ length: 11 }, (_, i) => '要点' + i);
  const mixed = g.bookBatches(m, pages, { a: 1, b: 9, points }, 'std', 3);
  assert.deepEqual(data(mixed.flatMap(b => b.points)), points);
  const textPages = ['甲'.repeat(3300), '乙'.repeat(3300), '丙'.repeat(3300)];
  const textBatches = g.bookBatches({ kind: 'text', pages: 3 }, textPages, { a: 1, b: 3 }, 'std', 0);
  assert.equal(textBatches[0].source, '第 1 段');
  assert.equal(textBatches.at(-1).source, '第 3 段');
  assert.deepEqual(data(g.locateSections([{ title: '目录未提及的内容' }], ['短教材'], 1).starts), [1]);
  assert.deepEqual(data(g.locateSections([{ title: '最后一节' }], Array(50).fill('正文'), 1).ends), [50]);
  assert.throws(() => g.bookBatches(m, pages, { a: 1, b: 9 }, 'std', 0), /扫描/);
  assert.throws(() => g.bookBatches(m, pages, { a: 1, b: 10 }, 'std', 3), /页码/);
  const job = state => ({ steps: state.map(st => ({ st })) });
  assert.equal(g.jobStatus(job(['done', 'draft'])), 'review');
  assert.equal(g.jobStatus(job(['draft', 'err'])), 'paused');
  assert.equal(g.jobStatus(job(['done', 'skip'])), 'done');
});

test('已知引用失效时不将题目归给其他知识点，片段可复用同节和跨节 ID', () => {
  const g = env();
  install(g, raw.replace('@kp intro | later', '@kp 找不到'));
  const [a, b, q] = cards(g.COURSES.get('path'));
  assert.equal(g.questionKps(q).all.length, 0);
  assert.equal(g.kpQuestions(b).all.length, 0);
  const result = g.parseSectionDSL('::tf\n@id test\n@kp 同名 | intro\n测试\n= 对\n?? 解析', g.SECS.get(q.sec), 'i');
  assert.notEqual(result.items[0].id, q.id);
  assert.deepEqual([...result.items[0].kps], [b.id, a.id]);
  const step = { sec: q.sec, st: 'draft', draft: [result.items[0]] };
  assert.equal(g.docProblem('job/j', { id: 'j', steps: [step] }), '');
  step.draft[0].kps = '格式错误';
  assert.ok(g.docProblem('job/j', { id: 'j', steps: [step] }));
});

test('按时间安排：到期优先、跨节前置、考试与补弱、跳过循环和每日上限', () => {
  const g = env();
  const kp = (id, mins = 2, requires = []) => ({ id, title: id, t: 'kp', course: 'demo', meta: { estimatedMinutes: mins }, requires });
  const next = kp('next', 3, ['base']), base = kp('base'), more = { ...kp('more'), imp: 3 };
  const old = kp('old'), q = { ...kp('q'), t: 'choice' };
  g.srsDoc('demo').c = { old: { reps: 2 }, q: { reps: 1 } };
  const reviews = [{ kp: old, due: true, profile: {} }], practice = [{ it: q, weak: true }];
  const ids = (mins, mode, left, max, fresh = [next, base, more]) => {
    const block = g.planStudyBlock(mins, mode, [{ id: 'demo', left, fresh }], reviews, practice, max);
    assert.ok(block.used <= mins);
    return data(block.tasks.map(x => x.it.id));
  };
  assert.deepEqual(ids(6, 'study', 2, 2), ['old', 'base', 'next']);
  assert.deepEqual(ids(6, 'exam', 2, 2), ['old', 'q', 'more']);
  assert.deepEqual(ids(15, 'gaps', 0, 2), ['old', 'q']);
  assert.deepEqual(ids(20, 'study', 1, 0), ['base']);
  assert.deepEqual(ids(20, 'study', 0, 0), []);
  assert.deepEqual(ids(20, 'study', 3, 0, [next, kp('base', 2, ['next']), more]), ['more']);
  assert.deepEqual(ids(5, 'study', 2, 0, [next, kp('base', 6)]), []);
  const incomplete = { ...base, unresolved: { requires: ['找不到的前置'] } };
  assert.deepEqual(ids(15, 'study', 3, 0, [next, incomplete, more]), ['more']);
  const block = g.planStudyBlock(15, 'study', [{ id: 'demo', fresh: [next], left: 1, blocked: new Set(['next']) }], [], [], 0);
  assert.equal(block.blockedPrerequisites, true);
  assert.equal(block.tasks.length, 0);
});

test('主键冲突和前缀相近的两门课程保持隔离，重导不破坏另一门课的内容', () => {
  const g = env();
  install(g, raw);
  const other = raw.replace('@course path ', '@course pathcopy ');
  install(g, other);
  const before = cards(g.COURSES.get('pathcopy')).map(x => x.id);
  const stored = g.Store.get('sec/pathcopyc1s1');
  assert.ok(stored && !before.includes('intro'));
  install(g, raw);
  assert.ok(g.Store.get('sec/pathcopyc1s1'));
  assert.equal(cards(g.COURSES.get('path')).length, 3);
  install(g, other.replace('::kp 同名 {#base}', '::kp 改名 {#base}'));
  const after = cards(g.COURSES.get('pathcopy'));
  assert.deepEqual(after.map(x => x.id), before);
  assert.equal(after[0].title, '改名');
  assert.deepEqual([...after[1].requires], [before[0]]);
});

test('数据结构样课：全量检查、旧教材关联和 App/Python 编译、ZIP 往返', async t => {
  const g = env();
  const file = 'examples/algorithms.renew.md';
  const dir = mkdtempSync(path.join(tmpdir(), 'renew-book-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const zip = path.join(dir, 'book.renew.zip');
  const r = spawnSync('python3', ['scripts/build_content.py', '--pack', zip, file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const pack = await g.parseZipCourse(new Uint8Array(readFileSync(zip)).buffer);
  const rawBook = readFileSync(file, 'utf8');
  const parsed = g.parseCourseDSL(rawBook);
  assert.equal(parsed._errors.length, 0);
  assert.deepEqual(data(cards(parsed).map(g.stripItem)), data(cards(pack.course)));
  const result = g.importPack(pack, 'book', { silent: true });
  const c = g.COURSES.get(result.id);
  assert.equal(sections(c).length, 20);
  assert.equal(cards(c).length, 360);
  const audit = spawnSync('python3', ['-B', '-c', `import runpy,sys
read = runpy.run_path('.claude/skills/renew-course/scripts/extract_book.py')['_parse_course_cards']
_,kps,qs,counts,linked = read(sys.argv[1])
print(len(kps),len(qs),sum(bool(k['d']) for k in kps),counts.count(0),linked)`, file], { encoding: 'utf8' });
  assert.equal(audit.status, 0, audit.stderr);
  assert.equal(audit.stdout.trim(), '100 260 100 0 260');
  for (const kp of cards(c).filter(x => x.t === 'kp')) {
    assert.ok(kp.meta.objectives?.some(s => s.trim()), kp.id);
    assert.ok(kp.meta.type && kp.meta.difficulty && kp.meta.estimatedMinutes, kp.id);
    assert.ok(kp.d.replace(/\s/g, '').length >= 250, kp.id);
  }
  for (const chapter of c.chapters) {
    const questions = chapter.sections.flatMap(s => s.items.filter(x => x.t !== 'kp'));
    assert.deepEqual([...new Set(questions.map(it => it.t))].sort(), ['choice', 'cloze', 'multi', 'qa', 'tf', 'think']);
    assert.deepEqual([...new Set(questions.map(it => it.meta?.level))].sort(), ['L1', 'L2', 'L3', 'L4', 'L5']);
  }
  assert.equal(cards(c).filter(x => x.d?.includes('```')).length, 20);
  assert.ok(cards(c).reduce((n, x) => n + (x.requires?.length || 0) + (x.related?.length || 0), 0) >= 150);
  assert.deepEqual(data(g.auditCourseSections(sections(c))), { kp: 100, questions: 260, details: 100, covered: 100, linked: 260, issues: [] });
  const out = await g.parseZipCourse(await (await g.courseZipBlob(c)).arrayBuffer());
  assert.deepEqual(data(cards(out.course)), data(cards(pack.course)));
  assert.deepEqual(data(cards(g.parseCourseDSL(g.courseSourceMD(c))).map(g.stripItem)), data(cards(pack.course)));
});

test('未指定 @id 的旧课程仍由 JS 与 Python 生成一致的卡片哈希', () => {
  const file = 'examples/learn.txt';
  const g = env();
  const compiled = spawnSync('python3', ['-B', '-c', `import json, sys
from scripts.build_content import parse_files
courses, _, _ = parse_files([sys.argv[1]])
print(json.dumps(courses['learn']))`, file], { encoding: 'utf8' });
  assert.equal(compiled.status, 0, compiled.stderr);
  const course = JSON.parse(compiled.stdout);
  const used = new Set();
  for (const sec of sections(course)) {
    for (const it of sec.items) assert.equal(g.stableCardId(sec.id, it, used), it.id);
  }
  assert.equal(used.size, 25);
});
