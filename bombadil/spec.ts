// 温新 Renew 的 Bombadil 属性测试规范
// 运行：npx bombadil browser test --headless --no-sandbox --time-limit=5m --exit-on-violation http://localhost:8780 bombadil/spec.ts
import { always, eventually, now } from "@antithesishq/bombadil";
import { actions, extract, weighted } from "@antithesishq/bombadil/browser";
import { clicks, inputs, navigation, scroll, waitOnce } from "@antithesishq/bombadil/browser/defaults/actions";
export * from "@antithesishq/bombadil/browser/defaults/properties";

// 主视图 #view 是否存在且有内容（启动时的「正在载入」也算内容）
const viewEmpty = extract((s) => {
  const v = s.document.querySelector("#view");
  if (!v) return true;
  return v.children.length === 0;
});

// 页面切换时的快照层（旧页面）数量
const ghostCount = extract((s) => s.document.querySelectorAll(".navghost").length);

// 最老的快照层已经存在了多少毫秒。快速连续切页时快照层会一个接一个地替换，计数一直是 1，
// 所以按元素计时：第一次看到某个快照层时在它身上记下时间（只是 data 属性，不影响 App）
const oldestGhostAgeMs = extract((s) => {
  const t = s.window.performance.now();
  let max = 0;
  s.document.querySelectorAll<HTMLElement>(".navghost").forEach((g) => {
    if (!g.dataset.bombadilSeen) g.dataset.bombadilSeen = String(t);
    max = Math.max(max, t - Number(g.dataset.bombadilSeen));
  });
  return Math.round(max);
});

// 旧页面快照层里是否有元素持有焦点（05918bd：页面切换时键盘输入落到已离开页面的问题）
const focusInGhost = extract((s) => {
  const a = s.document.activeElement;
  return !!(a && a.closest && a.closest(".navghost"));
});

// 底栏中标为当前页的按钮数量（页面不显示底栏时为 null）
const currentTabs = extract((s) => {
  const bar = s.document.querySelector(".tabbar");
  if (!bar) return null;
  return bar.querySelectorAll("[aria-current]").length;
});

// 主视图和弹层中可见文字里出现的 JS 泄漏值（2f9248e / 982276e 等）
const leakedText = extract((s) => {
  const roots = [s.document.querySelector("#view"), ...Array.from(s.document.querySelectorAll(".sheet, .dtl"))];
  const bad = /\bundefined\b|\bNaN\b|\[object Object\]|\bnull\b/;
  for (const r of roots) {
    if (!r) continue;
    const t = (r as HTMLElement).innerText || "";
    const m = t.match(bad);
    if (m) {
      const i = m.index ?? 0;
      return t.slice(Math.max(0, i - 30), i + 30);
    }
  }
  return null;
});

// 进度百分比必须在 0–100 之间：逐个文本节点找「数字%」（不拼接，避免相邻节点的数字连在一起）
// 设置页的字号、行距等滑块比例可以超过 100%，跳过带滑块的设置行（.field 里有 input[type=range]）
const badPercent = extract((s) => {
  const v = s.document.querySelector("#view");
  if (!v) return null;
  const w = s.document.createTreeWalker(v, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const field = n.parentElement?.closest(".field");
    if (field && field.querySelector("input[type=range]")) continue;
    for (const m of (n.nodeValue || "").match(/-?\d+(?:\.\d+)?\s*%/g) || []) {
      const x = parseFloat(m);
      if (!(x >= 0 && x <= 100)) return m;
    }
  }
  return null;
});

// 加载转圈：主视图里的 .loading
const loading = extract((s) => s.document.querySelector("#view .loading") !== null);

// —— 基础不变量 ——

// 快照层不能获得焦点（05918bd）
export const noFocusInLeavingPage = always(() => focusInGhost.current === false);

// 同一时刻最多一个快照层，且在 2 秒内消失
export const atMostOneGhost = always(() => ghostCount.current <= 1);
export const ghostGoesAway = always(() => oldestGhostAgeMs.current < 2000);

