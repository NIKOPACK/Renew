/* ============ 文档校验：外部进来的数据（导入的备份、旧版本或出错留下的数据）先查结构再用 ============ */
/* 界面模板会把各种 id 直接拼进 HTML 属性，所以 id 只能是字母、数字、- 和 _（safeId）；把住入口，模板里就不会被注入。
   只查「会导致注入或让 App 崩溃」的结构问题，App 自己写出的数据都能通过。返回问题描述，没问题返回 ''。 */
const idOk = v => v == null || v === '' || !!safeId(v);
const arrOk = (a, ok) => a == null || (Array.isArray(a) && a.every(ok));
const kindOf = v => Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
const itemOk = it => isPlainObj(it) && !!safeId(it.id) && arrOk(it.kps, x => !!safeId(x));
/** @param {string} path @param {any} doc @returns {string} */
function docProblem(path, doc) {
  if (!isPlainObj(doc)) return '不是对象';
  const i = path.indexOf('/'), kind = path.slice(0, i), id = path.slice(i + 1);
  if (kind === 'app') return path === 'app/state' ? stateProblem(doc) : '';
  if (!safeId(id)) return 'id 不合法';
  switch (kind) {
    case 'course':
      return doc.id === id && arrOk(doc.chapters, ch => isPlainObj(ch) && !!safeId(ch.id)
        && arrOk(ch.sections, s => isPlainObj(s) && !!safeId(s.id) && arrOk(s.points, p => typeof p === 'string'))) ? '' : '课程结构不对';
    case 'sec': return arrOk(doc.items, itemOk) && arrOk(doc.order, x => !!safeId(x)) ? '' : '小节内容不对';
    case 'srs': return doc.c == null || (isPlainObj(doc.c) && Object.entries(doc.c).every(([k, v]) => !!safeId(k) && isPlainObj(v))) ? '' : '复习记录不对';
    case 'note': return doc.id === id && idOk(doc.course) && idOk(doc.sec) && (doc.imgs == null || isPlainObj(doc.imgs)) ? '' : '笔记结构不对';
    case 'mat': case 'job': return doc.id === id && idOk(doc.course) ? '' : '资料结构不对';
    case 'att': case 'ask': return arrOk(doc.a, r => isPlainObj(r) && idOk(r.id) && idOk(r.s) && idOk(r.c) && idOk(r.item) && arrOk(r.kps, x => !!safeId(x))) ? '' : '记录结构不对';
  }
  return '';
}
/* 学习数据：顶层字段的类型要和默认值一致（对象 / 数组 / 数字），可选的表也必须是对象 */
function stateProblem(s) {
  const d = defaultState();
  for (const k in d) if (s[k] != null && kindOf(s[k]) !== kindOf(d[k])) return k + ' 类型不对';
  if (s.plan != null && s.plan.courses != null && !isPlainObj(s.plan.courses)) return 'plan.courses 类型不对';
  for (const k of ['notes', 'hist', 'reports', 'reading', 'home']) if (s[k] != null && !isPlainObj(s[k])) return k + ' 类型不对';
  return '';
}
/* 启动时：有问题的文档先不载入（只是不放进内存，存储里的原件不删），免得整个 App 打不开 */
function setAsideBadDocs() {
  for (const k of Object.keys(Store.docs)) {
    if (k === 'app/state' || k === 'app/prefs' || !DOC_RE.test(k)) continue;
    const p = docProblem(k, Store.docs[k]);
    if (p) { Store.aside[k] = Store.docs[k]; delete Store.docs[k]; console.warn('没有载入有问题的数据', k, p); }
  }
}
