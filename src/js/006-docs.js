/* ============ 文档校验：外部进来的数据（导入的备份、旧版本或出错留下的数据）先查结构再用 ============ */
/* 界面模板会把各种 id 拼进 HTML 属性和选择器字符串，所以 id 里不能有引号、尖括号、&、反斜杠、反引号和控制字符；把住入口，模板里就不会被注入。
   不限长度、不限其他字符：App 生成的 id 可能超过 safeId 的 64 位（小节、卡片 id 由课程 id 拼出来），旧版本和课程包里的 id 可能带点号等。
   只查「会导致注入或让 App 崩溃」的结构问题，App 自己写出的数据（包括旧版本写的）都能通过。返回问题描述，没问题返回 ''。 */
const ID_BAD = /[\p{Cc}"'<>&\\`]/u;
const idStr = v => typeof v === 'string' && v !== '' && !ID_BAD.test(v);
const idOk = v => v == null || v === '' || idStr(v);
const arrOk = (a, ok) => a == null || (Array.isArray(a) && a.every(ok));
const kindOf = v => Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
const itemOk = it => isPlainObj(it) && idStr(it.id) && idOk(it._packId)
  && ['kps', 'requires', 'related'].every(k => arrOk(it[k], idStr));
const jobStepOk = step => isPlainObj(step) && idStr(step.sec)
  && arrOk(step.kpIds, idStr) && arrOk(step.prior, kp => isPlainObj(kp) && idStr(kp.id) && typeof kp.title === 'string')
  && arrOk(step.parts, p => typeof p === 'string') && arrOk(step.draft, itemOk);
/* 作答 / 提问记录：c 是课程 id；对话里提问、没归到小节时存的是对话关联的课程列表 */
const recOk = r => isPlainObj(r) && idOk(r.id) && idOk(r.s) && (Array.isArray(r.c) ? r.c.every(idOk) : idOk(r.c)) && idOk(r.item);
/** @param {string} path @param {any} doc @returns {string} */
function docProblem(path, doc) {
  if (!isPlainObj(doc)) return '不是对象';
  const i = path.indexOf('/'), kind = path.slice(0, i), id = path.slice(i + 1);
  if (kind === 'app') return path === 'app/state' ? stateProblem(doc) : '';
  if (!idStr(id)) return 'id 不合法';
  switch (kind) {
    case 'course':
      return doc.id === id && (doc.cover == null || typeof doc.cover === 'string') && (doc.assets == null || isPlainObj(doc.assets))
        && arrOk(doc.chapters, ch => isPlainObj(ch) && idStr(ch.id) && arrOk(ch.sections, s => isPlainObj(s) && idStr(s.id))) ? '' : '课程结构不对';
    case 'sec': return arrOk(doc.items, itemOk) && arrOk(doc.order, idStr) ? '' : '小节内容不对';
    case 'srs': return doc.c == null || (isPlainObj(doc.c) && Object.entries(doc.c).every(([k, v]) => idStr(k) && isPlainObj(v))) ? '' : '复习记录不对';
    case 'note': return doc.id === id && idOk(doc.course) && idOk(doc.sec) && (doc.imgs == null || isPlainObj(doc.imgs)) ? '' : '笔记结构不对';
    case 'mat': return doc.id === id && idOk(doc.course) ? '' : '资料结构不对';
    case 'job': return doc.id === id && idOk(doc.course) && idOk(doc.mat) && arrOk(doc.steps, jobStepOk) ? '' : '整理任务结构不对';
    case 'att': case 'ask': return arrOk(doc.a, recOk) ? '' : '记录结构不对';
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