// 主视图不会长时间空白
export const viewNotBlank = always(
  now(() => viewEmpty.current).implies(eventually(() => !viewEmpty.current).within(3, "seconds")),
);

// 加载状态 10 秒内结束
export const loadingFinishes = always(
  now(() => loading.current).implies(eventually(() => !loading.current).within(10, "seconds")),
);

// 底栏最多一个当前页
export const oneCurrentTab = always(() => currentTabs.current === null || currentTabs.current <= 1);

// 不显示 undefined / NaN / [object Object] / null
export const noLeakedJsValues = always(() => leakedText.current === null);

// 百分比合法
export const percentInRange = always(() => badPercent.current === null);

// DOM 节点总数有上限：抓弹层、快照层、动效元素在反复操作中不断累积的情况（1edfd5d）
const domNodes = extract((s) => s.document.getElementsByTagName("*").length);
export const domNodesBounded = always(() => domNodes.current < 25000);

// 独立性：可见界面不残留 claude.ai / window.claude，也不从外部 CDN 加载脚本（8c9b5b1）
const claudeAiText = extract((s) => {
  const roots = [s.document.querySelector("#view"), ...Array.from(s.document.querySelectorAll(".sheet, .dtl"))];
  for (const r of roots) {
    if (!r) continue;
    const t = (r as HTMLElement).innerText || "";
    const m = t.match(/claude\.ai|window\.claude/i);
    if (m) {
      const i = m.index ?? 0;
      return t.slice(Math.max(0, i - 25), i + 25);
    }
  }
  return null;
});
export const noClaudeAiLeak = always(() => claudeAiText.current === null);

const externalScript = extract((s) => {
  for (const el of Array.from(s.document.querySelectorAll<HTMLScriptElement>("script[src]"))) {
    const src = el.getAttribute("src") || "";
    if (/cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|claude\.ai/i.test(src)) return src;
  }
  return null;
});
export const noExternalCdnScripts = always(() => externalScript.current === null);

// 构建占位符不得泄漏到页面文本或图片地址
const leakedToken = extract((s) => {
  const re = /__(?:VERSION|CDN|SRI|BRAND_MARK(?:_DARK)?)__/;
  const t = s.document.body?.innerText || "";
  const m = t.match(re);
  if (m) return m[0];
  for (const img of Array.from(s.document.querySelectorAll<HTMLImageElement>("img[src]"))) {
    const src = img.getAttribute("src") || "";
    const im = src.match(re);
    if (im) return im[0];
  }
  return null;
});
export const noUnreplacedBuildTokens = always(() => leakedToken.current === null);

// —— 无障碍与弹层惰性化（0e38063 / 0aec795 / 045-sheets） ——

// syncInert 也把全屏详细学习页作为模态层。关闭动画开始后，两种弹层都停止接收事件。
// 无打开中的弹层时，不能残留 data-sheet-inert（否则整个 App 被锁死）
const stuckInertCount = extract((s) => {
  const activeSheets = Array.from(s.document.querySelectorAll<HTMLElement>(".sheet-wrap, body > .dtl[aria-modal=true]"))
    .filter((w) => w.style.pointerEvents !== "none");
  if (activeSheets.length > 0) return 0;
  return s.document.querySelectorAll("[data-sheet-inert]").length;
});
export const noStuckInert = always(() => stuckInertCount.current === 0);

// 无打开中弹层且无转场快照层时，页面主视图与底栏不能残留 inert 属性（0e38063）
const orphanInertCount = extract((s) => {
  const activeSheets = Array.from(s.document.querySelectorAll<HTMLElement>(".sheet-wrap, body > .dtl[aria-modal=true]"))
    .filter((w) => w.style.pointerEvents !== "none");
  if (activeSheets.length > 0 || s.document.querySelector(".navghost")) return 0;
  return s.document.querySelectorAll("#view [inert], #view[inert], .tabbar[inert]").length;
});
export const noOrphanInert = always(() => orphanInertCount.current === 0);

