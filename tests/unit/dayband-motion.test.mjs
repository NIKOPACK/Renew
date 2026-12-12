import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeEnv(motionOn = true) {
  const ls = new Map();
  let seq = 1;
  const animCalls = [];
  const makeNode = (tag = 'i') => ({
    tagName: tag.toUpperCase(),
    className: '',
    dataset: {},
    style: { setProperty() {} },
    setAttribute() {},
    append() {},
    remove() {},
    animate: (kf, opt) => {
      animCalls.push({ tag, kf, opt });
      return { onfinish: null, oncancel: null };
    },
  });
  const g = load([
    '000-util.js',
    '001-icons.js',
    '005-store.js',
    '010-state.js',
    '015-content.js',
    '020-fsrs.js',
    '025-derive.js',
    '027-attempts.js',
    '028-mastery.js',
    '040-prefs.js',
    '055-motion.js',
    '065-today.js',
    '067-homecfg.js',
    '066-home.js',
    '086-asks.js',
    '090-session.js',
    '100-new-course.js',
  ], {
    window: {},
    innerWidth: 390,
    innerHeight: 844,
    scrollY: 0,
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: fn => fn(16),
    getComputedStyle: () => ({ position: 'static', getPropertyValue: () => '#3461f0' }),
    matchMedia: () => ({ matches: !motionOn, addEventListener() {} }),
    document: {
      documentElement: {},
      activeElement: null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: tag => ({
        ...makeNode(tag),
        innerHTML: '',
        content: { firstElementChild: makeNode(tag) },
      }),
      body: { append() {}, classList: { contains: () => false, toggle() {} } },
    },
    localStorage: {
      getItem: k => ls.get(k) ?? null,
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: k => ls.delete(k),
      clear: () => ls.clear(),
    },
    Platform: {
      id: 'test',
      native: false,
      aiConfigurable: false,
      loadDocs: async () => ({}),
      writeDoc: () => {},
      dropDoc: () => {},
      saveKeys: () => {},
      cloudDb: async () => null,
      haptic: () => {},
    },
    newId: p => `${p}${seq++}`,
    logEvent: () => {},
  });
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS, motion: motionOn };
  return { g, animCalls, makeNode };
}

describe('Unified Dayband Check-in State & Micro-Animations', () => {
  it('removes external 已打卡 block and unifies 3-stage streak flame + scaleX progress bar', () => {
    const { g } = makeEnv(true);
    const c = g.createCourse({
      title: '测试课程',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 导论' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_1', t: 'kp', title: '概念 A', q: '- 要点 1' },
      { id: 'kp_2', t: 'kp', title: '概念 B', q: '- 要点 2' },
    ]);
    g.coursePlan(c.id).on = true;
    g.coursePlan(c.id).pace = 4;

    // Stage 1: No streak, not checked in today
    const html0 = g.dayBandHTML();
    assert.ok(!html0.includes('db-ck'), 'must not render legacy external .db-ck pill');
    assert.ok(!html0.includes('已打卡'), 'must not render external 已打卡 text');
    assert.ok(html0.includes('transform:scaleX(0.0000)'), 'uses GPU scaleX progress bar');
    assert.ok(!html0.includes('ck-today') && !html0.includes('fire warm'));

    // Stage 2: Yesterday checked in (active streak = 1), today not yet checked in -> warm flame
    const yesterday = g.addDays(g.dayKey(), -1);
    g.S().checkins[yesterday] = 1;
    const htmlWarm = g.dayBandHTML();
    assert.ok(htmlWarm.includes('fire warm'), 'renders warm streak state before today check-in');
    assert.ok(!htmlWarm.includes('db-ck'));

    // Stage 3: Today checked in + 2/4 learned -> lit ck-today flame + accessible 今日已达标 label + 0.5 scaleX
    const today = g.dayKey();
    g.S().stats[today] = { n: 2, r: 0, ok: 0, bad: 0, sec: 30, c: { [c.id]: 2 } };
    g.S().checkins[today] = 1;
    const htmlCk = g.dayBandHTML();
    assert.ok(!htmlCk.includes('db-ck'), 'still no external .db-ck block after checking in');
    assert.ok(!htmlCk.includes('已打卡'), 'still no discordant 已打卡 badge');
    assert.ok(htmlCk.includes('fire lit ck-today'), 'unifies today check-in into glowing streak flame');
    assert.ok(htmlCk.includes('is-ck'), 'marks .db-main as checked-in for completed progress bar gradient');
    assert.ok(htmlCk.includes('今日已达标'), 'preserves screen-reader check-in announcement in aria-label');
    assert.ok(htmlCk.includes('transform:scaleX(0.5000)'), 'updates scaleX progress accurately');
  });

  it('emits sweep metadata on ring() and respects reduced-motion in Motion.burst / rings / cardPulse', () => {
    const { g, animCalls, makeNode } = makeEnv(true);
    const svg = g.ring(0.75, 46, 3.6, 'var(--accent)');
    assert.ok(svg.includes('class="rp"'), 'ring() tags progress circle with .rp');
    assert.ok(svg.includes('data-v=') && svg.includes('data-c='), 'ring() emits arc length attributes');

    const host = makeNode('span');
    g.Motion.burst(host);
    assert.equal(animCalls.length, 7, 'Motion.burst animates 1 radial ring + 6 ember dots');
    g.Motion.cardPulse(host);
    assert.equal(animCalls.length, 8, 'Motion.cardPulse runs compositor scale pulse');

    // Reduced motion / motion disabled: zero animations fired
    const off = makeEnv(false);
    const offHost = off.makeNode('span');
    off.g.Motion.burst(offHost);
    off.g.Motion.cardPulse(offHost);
    off.g.Motion.rings(offHost);
    assert.equal(off.animCalls.length, 0, 'zero animations run when reduced motion is active');
  });
});
