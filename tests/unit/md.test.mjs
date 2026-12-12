import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const g = load(['000-util.js', '030-markdown.js'], { window: {}, Viz: { has: () => false }, tileIco: n => `<i ${n}>` });
test('md：转义 HTML、行内强调、列表、表格', () => {
  assert.equal(g.md('<b>x</b> **粗**'), '<p>&lt;b&gt;x&lt;/b&gt; <strong>粗</strong></p>');
  assert.equal(g.md('- a\n- b'), '<ul><li>a</li><li>b</li></ul>');
  assert.match(g.md('| a | b |\n|---|---|\n| 1 | 2 |'), /<table><thead><tr><th>a<\/th><th>b<\/th>/);
});
test('md：填空 {{}} 在 cloze 模式下编号', () => {
  assert.match(g.md('{{甲}} 和 {{乙}}', { cloze: true }), /data-i="0".*data-i="1"/);
});
test('plain：去掉 Markdown 标记', () => { assert.equal(g.plain('# 标题\n- **粗** `x`'), '标题 粗 x'); });
test('md：渲染块级与行内图片、图注、asset: 协议，跳过代码块并拦截危险协议', () => {
  const fig = g.md('![分层图](asset:a123 "图 1-1")');
  assert.match(fig, /<figure class="cfig">.*data-cimg="a123".*<figcaption>图 1-1<\/figcaption>/);
  const inl = g.md('见图 ![示意图](https://example.com/a.png) 说明');
  assert.match(inl, /<img class="cimg-inl" src="https:\/\/example\.com\/a\.png"/);
  const code = g.md('```\n![x](https://example.com/a.png)\n```');
  assert.doesNotMatch(code, /<img/);
  const bad1 = g.md('![xss](javascript:alert(1))');
  assert.doesNotMatch(bad1, /<img/);
  const bad2 = g.md('![svg](data:image/svg+xml;base64,PHN2Zz4=)');
  assert.doesNotMatch(bad2, /<img/);
  assert.equal(g.plain('结论 ![图1](asset:k1) 内容'), '结论 图1 内容');
});
test('prettyTexFallback 与 previewHTML：公式安全渲染与降级、不裸露源码、转义 HTML', () => {
  const fb = g.prettyTexFallback('C = W\\log_2(1 + S/N) + \\frac{1}{2}');
  assert.doesNotMatch(fb, /\\|\{|\}/);
  assert.match(fb, /log₂/);
  assert.match(fb, /1\/2/);

  const noK = g.previewHTML('**香农定理**：$C = W\\log_2(1 + S/N)$ 与 $$E = mc^2$$ <script>x</script>', 120);
  assert.doesNotMatch(noK, /\$|<script>/);
  assert.match(noK, /<code class="tex">.*log₂.*<\/code>/);
  assert.match(noK, /&lt;script&gt;x&lt;\/script&gt;/);

  const mk = { renderToString: s => `<span class="katex">${s}</span>` };
  const g2 = load(['000-util.js', '030-markdown.js'], { window: { katex: mk }, katex: mk, Viz: { has: () => false }, tileIco: n => `<i ${n}>` });
  const withK = g2.previewHTML('公式：$C = W\\log_2(1 + S/N)$', 80);
  assert.match(withK, /<span class="katex">C = W\\log_2\(1 \+ S\/N\)<\/span>/);
  assert.doesNotMatch(withK, /\$/);
});