// 打开模态弹层且用户并非正在外层输入框打字时，#view 必须被设为 inert（0e38063）
const activeSheetBgNotInert = extract((s) => {
  const activeSheets = Array.from(s.document.querySelectorAll<HTMLElement>(".sheet-wrap, body > .dtl[aria-modal=true]"))
    .filter((w) => w.style.pointerEvents !== "none");
  const top = activeSheets.at(-1);
  if (!top) return false;
  const a = s.document.activeElement as HTMLElement | null;
  const typingOutside = !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && !top.contains(a);
  if (typingOutside) return false;
  const v = s.document.querySelector<HTMLElement>("#view");
  return !!(v && !v.inert);
});
export const activeSheetMakesBackgroundInert = always(() => activeSheetBgNotInert.current === false);

// 焦点不能落在 inert 子树内
const focusInInert = extract((s) => {
  let el = s.document.activeElement as HTMLElement | null;
  while (el) {
    if (el.inert) return true;
    el = el.parentElement;
  }
  return false;
});
export const noFocusInInert = always(() => focusInInert.current === false);

// 关闭动画中的弹层必须在 2 秒内从 DOM 移除（1edfd5d）
const oldestClosingSheetAgeMs = extract((s) => {
  const t = s.window.performance.now();
  let max = 0;
  s.document.querySelectorAll<HTMLElement>(".sheet-wrap, body > .dtl").forEach((w) => {
    if (w.style.pointerEvents !== "none") return;
    if (!w.dataset.bombadilClosing) w.dataset.bombadilClosing = String(t);
    max = Math.max(max, t - Number(w.dataset.bombadilClosing));
  });
  return Math.round(max);
});
export const closingSheetGoesAway = always(() => oldestClosingSheetAgeMs.current < 2000);

// —— 动效与页面转场（8ad1c6d / c4b0e74 / 0db559c / 1edfd5d / 9189e92 / 28ca167） ——

// 图标替换快照（body > svg）、印章微光（.seal-fx）、分段滑块（.segthumb）等临时动效节点必须在 2 秒内清理（1edfd5d / cac9ba4）
const oldestFxGhostAgeMs = extract((s) => {
  const t = s.window.performance.now();
  let max = 0;
  s.document.querySelectorAll<Element>("body > svg, .seal-fx, .segthumb").forEach((el) => {
    const prev = el.getAttribute("data-bombadil-fx");
    if (!prev) el.setAttribute("data-bombadil-fx", String(t));
    else max = Math.max(max, t - Number(prev));
  });
  return Math.round(max);
});
export const fxGhostsGoAway = always(() => oldestFxGhostAgeMs.current < 2000);

// 转场结束后不能有重复的悬浮返回栏，也不能残留 body > [data-navfix]（0db559c）
const backBarCount = extract((s) => {
  if (s.document.querySelector(".navghost")) return 0;
  return s.document.querySelectorAll("#view .fbar [data-back], body > [data-navfix] [data-back]").length;
});
export const noDuplicateBackBar = always(() => backBarCount.current <= 1);

const orphanNavfixCount = extract((s) => {
  if (s.document.querySelector(".navghost")) return 0;
  return s.document.querySelectorAll("body > [data-navfix]").length;
});
export const noOrphanNavfix = always(() => orphanNavfixCount.current === 0);

// 切换页面/标签的每一帧都至少有一页基本不透明，不出现双页透明露底闪屏（8ad1c6d）
const transitionMaxOpacity = extract((s) => {
  const ghost = s.document.querySelector<HTMLElement>(".navghost");
  const view = s.document.querySelector<HTMLElement>("#view");
  if (!ghost || !view) return null;
  const go = parseFloat(s.window.getComputedStyle(ghost).opacity);
  const vo = parseFloat(s.window.getComputedStyle(view).opacity);
  return Math.max(Number.isFinite(go) ? go : 0, Number.isFinite(vo) ? vo : 0);
});
export const noTransitionBlankFlash = always(
  () => transitionMaxOpacity.current === null || transitionMaxOpacity.current >= 0.85,
);

