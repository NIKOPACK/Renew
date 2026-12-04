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
