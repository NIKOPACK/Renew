/* 同一份分批计划供单节生成、空节补全和教材整理使用。数量是模型目标，不截掉多写的卡片。 */
function generationBatches({ points = [], material = '', kpN = null, qN = null, images = [], source = '' } = {}) {
  const size = material.trim().length;
  const estimate = Math.max(points.length, Math.ceil(size / 550), points.length || size ? 1 : 4);
  const kp = kpN ?? estimate;
  const q = qN ?? (kp || estimate);
  if (![kp, q].every(n => Number.isSafeInteger(n) && n >= 0) || !kp && !q) throw new Error('请填写非负整数，并至少生成一张卡片');
  const batches = Math.max(Math.ceil(kp / 6), Math.ceil(q / 8), Math.ceil(material.length / 10000));
  if (batches > Math.max(kp, q)) throw new Error('所选资料较长，请选自动数量或缩小资料范围');
  const split = (n, i, round) => round(n * (i + 1) / batches) - round(n * i / batches);
  let start = 0;
  return Array.from({ length: batches }, (_, i) => {
    let end = Math.round(material.length * (i + 1) / batches);
    if (i < batches - 1) {
      // 优先在段落、句末换批，并保留所有原文字符。
      const lookback = Math.min(450, Math.floor(material.length / batches / 4));
      const near = material.slice(end - lookback, end);
      const boundary = Math.max(near.lastIndexOf('\n'), near.lastIndexOf('。'));
      if (boundary >= 0) end += boundary - lookback + 1;
      if (/[\uD800-\uDBFF]/.test(material.charAt(end - 1))) end++;
    }
    const batch = {
      // 知识点少于批次数时，先写知识点，让后面各批的练习有明确的关联对象。
      kpN: split(kp, i, Math.ceil), qN: split(q, i, Math.floor), material: material.slice(start, end), images, source,
      points: points.slice(Math.ceil(points.length * i / batches), Math.ceil(points.length * (i + 1) / batches))
    };
    start = end;
    return batch;
  });
}
function generationPrompt(sec, batch, i, total, existing, options = {}) {
  const prior = options.prior?.map(kp => kp.title).join('；');
  return genPrompt({
    course: COURSES.get(sec.course), chap: CHAPS.get(sec.chap), sec: { ...sec, points: batch.points },
    kpN: batch.kpN, qN: batch.qN, material: batch.material, hasImages: !!(batch.images?.length || batch.scan),
    existing, weak: options.weak, focus: [
      options.focus,
      prior && `本教材前面小节的知识点标题：${prior}。确需先学才能理解时用 @requires，适合对照时用 @related，综合题可用 @kp。只抄准确标题，不要按目录顺序强行关联。`,
      total > 1 && `当前是本节第 ${i + 1}/${total} 批。只编写当前批次内容，避免与前面批次重复。`
    ].filter(Boolean).join('\n')
  });
}
function generatedCards(sec, texts, batches, tag = 'g', { prior = [], editing = [] } = {}) {
  const items = [], errors = [], groups = [];
  const allowed = new Map(editing.map(it => [it.id, it.t])), reused = new Set();
  for (const [i, text] of texts.entries()) {
    const r = parseDSL(text, sec.id, tag + i.toString(36) + '-', { resolve: false });
    const source = batches[i]?.source;
    for (const it of r.items) {
      // 本地编辑只可沿用本草稿内已有的同类 ID。模型回传的 @id 永远只是临时别名。
      if (allowed.get(it._sourceId) === it.t) {
        if (reused.has(it._sourceId)) errors.push('草稿中 @id 重复 · ' + it._sourceId);
        reused.add(it._sourceId);
        it.id = it._sourceId;
      }
      it.src = 'ai';
      if (source) it.meta = { ...it.meta, source };
    }
    errors.push(...r.errors.map(e => `第 ${i + 1} 批 · ${e}`));
    groups.push(r.items);
    items.push(...r.items);
  }
  const context = courseSecs(COURSES.get(sec.course)).flatMap(secKps);
  const lookup = buildKpIndex([...items, ...context, ...prior.map(kp => ({ ...kp, t: 'kp' }))]);
  const local = buildKpIndex([...items, ...secKps(sec)]);
  for (const group of groups) resolveKpRefs(group, [], lookup, local);
  for (const it of items) delete it._sourceId;
  return { items, errors };
}
// 仅在一批完整返回且可以解析时记入检查点；停止、截断或失败时从这一批继续。
async function generateCardBatches(sec, batches, options) {
  const { texts = [], signal, onProgress, checkpoint, getImages } = options;
  const existing = secItems(sec).map(it => it.title || plain(it.q).slice(0, 28));
  const remember = items => {
    for (const it of items) existing.push(it.title || plain(it.q).slice(0, 28));
  };
  for (const text of texts) remember(parseDSL(text, sec.id, 'g', { resolve: false }).items);
  for (let i = texts.length; i < batches.length; i++) {
    if (signal.aborted) throw { code: 'cancelled' };
    const batch = batches[i];
    onProgress?.(i, batches.length, 0);
    const images = batch.scan ? await getImages(batch) : batch.images;
    if (signal.aborted) throw { code: 'cancelled' };
    const prompt = generationPrompt(sec, batch, i, batches.length, existing.join('；'), options);
    const { text, truncated } = await AI.fn(prompt, {
      signal, cache: false, ...(images?.length ? { images } : {}),
      onText: ({ text }) => onProgress?.(i, batches.length, (text.match(/^::/gm) || []).length)
    });
    if (signal.aborted) throw { code: 'cancelled' };
    if (truncated) throw { code: 'truncated', text };
    const r = parseDSL(text, sec.id, 'g', { resolve: false });
    if (!r.items.length || (options.strict && r.errors.length)) throw new Error(r.errors[0] || '没有解析出内容');
    texts.push(text); remember(r.items); checkpoint?.();
  }
  return generatedCards(sec, texts, batches, 'g', { prior: options.prior });
}
function selectedCardAudit(sec, picked, pending = []) {
  // 关联可以跨节，但预览仅报告本次选择的卡片。
  const all = courseSecs(COURSES.get(sec.course)).flatMap(secItems);
  const list = [...all, ...picked], audit = auditCourseSections([{ ...sec, items: list }], new Map(pending.map(kp => [kp.id, kp.title])));
  const ids = new Set(picked.map(it => it.id));
  const covered = new Set(list.flatMap(it => cardRefs(it.kps)));
  const kps = picked.filter(it => !isQ(it)), qs = picked.filter(isQ);
  return {
    kp: kps.length, questions: qs.length, details: kps.filter(it => it.d?.trim()).length,
    linked: qs.filter(q => cardRefs(q.kps).some(k => ids.has(k) || ITEMS.get(k)?.course === sec.course && visible(ITEMS.get(k)))).length,
    covered: kps.filter(k => covered.has(k.id)).length,
    issues: audit.issues.filter(x => ids.has(x.item?.id))
  };
}