// 转场期间标签栏不得被横向撑出屏幕。离开沉浸页时，宽屏侧栏从左侧滑回，窄屏底栏从下方滑回。
const tabbarBounds = extract((s) => {
  const bar = s.document.querySelector<HTMLElement>(".tabbar");
  const body = s.document.body;
  if (!bar || !body || body.classList.contains("immersive") || s.document.querySelector(".dtl")) return null;
  const r = bar.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return null;
  const w = s.window.innerWidth;
  const h = s.window.innerHeight;
  const docW = s.document.documentElement.clientWidth;
  const minLeft = w >= 900 ? -1.1 * r.width : 0;
  return {
    horizBad: r.left < minLeft - 2 || r.right > w + 2 || docW > w + 1,
    outside: r.left < -2 || r.right > w + 2 || r.top < -2 || r.bottom > h + 2,
  };
});
export const tabbarHorizontalOnScreen = always(
  () => tabbarBounds.current === null || tabbarBounds.current.horizBad === false,
);
export const tabbarReturnsInsideViewport = always(
  now(() => !!tabbarBounds.current?.outside).implies(
    eventually(() => !tabbarBounds.current?.outside).within(1, "seconds"),
  ),
);

// 详解页关闭后不残留 .dtl-scrim / .dtl-ghost / .dtl-frame / hidden 卡片 / dtl-on / willChange（9189e92 / 28ca167）
const staleDetailArtifacts = extract((s) => {
  if (s.document.querySelector(".dtl")) return false;
  if (s.document.body?.classList.contains("dtl-on")) return true;
  if (s.document.querySelector(".dtl-scrim, .dtl-ghost, .dtl-frame")) return true;
  if (s.document.querySelector('#feed [data-pk][style*="visibility"]')) return true;
  if (s.document.querySelector('#view > [style*="will-change"], .tabbar[style*="will-change"]')) return true;
  return false;
});
export const detailNoStaleArtifacts = always(() => staleDetailArtifacts.current === false);

// 详解页展开/缩回期间交叉淡化，两层透明度之和大于 0.5，不出现空白卡片（9189e92 / 28ca167）
const detailMorphOpacitySum = extract((s) => {
  const ghost = s.document.querySelector<HTMLElement>(".dtl.morphing .dtl-ghost");
  const sc = s.document.querySelector<HTMLElement>(".dtl.morphing .dtl-sc");
  if (!ghost || !sc) return null;
  const go = parseFloat(s.window.getComputedStyle(ghost).opacity);
  const so = parseFloat(s.window.getComputedStyle(sc).opacity);
  return (Number.isFinite(go) ? go : 0) + (Number.isFinite(so) ? so : 0);
});
export const detailClosingNeverBlank = always(
  () => detailMorphOpacitySum.current === null || detailMorphOpacitySum.current > 0.5,
);

// 详解页形变动画（.dtl.morphing）必须在 2 秒内结束
const oldestMorphDetailAgeMs = extract((s) => {
  const t = s.window.performance.now();
  let max = 0;
  s.document.querySelectorAll<HTMLElement>(".dtl.morphing").forEach((el) => {
    if (!el.dataset.bombadilMorph) el.dataset.bombadilMorph = String(t);
    max = Math.max(max, t - Number(el.dataset.bombadilMorph));
  });
  return Math.round(max);
});
export const detailMorphFinishesPromptly = always(() => oldestMorphDetailAgeMs.current < 2000);

// —— 布局与响应性（620e2e1 / cac9ba4 / 1489f19 / QA #8） ——

// 页面不应出现横向溢出（排除转场动画瞬间与全屏放大图查看器）
const horizontalOverflowPx = extract((s) => {
  if (s.document.querySelector(".navghost, .vzv")) return 0;
  return Math.max(0, s.document.documentElement.scrollWidth - s.window.innerWidth);
});
export const noHorizontalOverflow = always(() => horizontalOverflowPx.current <= 2);

