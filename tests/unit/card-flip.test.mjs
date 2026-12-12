import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function makeClassList(initial = []) {
  const set = new Set(initial.filter(Boolean));
  return {
    add: (...cs) => cs.forEach(c => set.add(c)),
    remove: (...cs) => cs.forEach(c => set.delete(c)),
    contains: c => set.has(c),
    toggle: (c, force) => {
      const on = force !== undefined ? !!force : !set.has(c);
      on ? set.add(c) : set.delete(c);
      return on;
    },
    toString: () => [...set].join(' '),
  };
}

function makeDomNode(tag = 'div', animCalls = [], { offsetHeight = 0, classes = [] } = {}) {
  const attrs = new Map();
  const children = [];
  const classList = makeClassList(classes);
  const node = {
    tagName: tag.toUpperCase(),
    get className() { return classList.toString(); },
    set className(v) {
      const next = String(v || '').split(/\s+/).filter(Boolean);
      [...String(classList).split(/\s+/).filter(Boolean)].forEach(c => classList.remove(c));
      next.forEach(c => classList.add(c));
    },
    classList,
    dataset: {},
    style: { minHeight: '', setProperty() {} },
    offsetHeight,
    inert: false,
    parentElement: null,
    children,
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    removeAttribute(k) {
      attrs.delete(k);
      if (k.startsWith('data-')) delete node.dataset[k.slice(5)];
    },
    hasAttribute(k) { return attrs.has(k); },
    append(...ns) {
      for (const n of ns) {
        if (!n || typeof n !== 'object') continue;
        n.parentElement = node;
        if (!children.includes(n)) children.push(n);
      }
    },
    remove() {
      if (!node.parentElement) return;
      const idx = node.parentElement.children.indexOf(node);
      if (idx >= 0) node.parentElement.children.splice(idx, 1);
      node.parentElement = null;
    },
    contains: () => false,
    querySelector(sel) {
      if (sel === '.pin') return children.find(c => c.classList?.contains('pin')) || null;
      if (sel === '.pin:not(.flip-front)') return children.find(c => c.classList?.contains('pin') && !c.classList?.contains('flip-front')) || null;
      return null;
    },
    querySelectorAll(sel = '') {
      if (String(sel).includes('img')) return [];
      const acc = [];
      const walk = n => {
        for (const c of n.children || []) {
          acc.push(c);
          walk(c);
        }
      };
      walk(node);
      return acc;
    },
    cloneNode() {
      const cloned = makeDomNode(tag, animCalls, { offsetHeight, classes: String(classList).split(/\s+/) });
      for (const [k, v] of attrs.entries()) cloned.setAttribute(k, v);
      for (const c of children) cloned.append(c.cloneNode(true));
      return cloned;
    },
    animate(kf, opt) {
      const handle = { onfinish: null, oncancel: null, cancelled: false, cancel() { this.cancelled = true; } };
      animCalls.push({ node, tag, kf, opt, handle });
      return handle;
    },
  };
  return node;
}

