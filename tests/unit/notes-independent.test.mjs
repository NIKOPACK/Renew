import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeEnv() {
  const docs = new Map();
  const COURSES = new Map([
    ['c1', { id: 'c1', title: '学习的科学', color: '#2b5bd7', chapters: [] }],
  ]);
  const SECS = new Map([
    ['s1', { id: 's1', course: 'c1', chap: 'ch1', title: '遗忘曲线', items: [] }],
  ]);
  const CHAPS = new Map([['ch1', { id: 'ch1', title: '第一章' }]]);
  let lastGo = null;
  let renderedHTML = '';
  const viewEl = {
    set innerHTML(v) { renderedHTML = v; },
    get innerHTML() { return renderedHTML; },
  };
  const handlers = {};
  const $ = sel => {
    if (sel === '#view') return viewEl;
    return (handlers[sel] ||= {});
  };
  const $$ = () => [];
  const env = load(['137-mynotes.js'], {
    Store: {
      keys: pre => [...docs.keys()].filter(k => k.startsWith(pre)),
      get: k => docs.get(k),
      put: (k, v) => docs.set(k, v),
      drop: k => docs.delete(k),
    },
    Files: { del() {}, get: async () => null, put: async () => ({}) },
    COURSES, SECS, CHAPS,
    ITEMS: new Map(),
    S: () => ({ notes: {}, hist: {}, hiddenCourses: {} }),
    shownCourses: () => [...COURSES.values()],
    courseSecs: c => [...SECS.values()].filter(s => s.course === c.id),
    secItems: s => s.items || [],
    secKps: () => [],
    secStatus: () => 'new',
    getSt: () => null,
    lastWrong: () => null,
    CAUSE: {},
    VIZ_SPEC: '',
    addDays: d => d,
    dayKey: () => '2026-12-11',
    fmtDay: d => d,
    plain: s => String(s || ''),
    esc: s => String(s || ''),
    ico: n => `<i data-ic="${n}"></i>`,
    tileIco: n => `<i data-tic="${n}"></i>`,
    go: (v, p) => { lastGo = { v, p }; },
    back: () => {},
    refresh: () => {},
    toast: () => {},
    Motion: { rise() {}, swap() {} },
    $, $$,
  });
  return { env, docs, getLastGo: () => lastGo, getHTML: () => renderedHTML, handlers };
}

test('Notes.create defaults to completely independent (course=null, sec=null)', () => {
  const { env } = makeEnv();
  const n = env.Notes.create();
  assert.equal(n.course, null);
  assert.equal(n.sec, null);

  // Passing sec without course must not leave an orphan section link
  const orphan = env.Notes.create({ sec: 's1', title: '随手记' });
  assert.equal(orphan.course, null);
  assert.equal(orphan.sec, null);
});

test('Notes.of excludes independent notes and includes course-linked notes', () => {
  const { env } = makeEnv();
  const free = env.Notes.create({ title: '独立思考', body: '不挂任何课程' });
  const linked = env.Notes.create({ course: 'c1', sec: 's1', title: '课程笔记', body: '挂在学习的科学' });
  assert.equal(env.Notes.of('c1').map(x => x.id).join(','), linked.id);
  assert.equal(env.Notes.all().length, 2);
  assert.equal(env.noteCtx(free), '');
});

test('newNote() creates an unlinked note by default', () => {
  const { env, getLastGo } = makeEnv();
  env.newNote();
  const nav = getLastGo();
  assert.equal(nav.v, 'note');
  const created = env.Notes.get(nav.p.id);
  assert.equal(created.course, null);
  assert.equal(created.sec, null);
});

test('viewNotebook removes AI daily note bar and renders both independent and linked notes with filter chips', () => {
  const { env, getHTML, handlers, getLastGo } = makeEnv();
  env.Notes.create({ title: '随笔一条', body: '完全独立的内容' });
  env.Notes.create({ course: 'c1', sec: 's1', title: '课程总结', body: '关联到学习的科学' });
  env.viewNotebook();
  const html = getHTML();
  assert.doesNotMatch(html, /nb-ai|AI 帮我写今天的学习笔记/);
  assert.match(html, /随笔一条/);
  assert.match(html, /课程总结/);
  assert.match(html, /独立笔记/);
  assert.match(html, /学习的科学/);

  // Clicking #nb-new creates an independent note immediately
  handlers['#nb-new'].onclick();
  const nav = getLastGo();
  assert.equal(nav.v, 'note');
  const n = env.Notes.get(nav.p.id);
  assert.equal(n.course, null);
  assert.equal(n.sec, null);
});