// 长页面滚到底时最后一块内容不被底部标签栏挡住（620e2e1）
const bottomCoveredByTabbar = extract((s) => {
  const body = s.document.body;
  if (!body || body.classList.contains("immersive")) return false;
  if (s.window.innerWidth >= 900) return false;
  if (s.document.querySelector(".navghost, .dtl, .sheet-wrap")) return false;
  const bar = s.document.querySelector<HTMLElement>(".tabbar");
  if (!bar) return false;
  const docEl = s.document.documentElement;
  if (docEl.scrollHeight <= s.window.innerHeight + 10) return false;
  if (s.window.scrollY + s.window.innerHeight < docEl.scrollHeight - 2) return false;
  const barTop = bar.getBoundingClientRect().top;
  const blocks = Array.from(
    s.document.querySelectorAll<HTMLElement>("#view .stack > *, #view .feed > *"),
  ).filter(
    (el) =>
      el.offsetHeight > 0 &&
      !el.classList.contains("sentinel") &&
      s.window.getComputedStyle(el).position !== "fixed",
  );
  const last = blocks.at(-1);
  if (!last) return false;
  return last.getBoundingClientRect().bottom > barTop + 2;
});
export const bottomContentNotCoveredByTabbar = always(() => bottomCoveredByTabbar.current === false);

// 桌面宽屏（>=900px）左侧导航保持 72px 宽度，且 5 个按钮均显示文字标签（QA #8）
const desktopDockIssue = extract((s) => {
  if (s.window.innerWidth < 900) return null;
  const body = s.document.body;
  if (!body || body.classList.contains("immersive")) return null;
  const bar = s.document.querySelector<HTMLElement>(".tabbar");
  if (!bar) return null;
  const w = Math.round(bar.getBoundingClientRect().width);
  if (w > 80) return `width=${w}`;
  const btns = Array.from(bar.querySelectorAll<HTMLButtonElement>("button"));
  if (btns.length !== 5) return `btns=${btns.length}`;
  for (const b of btns) {
    const sp = Array.from(b.querySelectorAll<HTMLElement>("span")).find(
      (x) => !x.classList.contains("badge") && !x.classList.contains("aic"),
    );
    if (!sp || s.window.getComputedStyle(sp).display === "none" || !(sp.textContent || "").trim()) {
      return `missing-label:${b.dataset.tab || "?"}`;
    }
  }
  return null;
});
export const desktopDockShowsAllLabels = always(() => desktopDockIssue.current === null);

// —— 业务交互与防错（0db559c / 64a2907 / 0617567 / QA 评审修复） ——

// [hidden] 属性必须真正隐藏控件（0db559c：举一反三 hidden 不生效导致可重复触发）
const visibleHiddenEl = extract((s) => {
  for (const el of Array.from(s.document.querySelectorAll<HTMLElement>("#view [hidden], .sheet [hidden], .dtl [hidden]"))) {
    if (/^(SCRIPT|STYLE)$/i.test(el.tagName)) continue;
    if (s.window.getComputedStyle(el).display !== "none") return el.tagName + (el.id ? "#" + el.id : "");
  }
  return null;
});
export const hiddenAttributeAlwaysHides = always(() => visibleHiddenEl.current === null);

// 答错的客观题不能改评「模糊 / 记得 / 简单」（0db559c）
const wrongObjectivePassEnabled = extract((s) => {
  for (const post of Array.from(s.document.querySelectorAll<HTMLElement>("#feed .post"))) {
    if (!post.querySelector(".verdict.bad")) continue;
    const enabledPass = post.querySelector(
      '[data-act="rate"][data-g="2"]:not([disabled]), [data-act="rate"][data-g="3"]:not([disabled]), [data-act="rate"][data-g="4"]:not([disabled])',
    );
    if (enabledPass) return post.dataset.pk || "post";
  }
  return null;
});
export const wrongObjectiveCannotRatePass = always(() => wrongObjectivePassEnabled.current === null);

// 会话/学习流仍有未完成卡片时，绝不能提前展示「完成 / 小结」卡片（QA #4）
const prematureEndCard = extract((s) => {
  const feed = s.document.querySelector("#view #feed");
  if (!feed || !feed.querySelector(".endc")) return false;
  if (feed.querySelector(".post[data-pk]:not([data-rg])")) return true;
  const sc = s.document.querySelector("#sc")?.textContent?.trim() || "";
  const m = sc.match(/^(\d+)\/(\d+)$/);
  if (m && Number(m[1]) < Number(m[2])) return true;
  return false;
});
export const noPrematureCompletionCard = always(() => prematureEndCard.current === false);

