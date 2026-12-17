import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const sample = { builtin: true, id: 'os408', cat: '示例课程', title: '计算机操作系统', color: '#2862bd' };
function shelf(courses) {
  const view = {}, create = {};
  const g = load(['000-util.js', '001-icons.js', '145-views.js'], {
    document: { querySelector: s => ({ '#view': view, '#newc': create })[s] },
    shownCourses: () => courses, courseStats: () => ({ secs: 5, learned: 0, items: 10 }),
    MATS: new Map(), newCourseSheet() {},
  });
  view.querySelectorAll = () => [];
  g.viewLibrary();
  assert.equal(create.onclick, g.newCourseSheet);
  const actions = view.innerHTML.match(/<button\b[^>]*>.*?<\/button>/gs) || [];
  assert.equal(actions.filter(b => b.includes('新建课程')).length, 1);
  assert.match(view.innerHTML, /<header[^>]*>.*id="newc".*新建课程.*<\/header>/s);
  return { g, html: view.innerHTML };
}

test('书架仅页眉提供新建入口；示例封面使用终端图标，保留分类', () => {
  assert.doesNotMatch(shelf([]).html, /class="tile/);
  const { html } = shelf([sample]);
  assert.match(html, /示例课程.*计算机操作系统.*data-icon="terminal".*未开始.*5 节/s);
});

test('自选图片保留加载标记，默认书封使用线框课程图标并转义标题', () => {
  const { g } = shelf([]);
  const html = g.coverHTML({ ...sample, builtin: false, icon: 'cpu', title: '<A>（长标题）', cover: 'asset:cover' });
  assert.match(html, /has-cov.*data-cover-c="os408".*&lt;A&gt;.*长标题.*data-icon="cpu" data-iw=""/s);
  assert.doesNotMatch(html, /data-icon="terminal"/);
});

test('书架与课程详情的进度文案和进度条一致', () => {
  const { g } = shelf([]);
  for (const [secs, items, learned, label, width] of [[0, 0, 0, '空课程', 0], [1, 0, 0, '待生成', 0], [5, 10, 3, '已学 3/10 张', 30], [5, 10, 10, '已学 10/10 张', 100]]) {
    const progress = g.courseProgress(sample, { secs, items, learned });
    assert.equal(progress.label, label);
    assert.ok(progress.bar.includes(`width:${width}%`));
  }
});
