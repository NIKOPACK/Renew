/* ============ 状态 ============ */
/* 数据结构见 src/types/data.d.ts（类型检查用）；改字段要同时改那里，旧数据要写迁移 */
/** @type {Prefs} */
const DEFAULT_PREFS = { fs: 17, lh: 1.75, math: 1, code: .88, tbl: .92, pgap: .7, pad: 18, font: 'system', theme: 'auto', feed: 'flow', wrapCode: false };
/** @returns {AppState} */
function defaultState() {
  return { v: 2, plan: { courses: {}, maxReview: 200, retention: .9, extPerDay: 25 }, sec: {}, cur: {}, stats: {}, checkins: {}, stars: {}, hidden: {}, hiddenCourses: {}, log: [] };
}
/** @type {() => AppState} */
const S = () => Store.docs['app/state'];
/* 旧版本数据的迁移：m 是读进来的旧数据，可能缺字段或带着已废弃的字段 */
/** @param {any} m @returns {boolean} 有改动 */
function migrateState(m) {
  if (isPlainObj(m.bookmarks)) { for (const l of Object.values(m.bookmarks)) for (const b of Array.isArray(l) ? l : []) if (b?.it) m.stars[b.it] ||= 1; delete m.bookmarks; return true; } // 书签并入收藏
  return false;
}
/** @type {() => Prefs} */
const P = () => Store.docs['app/prefs'];
/** @type {() => Plan} */
const plan = () => S().plan;
const saveState = () => Store.put('app/state', S());
const savePrefs = () => Store.put('app/prefs', P());
/** @returns {DayStats} */
function todayStats() { const k = dayKey(); const t = S().stats[k] ||= { n: 0, r: 0, ok: 0, bad: 0, sec: 0, c: {} }; t.c ||= {}; return t; }
function logEvent(text) { const l = S().log ||= []; l.push({ t: Date.now(), text }); if (l.length > 80) l.splice(0, l.length - 80); }
/** @param {string} cid @returns {CoursePlan} */
function coursePlan(cid) { return plan().courses[cid] ||= { on: true, pace: 10, target: '' }; }