// 步进器（+/-）使用对齐的矢量图标，而非字形不齐的纯字符（cac9ba4）
const unalignedStepper = extract((s) => {
  for (const b of Array.from(s.document.querySelectorAll<HTMLButtonElement>(".stepper button, .pstep button"))) {
    if (!b.querySelector('svg[data-icon="plus"], svg[data-icon="minus"]')) return b.textContent || "btn";
  }
  return null;
});
export const stepperUsesAlignedIcons = always(() => unalignedStepper.current === null);

// 3D 旋转体画布必须设置 touch-action: none，防止拖动时触发页面滚动（1489f19）
const bad3dTouchAction = extract((s) => {
  for (const cv of Array.from(s.document.querySelectorAll<HTMLCanvasElement>(".vz-3d canvas"))) {
    if (s.window.getComputedStyle(cv).touchAction !== "none") return s.window.getComputedStyle(cv).touchAction;
  }
  return null;
});
export const viz3dTouchActionNone = always(() => bad3dTouchAction.current === null);

// —— 公式排版、图表面板与界面控件细节（0617567 / ec58265 / QA #5 #6 #7） ——

// 列表与详情摘要中不裸露未渲染的 $...$ 公式源码（QA #5）
const rawTexInPreview = extract((s) => {
  if (!(s.window as unknown as { katex?: unknown }).katex) return null;
  for (const el of Array.from(s.document.querySelectorAll<HTMLElement>(".kprev, .dtl-pqq, .wb-t, .wr-t .t, .kps-pv, .drow .pv"))) {
    const w = s.document.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.parentElement?.closest("code, pre")) continue;
      const txt = n.nodeValue || "";
      if (/\$[^$\n]+\$/.test(txt)) return txt.slice(0, 40);
    }
  }
  return null;
});
export const noRawTexInPreviews = always(() => rawTexInPreview.current === null);

// 行内公式不得再出现 overflow:hidden 裁剪变量（0617567），且核心字体使用 swap 与预加载（QA #5）
const clippedInlineKatex = extract((s) => {
  for (const el of Array.from(s.document.querySelectorAll<HTMLElement>(".md .katex"))) {
    if (el.closest(".mblock")) continue;
    if (s.window.getComputedStyle(el).overflowX === "hidden" && el.scrollWidth > el.clientWidth + 2) {
      return el.textContent?.slice(0, 20) || "katex";
    }
  }
  return null;
});
export const inlineKatexNotClipped = always(() => clippedInlineKatex.current === null);

const katexFontConfigBad = extract((s) => {
  const hasCss = !!s.document.querySelector('link[href*="katex.min.css"]');
  if (!hasCss) return null;
  if (!s.document.querySelector('link[rel="preload"][as="font"][href*="KaTeX_Main-Regular.woff2"]')) {
    return "missing-preload";
  }
  for (const sheet of Array.from(s.document.styleSheets)) {
    if (!sheet.href || !sheet.href.includes("katex")) continue;
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (rule.cssText.includes("@font-face") && rule.cssText.includes("font-display: block")) {
          return "font-display:block";
        }
      }
    } catch {
      // 忽略跨域样式表访问限制
    }
  }
  return null;
});
export const katexPreloadAndFontDisplaySwap = always(() => katexFontConfigBad.current === null);

// 学习日历必须包含自动打卡门槛说明（QA #6）
const calMissingLegend = extract((s) => {
  const cal = s.document.querySelector("#cal");
  if (!cal || !cal.querySelector(".calg")) return false;
  const leg = cal.querySelector(".cal-leg")?.textContent?.trim() || "";
  return !leg;
});
export const calendarHasCheckinLegend = always(() => calMissingLegend.current === false);

