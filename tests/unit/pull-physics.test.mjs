import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const env = load(['056-pull-physics.js'], {
  $: () => null,
  Motion: { ok: () => true, haptic() {}, pop() {} },
  document: { documentElement: { scrollHeight: 1000 } },
  addEventListener() {},
  removeEventListener() {},
  requestAnimationFrame() { return 1; },
  cancelAnimationFrame() {},
});

test('pullRubberBand is monotonically increasing, concave, and bounded below maxStretch', () => {
  assert.equal(env.pullRubberBand(0), 0);
  assert.equal(env.pullRubberBand(-30), 0);
  const y1 = env.pullRubberBand(40);
  const y2 = env.pullRubberBand(120);
  const y3 = env.pullRubberBand(500);
  const yBig = env.pullRubberBand(1e6);
  assert.ok(y1 > 0 && y2 > y1 && y3 > y2);
  assert.ok(yBig < env.PULL_CFG.maxStretch);
  // Concave resistance: marginal stretch slows down as raw grows
  const slopeEarly = env.pullRubberBand(20) / 20;
  const slopeLate = (env.pullRubberBand(220) - env.pullRubberBand(200)) / 20;
  assert.ok(slopeLate < slopeEarly);
});

test('pullInverseBand inverts pullRubberBand accurately across working range', () => {
  for (const y of [0, 5, 24, 52, 90]) {
    const raw = env.pullInverseBand(y);
    const back = env.pullRubberBand(raw);
    assert.ok(Math.abs(back - y) < 1e-6, `Expected ${y}, got ${back}`);
  }
});

test('pullInertiaStep coasts forward with velocity and decays smoothly to rest', () => {
  let st = { raw: 0, v: 600 };
  let steps = 0;
  while (!st.stopped && steps < 120) {
    st = env.pullInertiaStep(st, 1 / 60);
    steps++;
  }
  assert.equal(st.stopped, true);
  assert.equal(st.v, 0);
  assert.ok(st.raw > 40 && st.raw < 150, `Expected smooth inertial coast distance, got ${st.raw}`);
  assert.ok(steps >= 8 && steps <= 45, `Expected natural coast duration, got ${steps} frames`);
});

test('pullSpringStep returns smoothly from stretched offset to 0 without divergence', () => {
  let st = { y: 48, v: 0, settled: false };
  let steps = 0;
  while (!st.settled && steps < 90) {
    st = env.pullSpringStep(st, 0, 1 / 60);
    assert.ok(st.y >= 0 && st.y <= 48.01);
    steps++;
  }
  assert.equal(st.settled, true);
  assert.equal(st.y, 0);
  assert.equal(st.v, 0);
  assert.ok(steps >= 8 && steps <= 60, `Expected crisp spring settle, got ${steps} frames`);
});
