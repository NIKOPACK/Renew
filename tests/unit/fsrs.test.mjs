import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
process.env.TZ = 'Asia/Shanghai';
const state = { plan: { retention: 0.9 } };
const g = load(['000-util.js', '020-fsrs.js'], { Store: { docs: { 'app/state': state } }, S: () => state, plan: () => state.plan, document: {} });
const T0 = Date.UTC(2026, 0, 1, 2); // 北京时间 10:00
test('新卡评「好」：稳定度取 w[2]，间隔按保留率 0.9 取整', () => {
  const st = g.schedule(null, 3, T0, g.W);
  assert.equal(st.s, g.W[2]); assert.equal(st.reps, 1); assert.equal(st.ivl, 4);
  assert.equal(st.due, g.dayStart(T0) + 4 * g.DAY);
});
test('答错：10 分钟后再来，lapses+1', () => {
  const st = g.schedule(g.schedule(null, 3, T0, g.W), 1, T0 + 5 * g.DAY, g.W);
  assert.equal(st.ivl, 0); assert.equal(st.lapses, 1); assert.equal(st.due, T0 + 5 * g.DAY + 600e3);
});
test('fsrsW 个性化参数不合法时退回默认参数', () => {
  state.plan.fsrsW = [1, 2, 3]; assert.equal(g.Wp(), g.W); delete state.plan.fsrsW;
});
test('快照：一串评分后的状态不变（特征测试）', ctx => {
  let st = null, t = T0; const out = [];
  for (const r of [3, 3, 2, 1, 4, 3]) { st = g.schedule(st, r, t, g.W); out.push([st.ivl, +st.s.toFixed(4), +st.d.toFixed(4)]); t = st.due; }
  ctx.assert.snapshot(structuredClone(out));
});