// 学情「每周正确率」非零柱条在渲染后必须可见（QA #6：单数据点至少 6px 高且不透明）
const hiddenWeeklyBar = extract((s) => {
  if (s.document.querySelector("#view.nav-anim, .navghost")) return false;
  for (const bar of Array.from(s.document.querySelectorAll<HTMLElement>(".wk .c:not(.z) i"))) {
    const r = bar.getBoundingClientRect();
    const op = parseFloat(s.window.getComputedStyle(bar).opacity);
    if (r.height < 5 || (Number.isFinite(op) && op < 0.8)) return true;
  }
  return false;
});
export const weeklyBarsAlwaysVisible = always(() => hiddenWeeklyBar.current === false);

// 学习计划目标日期展示中文化占位且靶心图标保留间距（QA #7）
const planUiIssue = extract((s) => {
  for (const lbl of Array.from(s.document.querySelectorAll<HTMLElement>(".sheet .pdate-lbl"))) {
    const t = (lbl.textContent || "").trim();
    if (!/^(选择日期|\d{4}年\d{2}月\d{2}日)$/.test(t)) return `date:${t}`;
  }
  for (const rowT of Array.from(s.document.querySelectorAll<HTMLElement>(".sheet .rowi .t.has-ico"))) {
    const gap = parseFloat(s.window.getComputedStyle(rowT).gap);
    if (!Number.isFinite(gap) || gap < 6) return `gap:${gap}`;
  }
  return null;
});
export const planDateLocalizedAndIconGap = always(() => planUiIssue.current === null);

// AI 未配置提示卡不伴随卡死转圈，AI 报错卡具备 alert 角色与明确错误码（QA #2 #3）
const aiUiIssue = extract((s) => {
  if (s.document.querySelector(".ai-need-card")) {
    if (s.document.querySelector("#cm .typing")) return "stuck-typing";
    const send = s.document.querySelector<HTMLButtonElement>("#ch-send");
    if (!s.document.querySelector(".ai-need-card [data-need-cfg]")) return "missing-setup";
    const text = s.document.querySelector<HTMLTextAreaElement>("#ch-in")?.value.trim();
    // 空草稿、附件读取中会主动禁用发送。纯文字草稿应能在配置后重试。
    if (text && s.document.querySelector("#cmp .catt[hidden]") && send?.disabled) return "send-disabled";
  }
  for (const err of Array.from(s.document.querySelectorAll<HTMLElement>(".am-err"))) {
    if (err.getAttribute("role") !== "alert") return "missing-alert-role";
    const code = err.querySelector(".am-err-code")?.textContent?.trim() || "";
    if (!/^(HTTP \d+|代码 \w+)$/.test(code)) return `bad-code:${code}`;
  }
  return null;
});
export const aiNeedCardAndErrorBoxValid = always(() => aiUiIssue.current === null);

// 错题本只收题目、不收知识点卡（0db559c）；已加载完成的封面图 naturalWidth > 0
const wrongbookOrCoverIssue = extract((s) => {
  for (const row of Array.from(s.document.querySelectorAll<HTMLElement>(".wbr"))) {
    if (row.querySelector('[data-icon="bookopen"]')) return "kp-in-wrongbook";
  }
  for (const img of Array.from(s.document.querySelectorAll<HTMLImageElement>(".cover.img-ok img.cov-img"))) {
    if (img.complete && img.naturalWidth === 0) return "broken-cover";
  }
  return null;
});
export const wrongbookNoKpAndCoversLoaded = always(() => wrongbookOrCoverIssue.current === null);

// —— 内容安全与防 XSS（b5d3edc / 832b51a / 5dac038 / safeImgSrc） ——

// 不得触发任何内容安全策略（CSP）违规
const cspViolation = extract((s) => {
  const w = s.window as unknown as { __bombadilCsp?: string[]; __bombadilCspBound?: boolean };
  if (!w.__bombadilCspBound) {
    w.__bombadilCspBound = true;
    w.__bombadilCsp = [];
    s.document.addEventListener("securitypolicyviolation", (e) => {
      w.__bombadilCsp!.push(`${e.violatedDirective}: ${e.blockedURI}`);
    });
  }
  return w.__bombadilCsp && w.__bombadilCsp.length ? w.__bombadilCsp[0] : null;
});
export const noCspViolations = always(() => cspViolation.current === null);

