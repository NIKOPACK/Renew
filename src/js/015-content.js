/* ============ 内容 ============ */
const COURSES = new Map(), CHAPS = new Map(), SECS = new Map(), ITEMS = new Map();
function addCourse(c, builtin) {
  const course = {
    id: c.id, title: c.title, color: safeColor(c.color), cat: c.cat || '我的课程', desc: c.desc || '',
    ...(c.cover ? { cover: String(c.cover) } : {}),
    ...(c.icon ? { icon: String(c.icon) } : {}),
    ...(c.author ? { author: String(c.author) } : {}),
    ...(c.source ? { source: String(c.source) } : {}),
    ...(isPlainObj(c.assets) ? { assets: c.assets } : {}),
    ...(c.remote ? { remote: c.remote } : {}),
    builtin, chapters: []
  };
  COURSES.set(course.id, course);
  for (const ch of c.chapters || []) {
    const chap = { id: ch.id, title: ch.title, course: course.id, sections: [] };
    course.chapters.push(chap); CHAPS.set(chap.id, chap);
    for (const s of ch.sections || []) {
      const sec = { id: s.id, title: s.title, chap: chap.id, course: course.id, points: s.points || [], items: [] };
      chap.sections.push(sec); SECS.set(sec.id, sec);
      for (const it of s.items || []) addItem(it, sec, builtin);
    }
  }
  return course;
}
/* 课程图片资源解析与水合（asset:<key>、封面图 data-cover-c、正文中 data-cimg） */
const COURSE_IMG_URLS = new Map();
async function resolveCourseRef(ref) {
  if (!ref) return '';
  if (ref.u) return safeImgSrc(ref.u);
  if (typeof Files === 'undefined') return '';
  const k = JSON.stringify(ref);
  if (COURSE_IMG_URLS.has(k)) return COURSE_IMG_URLS.get(k);
  const b = await Files.get(ref).catch(() => null);
  const u = b ? URL.createObjectURL(b) : '';
  if (u) COURSE_IMG_URLS.set(k, u);
  return u;
}
async function courseAssetSrc(cid, key) {
  const ref = COURSES.get(cid)?.assets?.[key];
  return ref ? resolveCourseRef(ref) : '';
}
async function courseCoverSrc(c) {
  if (!c?.cover) return '';
  const cov = String(c.cover).trim();
  if (cov.startsWith('asset:')) return courseAssetSrc(c.id, cov.slice(6));
  return safeImgSrc(cov);
}
async function hydrateCourseImgs(root, fallbackCid = '') {
  if (!root || typeof document === 'undefined') return;
  const tasks = [];
  for (const img of $$('img[data-cimg]', root)) {
    const key = img.dataset.cimg;
    const cid = img.dataset.cid || img.closest('[data-cid]')?.dataset.cid || fallbackCid;
    if (!cid || !key) continue;
    tasks.push((async () => {
      const src = await courseAssetSrc(cid, key);
      if (!img.isConnected) return;
      if (src) {
        if (!img.dataset.boundErr) {
          img.dataset.boundErr = '1';
          img.addEventListener('error', () => img.closest('.cfig')?.classList.add('miss'), { once: true });
        }
        img.src = src;
      } else img.closest('.cfig')?.classList.add('miss');
    })());
  }
  for (const img of $$('img[data-cover-c]', root)) {
    const cid = img.dataset.coverC, c = COURSES.get(cid), box = img.closest('.cover');
    if (!c || !box) continue;
    if (!img.dataset.boundCov) {
      img.dataset.boundCov = '1';
      img.addEventListener('load', () => { if (img.naturalWidth > 0) box.classList.add('img-ok'); });
      img.addEventListener('error', () => box.classList.remove('img-ok'));
    }
    if (img.complete && img.naturalWidth > 0) { box.classList.add('img-ok'); continue; }
    tasks.push((async () => {
      const src = await courseCoverSrc(c);
      if (!img.isConnected) return;
      if (src) img.src = src; else box.classList.remove('img-ok');
    })());
  }
  if (tasks.length) await Promise.all(tasks);
}
function addItem(it, sec, builtin) {
  if (ITEMS.has(it.id)) { const old = ITEMS.get(it.id); const { _p, ...rest } = it; Object.assign(old, rest); return old; }
  if (it._p) return null;
  const x = { ...it, sec: sec.id, course: sec.course, builtin: !!builtin };
  ITEMS.set(x.id, x); sec.items.push(x); return x;
}
async function fetchBuiltinContent() {
  const idx = await fetch('data/index.json').then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  return Promise.all(idx.courses.map(c => fetch(`data/${c.id}.json`).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })));
}
async function loadContent(builtinP) {
  const data = await (builtinP || fetchBuiltinContent());
  data.forEach(c => addCourse(c, true));
  for (const k of Store.keys('course/')) addCourse(Store.get(k), false);
  for (const k of Store.keys('sec/')) { const sec = SECS.get(k.slice(4)); if (sec) for (const it of Store.get(k).items || []) addItem(it, sec, false); }
  for (const k of Store.keys('sec/')) { const sec = SECS.get(k.slice(4)); if (sec) applySecOrder(sec); } // 用户调整过的顺序
}
const visible = it => !S().hidden[it.id];
const isQ = it => it.t !== 'kp';
const secItems = sec => sec.items.filter(visible);
const secKps = sec => secItems(sec).filter(it => !isQ(it));
const secQs = sec => secItems(sec).filter(isQ);
const courseSecs = c => c.chapters.flatMap(ch => ch.sections);
const shownCourses = () => [...COURSES.values()].filter(c => !S().hiddenCourses[c.id]);
const activeCourses = () => shownCourses().filter(c => coursePlan(c.id).on);
const chapShort = ch => (ch.title.match(/^第\s*\d+\s*章/) || [ch.title])[0];
