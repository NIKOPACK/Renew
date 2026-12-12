import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import katex from 'katex';
import { ROOT, segments } from '../../scripts/sources.mjs';
import { lintTarget } from '../../scripts/lint.mjs';
import { arb, forAll, loadSrc } from './prop.mjs';

function makeDocHarness() {
  return loadSrc(['000-util.js', '005-store.js', '006-docs.js', '010-state.js'], {
    document: { addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Platform: { writeDoc() {}, dropDoc() {}, saveKeys() {} },
  });
}

test('属性[b5d3edc/7968c96]：docProblem 绝不误拦合法的长 id、带点号 id、课程列表 c 与非字符串 points', () => {
  const g = makeDocHarness();
  const validDocGen = r => {
    const id = arb.appId(1, 130)(r);
    const kind = r.pick(['course', 'sec', 'srs', 'note', 'mat', 'job', 'att', 'ask', 'app/state']);
    if (kind === 'app/state') return ['app/state', g.defaultState()];
    if (kind === 'course') {
      const chId = arb.appId(1, 130)(r);
      const secId = arb.appId(1, 130)(r);
      return [
        `course/${id}`,
        {
          id,
          cover: r.bool() ? `asset:${arb.safeId(1, 12)(r)}` : null,
          assets: r.bool() ? { a1: { u: 'https://example.com/a.png' } } : undefined,
          chapters: [{ id: chId, sections: [{ id: secId, points: [1, '要点', true] }] }],
        },
      ];
    }
    if (kind === 'sec') {
      const itemIds = arb.array(arb.appId(1, 140), 0, 5)(r);
      return [`sec/${id}`, { items: itemIds.map(itId => ({ id: itId, t: 'kp', kps: ['k.1', arb.appId(1, 80)(r)] })), order: itemIds }];
    }
    if (kind === 'srs') {
      const cardId = arb.appId(1, 140)(r);
      return [`srs/${id}`, { c: { [cardId]: { reps: r.int(0, 10), lapses: r.int(0, 5) } } }];
    }
    if (kind === 'note') {
      return [`note/${id}`, { id, course: r.bool() ? arb.appId(1, 100)(r) : '', sec: r.bool() ? null : arb.appId(1, 100)(r), imgs: { i1: { l: 'b1' } } }];
    }
    if (kind === 'mat' || kind === 'job') {
      return [`${kind}/${id}`, { id, course: r.bool() ? '' : arb.appId(1, 100)(r) }];
    }
    if (kind === 'att') {
      return [`att/${id}`, { a: [{ id: arb.appId(1, 130)(r), s: arb.appId(1, 130)(r), c: arb.appId(1, 100)(r), kps: ['k.1', 'k.2'] }] }];
    }
    return [`ask/${id}`, { a: [{ id: arb.appId(1, 130)(r), c: r.bool() ? [arb.appId(1, 80)(r), arb.appId(1, 80)(r)] : '', s: '', item: r.bool() ? arb.appId(1, 130)(r) : '' }] }];
  };
  forAll(validDocGen, ([p, doc]) => {
    assert.equal(g.docProblem(p, doc), '', `${p} should be valid`);
  }, { runs: 150 });
});

test('属性[b5d3edc/7968c96]：docProblem 必拦截任意含注入/选择器破坏字符的 id 或错误顶层类型', () => {
  const g = makeDocHarness();
  const badDocGen = r => {
    const bad = arb.badId()(r);
    const kind = r.pick(['path', 'course_ch', 'course_sec', 'sec_item', 'sec_order', 'srs_key', 'note_course', 'att_s', 'ask_c_arr', 'state_type']);
    switch (kind) {
      case 'path': return [`sec/${bad}`, { items: [] }];
      case 'course_ch': return ['course/c1', { id: 'c1', chapters: [{ id: bad, sections: [] }] }];
      case 'course_sec': return ['course/c1', { id: 'c1', chapters: [{ id: 'ch1', sections: [{ id: bad }] }] }];
      case 'sec_item': return ['sec/s1', { items: [{ id: bad }] }];
      case 'sec_order': return ['sec/s1', { items: [], order: [bad] }];
      case 'srs_key': return ['srs/c1', { c: { [bad]: {} } }];
      case 'note_course': return ['note/n1', { id: 'n1', course: bad }];
      case 'att_s': return ['att/2026-12', { a: [{ id: 'k1', s: bad }] }];
      case 'ask_c_arr': return ['ask/2026-12', { a: [{ id: 'q1', c: ['ok', bad] }] }];
      default: {
        const st = g.defaultState();
        const field = r.pick(['stats', 'log', 'sec', 'stars', 'plan']);
        st[field] = field === 'log' ? {} : [];
        return ['app/state', st];
      }
    }
  };
  forAll(badDocGen, ([p, doc]) => {
    assert.notEqual(g.docProblem(p, doc), '', `${p} must be rejected`);
  }, { runs: 150 });
});

test('属性[b5d3edc]：setAsideBadDocs 严格隔离坏文档，不误删 app/* 与外部键，put/drop 清理 aside', () => {
  const gen = r => {
    const goodCount = r.int(1, 5);
    const badCount = r.int(1, 5);
    const docs = {
      'app/state': { stats: [] }, // app/* 不进入 aside，交给 boot 默认值修复
      'app/prefs': { fs: 17 },
      'foreign/k': 42,
    };
    const goodKeys = [];
    const badKeys = [];
    for (let i = 0; i < goodCount; i++) {
      const k = `sec/good_${i}_${arb.safeId(2, 6)(r)}`;
      docs[k] = { items: [{ id: `it_${i}` }] };
      goodKeys.push(k);
    }
    for (let i = 0; i < badCount; i++) {
      const k = `sec/bad_${i}_${arb.safeId(2, 6)(r)}`;
      docs[k] = r.bool() ? { items: 'broken' } : { items: [{ id: arb.badId()(r) }] };
      badKeys.push(k);
    }
    return { docs, goodKeys, badKeys };
  };
  forAll(gen, ({ docs, goodKeys, badKeys }) => {
    const g = makeDocHarness();
    Object.assign(g.Store.docs, structuredClone(docs));
    g.setAsideBadDocs();
    for (const k of goodKeys) {
      assert.ok(g.Store.docs[k], `good doc ${k} kept`);
      assert.equal(g.Store.aside[k], undefined);
    }
    for (const k of badKeys) {
      assert.equal(g.Store.docs[k], undefined, `bad doc ${k} removed from docs`);
      assert.ok(g.Store.aside[k], `bad doc ${k} moved to aside`);
    }
    assert.ok(g.Store.docs['app/state'] && g.Store.docs['app/prefs'] && g.Store.docs['foreign/k'] === 42);
    // Store.put / Store.drop 必须清掉对应的 aside 记录
    const k0 = badKeys[0];
    g.Store.put(k0, { items: [{ id: 'fixed' }] });
    assert.equal(g.Store.aside[k0], undefined);
    if (badKeys[1]) {
      g.Store.drop(badKeys[1]);
      assert.equal(g.Store.aside[badKeys[1]], undefined);
    }
  }, { runs: 60 });
});

test('属性[5dac038/working]：safeImgSrc / safeColor / safeId / esc 拦截所有注入与危险协议', () => {
  const g = loadSrc(['000-util.js'], {});
  forAll(
    arb.oneOf(arb.xssPayload(), arb.badId(), arb.string('abcdef0123456789#;():"\'<> \n\t/.', 0, 40)),
    raw => {
      const img = g.safeImgSrc(raw);
      if (img !== '') {
        assert.ok(!/[\s"'<>\\`\x00-\x1f\x7f]/.test(img), `unsafe chars in ${img}`);
        assert.ok(!/^(?:javascript:|vbscript:|data:image\/svg\+xml|data:text\/html)/i.test(img));
        assert.ok(!img.includes('..'));
      }
      const col = g.safeColor(raw);
      assert.match(col, /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
      const sid = g.safeId(raw);
      if (sid !== '') assert.match(sid, /^[a-zA-Z0-9_-]{1,64}$/);
      const escaped = g.esc(raw);
      assert.ok(!/[<>"']/.test(escaped), `unescaped html in ${escaped}`);
    },
    { runs: 200 },
  );
  // 合法媒体协议必须放行
  forAll(
    arb.record({ k: arb.safeId(1, 20), sub: arb.safeId(1, 20), mime: arb.pick(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']) }),
    ({ k, sub, mime }) => {
      assert.equal(g.safeImgSrc(`asset:${k}`), `asset:${k}`);
      assert.equal(g.safeImgSrc(`img:${k}`), `img:${k}`);
      assert.equal(g.safeImgSrc(`https://example.com/${k}/${sub}.png`), `https://example.com/${k}/${sub}.png`);
      assert.equal(g.safeImgSrc(`data/assets/${k}/${sub}.png`), `data/assets/${k}/${sub}.png`);
      assert.equal(g.safeImgSrc(`data:${mime};base64,AAAA`), `data:${mime};base64,AAAA`);
    },
    { runs: 60 },
  );
});

test('属性[0617567/e8e60b6/QA#5]：md / previewHTML / prettyTexFallback 安全渲染且不裸露公式或 XSS', () => {
  const g = loadSrc(['000-util.js', '030-markdown.js'], {
    window: { katex },
    katex,
    Viz: { has: () => false },
    tileIco: n => `<i ${n}>`,
  });
  const docGen = r => {
    const texExpr = r.pick(['C = W\\log_2(1 + S/N)', '\\frac{a+b}{c}', '\\sum_{i=1}^n x_i', 'E = mc^2']);
    const xss = arb.xssPayload()(r);
    const url = r.pick(['https://example.com/a.png', 'javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'asset:fig1']);
    return `**${xss}**\n- ![alt](${url} "标题")\n- 公式 $${texExpr}$ 与\n$$${texExpr}$$`;
  };
  forAll(docGen, src => {
    const html = g.md(src);
    assert.doesNotMatch(html, /<script/i);
    assert.doesNotMatch(html, /<[^>]*\sonerror=/i);
    assert.doesNotMatch(html, /<[^>]*\sonload=/i);
    assert.doesNotMatch(html, /src=["'](?:javascript:|data:image\/svg\+xml)/i);
    const pv = g.previewHTML(src, 140);
    assert.doesNotMatch(pv, /<script/i);
    assert.doesNotMatch(pv, /<[^>]*\sonerror=/i);
    assert.doesNotMatch(pv, /\$/);
    const fb = g.prettyTexFallback('\\frac{a + b}{c} + \\alpha_{12}');
    assert.doesNotMatch(fb, /\\|\{|\}/);
  }, { runs: 100 });

  // e8e60b6：KaTeX >= 0.16.47 修复 \edef 嵌套绕过 maxExpand 的卡死问题
  forAll(arb.int(6, 20), depth => {
    let expr = 'x';
    for (let i = 0; i < depth; i++) expr = `\\edef\\a${i}{\\a${i}}` + expr;
    const t0 = performance.now();
    const out = g.tex(expr, false);
    assert.ok(performance.now() - t0 < 200, `KaTeX nested macro took too long at depth ${depth}`);
    assert.equal(typeof out, 'string');
  }, { runs: 20 });
});

test('属性[982276e]：applyPrefs 对任意 null 设置项传入 null 而非字面量 "null"', () => {
  forAll(
    arb.record({
      lh: arb.oneOf(() => null, arb.float(1.3, 2.2)),
      math: arb.oneOf(() => null, arb.float(0.7, 1.6)),
      code: arb.oneOf(() => null, arb.float(0.6, 1.2)),
      tbl: arb.oneOf(() => null, arb.float(0.65, 1.15)),
      theme: arb.pick(['auto', 'light', 'dark', 'eye']),
    }),
    prefs => {
      const props = new Map();
      const docEl = { style: { setProperty: (k, v) => props.set(k, v) }, dataset: {}, classList: { toggle() {} } };
      const g = loadSrc(['000-util.js', '040-prefs.js'], {
        P: () => ({ fs: 17, pgap: 0.7, pad: 18, font: 'system', ...prefs }),
        Platform: { onTheme() {} },
        document: { documentElement: docEl, body: { classList: { toggle() {} } }, head: { append() {} }, querySelector: () => null },
      });
      g.applyPrefs();
      for (const [k, v] of props) {
        assert.notEqual(v, 'null', `CSS variable ${k} received literal "null"`);
        assert.notEqual(v, 'undefined', `CSS variable ${k} received literal "undefined"`);
      }
      for (const k of ['lh', 'math', 'code', 'tbl']) {
        if (prefs[k] === null) assert.equal(props.get('--' + k), null);
      }
    },
    { runs: 60 },
  );
});

test('属性[08a857f/832b51a/QA#5]：拼接脚本无重名顶层定义，构建产物含安全 CSP、iOS 协议与 KaTeX swap/preload', () => {
  const issues = lintTarget('app', segments('app'), { onlyRedeclare: true });
  assert.deepEqual(issues, []);

  const buildSrc = fs.readFileSync(path.join(ROOT, 'scripts/build.mjs'), 'utf8');
  assert.match(buildSrc, /capacitor:\/\/localhost/);
  assert.match(buildSrc, /object-src 'none'/);
  assert.match(buildSrc, /base-uri 'none'/);
  assert.match(buildSrc, /form-action 'none'/);
  assert.doesNotMatch(buildSrc, /script-src[^,\n]*'unsafe-inline'/);
  assert.doesNotMatch(buildSrc, /script-src[^,\n]*'unsafe-eval'/);
  assert.match(buildSrc, /font-display:swap/);
  assert.match(buildSrc, /KaTeX_Main-Regular/);
});