// 主视图、弹层与详情页内不得出现脚本标签、内联事件属性或 javascript:/svg+xml 危险地址
const dangerousDomNode = extract((s) => {
  const roots = [s.document.querySelector("#view"), ...Array.from(s.document.querySelectorAll(".sheet, .dtl"))];
  for (const root of roots) {
    if (!root) continue;
    if (root.querySelector("script")) return "script-tag";
    for (const el of Array.from(root.querySelectorAll("*"))) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on")) return `attr:${name}`;
        if ((name === "href" || name === "src") && /^(?:javascript:|data:image\/svg\+xml)/i.test(attr.value.trim())) {
          return `${name}:${attr.value.slice(0, 24)}`;
        }
      }
    }
  }
  return null;
});
export const noXssAttributesOrUrls = always(() => dangerousDomNode.current === null);

// —— 动作生成：点击/输入/滚动/导航 + 键盘快捷键 + 控件拖动 + 富文本/XSS 输入 + 多视口 ——
const inTextField = extract((s) => {
  const a = s.document.activeElement;
  return !!a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|search|url|password|)$/i.test((a as HTMLInputElement).type)));
});

const segDragTargets = extract((s) => {
  const out: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const seg of Array.from(s.document.querySelectorAll<HTMLElement>(".seg"))) {
    const r = seg.getBoundingClientRect();
    if (r.width >= 60 && r.height >= 20 && r.top >= 0 && r.bottom <= s.window.innerHeight) {
      out.push({ x1: Math.round(r.left + 12), y1: Math.round(r.top + r.height / 2), x2: Math.round(r.right - 12), y2: Math.round(r.top + r.height / 2) });
    }
  }
  return out;
});

const dragActions = actions(() =>
  segDragTargets.current.flatMap((t) => [
    { MouseDrag: { from: { x: t.x1, y: t.y1 }, to: { x: t.x2, y: t.y2 }, steps: 6, delayMillis: 15 } },
    { MouseDrag: { from: { x: t.x2, y: t.y2 }, to: { x: t.x1, y: t.y1 }, steps: 6, delayMillis: 15 } },
  ]),
);

const richTyping = actions(() => (inTextField.current ? [
  { TypeText: { text: { Regexp: "(- |\\[\\] |# |> |1\\. )[a-zA-Z0-9 ]{1,12}" } } },
  { TypeText: { text: { Regexp: "\\*\\*[a-z]{1,6}\\*\\* \\$x\\^2\\$" } } },
  { TypeText: { text: { Regexp: "<img src=x onerror=alert\\(1\\)>" } } },
  { PressKey: { code: 8 } },  // Backspace
  { PressKey: { code: 13 } }, // Enter
] : []));

const keyboardActions = actions(() => [
  { PressKey: { code: 9 } },  // Tab
  { PressKey: { code: 13 } }, // Enter
  { PressKey: { code: 27 } }, // Escape
  { PressKey: { code: 32 } }, // Space
  { PressKey: { code: 37 } }, // ArrowLeft
  { PressKey: { code: 39 } }, // ArrowRight
  { PressKey: { code: 49 } }, // 1
  { PressKey: { code: 50 } }, // 2
  { PressKey: { code: 51 } }, // 3
  { PressKey: { code: 52 } }, // 4
]);

const viewportActions = actions(() => [
  { SetViewport: { width: 390, height: 844 } },  // 常规手机
  { SetViewport: { width: 320, height: 568 } },  // 窄屏手机
  { SetViewport: { width: 1280, height: 800 } }, // 桌面宽屏（左侧 Dock）
]);

export const webActions = weighted([
  [24, clicks],
  [10, inputs],
  [8, richTyping],
  [6, scroll],
  [6, keyboardActions],
  [3, dragActions],
  [1, navigation],
  [2, waitOnce],
  [2, viewportActions],
]);