function makeEnv(motionOn = true) {
  const ls = new Map();
  let seq = 1;
  const animCalls = [];
  const domByPk = new Map();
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
    '030-markdown.js',
    '035-dsl.js',
    '040-prefs.js',
    '055-motion.js',
    '065-today.js',
    '067-homecfg.js',
    '066-home.js',
    '086-asks.js',
    '090-session.js',
    '100-new-course.js',
    '145-views.js',
  ], {
    window: {},
    innerWidth: 390,
    innerHeight: 844,
    scrollY: 0,
    CSS: { escape: s => String(s) },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    requestAnimationFrame: fn => fn(16),
    getComputedStyle: () => ({ position: 'static', getPropertyValue: () => '#3461f0' }),
    matchMedia: () => ({ matches: !motionOn, addEventListener() {} }),
    document: {
      documentElement: {},
      activeElement: null,
      querySelector: sel => {
        const m = /^\[data-pk="([^"]+)"\]$/.exec(sel);
        return m ? (domByPk.get(m[1]) || null) : null;
      },
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: tag => {
        const n = makeDomNode(tag, animCalls);
        let html = '';
        Object.defineProperty(n, 'innerHTML', {
          get: () => html,
          set: v => { html = String(v); },
        });
        n.content = {
          get firstElementChild() {
            const art = makeDomNode('article', animCalls, { offsetHeight: 210, classes: ['post'] });
            const pkMatch = /data-pk="([^"]+)"/.exec(html);
            if (pkMatch) art.dataset.pk = pkMatch[1];
            let artHtml = '';
            Object.defineProperty(art, 'innerHTML', {
              get: () => artHtml,
              set: val => {
                artHtml = String(val);
                art.children.length = 0;
                const pin = makeDomNode('div', animCalls, { offsetHeight: 210, classes: ['pin'] });
                const btn = makeDomNode('button', animCalls);
                btn.setAttribute('id', 'tmp-btn');
                btn.setAttribute('data-act', 'reveal');
                btn.setAttribute('tabindex', '0');
                pin.append(btn);
                art.append(pin);
              },
            });
            return art;
          },
        };
        return n;
      },
      body: { append() {}, classList: makeClassList() },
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
    Detail: { warm() {}, open() {} },
    hydrateCourseImgs: () => {},
    newId: p => `${p}${seq++}`,
    logEvent: () => {},
  });
  g.Store.docs['app/state'] = g.defaultState();
  g.Store.docs['app/prefs'] = { ...g.DEFAULT_PREFS, motion: motionOn };
  return { g, animCalls, domByPk, makeNode: (t, o) => makeDomNode(t, animCalls, o) };
}

describe('3D Memory Card Flip Animation (Motion.flipCard & Session Reveal)', () => {
  it('mounts backface-culled front snapshot, strips duplicate ids/actions, animates 0° → -90° → -180°, and cleans up cleanly', () => {
    const { g, animCalls, makeNode } = makeEnv(true);
    const card = makeNode('article', { offsetHeight: 340, classes: ['post'] });
    const backPin = makeNode('div', { offsetHeight: 340, classes: ['pin'] });
    card.append(backPin);

    const frontPin = makeNode('div', { offsetHeight: 190, classes: ['pin'] });
    const innerBtn = makeNode('button');
    innerBtn.setAttribute('id', 'dup-id');
    innerBtn.setAttribute('data-act', 'reveal');
    innerBtn.setAttribute('data-kr', 'rev');
    innerBtn.setAttribute('tabindex', '0');
    frontPin.append(innerBtn);

    const ok = g.Motion.flipCard(card, frontPin, 190);
    assert.equal(ok, true, 'flipCard returns true when motion is enabled');
    assert.ok(card.classList.contains('is-flipping'), 'adds .is-flipping 3D rotor class during flip');
    assert.ok(frontPin.classList.contains('flip-front'), 'marks cloned snapshot with .flip-front');
    assert.equal(frontPin.getAttribute('aria-hidden'), 'true', 'hides snapshot face from assistive tech');
    assert.equal(frontPin.inert, true, 'marks snapshot face inert');
    assert.equal(frontPin.style.minHeight, '190px', 'locks front snapshot to pre-flip height');
    assert.equal(innerBtn.getAttribute('id'), null, 'strips id from snapshot descendants');
    assert.equal(innerBtn.getAttribute('data-act'), null, 'strips data-act from snapshot descendants');
    assert.equal(innerBtn.getAttribute('data-kr'), null, 'strips data-kr from snapshot descendants');
    assert.equal(innerBtn.getAttribute('tabindex'), null, 'strips tabindex from snapshot descendants');

    // frontPin (0° -> -90°) + backPin (+90° -> 0°) + card height glide + front shade + back shade = 5 animations
    assert.equal(animCalls.length, 5, 'runs synchronized front/back 3D rotations, height glide, and lighting shades');
    const frontCall = animCalls[0], backCall = animCalls[1], heightCall = animCalls[2];
    assert.equal(frontCall.node, frontPin);
    assert.match(frontCall.kf[0].transform, /rotateY\(0deg\)/);
    assert.match(frontCall.kf[1].transform, /rotateY\(-90deg\)/);
    assert.equal(backCall.node, backPin);
    assert.match(backCall.kf[0].transform, /rotateY\(90deg\)/);
    assert.match(backCall.kf[2].transform, /rotateY\(0deg\)/);
    assert.equal(heightCall.node, card);
    assert.equal(heightCall.kf[0].height, '190px');
    assert.equal(heightCall.kf[1].height, '265px');
    assert.equal(heightCall.kf[2].height, '340px');

    // Finishing the back-face animation cleans up temporary DOM nodes and classes
    backCall.handle.onfinish();
    assert.ok(!card.classList.contains('is-flipping'), 'removes .is-flipping after flip settles');
    assert.equal(frontPin.parentElement, null, 'detaches temporary front snapshot');
    assert.equal(backPin.children.length, 0, 'detaches temporary lighting shade from live back face');
    assert.equal(card._flipCleanup, undefined, 'clears _flipCleanup hook');
  });

  it('respects reduced-motion preference with zero animations and synchronous state', () => {
    const { g, animCalls, makeNode } = makeEnv(false);
    const card = makeNode('article', { offsetHeight: 280, classes: ['post'] });
    card.append(makeNode('div', { classes: ['pin'] }));
    const frontPin = makeNode('div', { classes: ['pin'] });

    const ok = g.Motion.flipCard(card, frontPin, 180);
    assert.equal(ok, false, 'flipCard skips 3D animation when reduced motion is active');
    assert.ok(!card.classList.contains('is-flipping'));
    assert.equal(animCalls.length, 0);
  });

  it('starts free-review cards mode on front face and triggers 3D flip on rerender(p, "reveal")', () => {
    const { g, animCalls, domByPk } = makeEnv(true);
    const c = g.createCourse({
      title: '数据结构',
      chapters: [{ title: '第 1 章', sections: [{ title: '1.1 栈与队列' }] }],
    });
    const sid = c.chapters[0].sections[0].id;
    g.saveItems(sid, [
      { id: 'kp_stack', t: 'kp', title: '栈的性质', q: '- 后进先出\n- 栈顶操作 O(1)' },
      { id: 'qa_stack', t: 'qa', title: '简答', q: '什么是单调栈？', a: '栈内元素保持单调递增或递减的栈结构。' },
    ]);

    // Standard review with default P().recall (unset) keeps KP on 'back'
    g.setSt(g.ITEMS.get('kp_stack'), g.schedule(null, 3, Date.now() - 864e5));
    g.Feed.params = { kind: 'review', course: c.id };
    const stdEl = g.makePost(g.ITEMS.get('kp_stack'));
    const stdPost = g.Feed.posts.get(stdEl.dataset.pk);
    assert.equal(stdPost.phase, 'back', 'standard review keeps default KP phase when P().recall is unset');

    // Free review -> 仅看知识点 (freeMode: 'cards') starts KP on 'front' for active recall + 3D flip
    g.Feed.params = { kind: 'free-review', course: c.id, freeMode: 'cards' };
    const cardEl = g.makePost(g.ITEMS.get('kp_stack'));
    domByPk.set(cardEl.dataset.pk, cardEl);
    const cardPost = g.Feed.posts.get(cardEl.dataset.pk);
    assert.equal(cardPost.phase, 'front', 'free-review cards mode starts KP on recall front face');
    assert.equal(cardPost.review, true, 'free-review cards mode marks KP for recall rating bar');

    // Revealing triggers synchronous back-face render + 3D flip animation
    animCalls.length = 0;
    cardPost.phase = 'back';
    g.rerender(cardPost, 'reveal');
    assert.ok(cardEl.innerHTML.includes('keypts'), 'back face keypoints render synchronously');
    assert.ok(cardEl.classList.contains('is-flipping'), 'rerender(p, "reveal") activates 3D card flip');
    assert.ok(animCalls.some(c => c.kf?.[1]?.transform?.includes('rotateY(-90deg)')), 'drives 3D rotateY flip');
  });
});
