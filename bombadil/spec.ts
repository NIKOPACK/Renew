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

// 旧页面快照层里是否有元素持有焦点（本次发现的 bug 的根源）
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

// 主视图和弹层中可见文字里出现的 JS 泄漏值
const leakedText = extract((s) => {
  const roots = [s.document.querySelector("#view"), ...Array.from(s.document.querySelectorAll(".sheet"))];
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

// —— 属性 ——

// 快照层不能获得焦点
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

// DOM 节点总数有上限：页面切换会一次性增加几千个节点（图标是 SVG），所以不用按时间窗口算增长，
// 而是限制总量，抓的是弹层、快照层、监听的元素在反复操作中不断累积的情况
const domNodes = extract((s) => s.document.getElementsByTagName("*").length);
export const domNodesBounded = always(() => domNodes.current < 25000);

// 独立性：可见界面不残留 claude.ai / window.claude，也不从外部 CDN 加载脚本
const claudeAiText = extract((s) => {
  const roots = [s.document.querySelector("#view"), ...Array.from(s.document.querySelectorAll(".sheet"))];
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

// 无打开中的弹层时，不能残留 data-sheet-inert（否则整个 App 被锁死）
const stuckInertCount = extract((s) => {
  const activeSheets = Array.from(s.document.querySelectorAll<HTMLElement>(".sheet-wrap"))
    .filter((w) => w.style.pointerEvents !== "none");
  if (activeSheets.length > 0) return 0;
  return s.document.querySelectorAll("[data-sheet-inert]").length;
});
export const noStuckInert = always(() => stuckInertCount.current === 0);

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

// 关闭动画中的弹层必须在 2 秒内从 DOM 移除
const oldestClosingSheetAgeMs = extract((s) => {
  const t = s.window.performance.now();
  let max = 0;
  s.document.querySelectorAll<HTMLElement>(".sheet-wrap").forEach((w) => {
    if (w.style.pointerEvents !== "none") return;
    if (!w.dataset.bombadilClosing) w.dataset.bombadilClosing = String(t);
    max = Math.max(max, t - Number(w.dataset.bombadilClosing));
  });
  return Math.round(max);
});
export const closingSheetGoesAway = always(() => oldestClosingSheetAgeMs.current < 2000);

// 图标替换快照（body > svg）、印章微光（.seal-fx）、分段滑块（.segthumb）等临时动效节点必须在 2 秒内清理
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

// 转场结束后不能有重复的悬浮返回栏
const backBarCount = extract((s) => {
  if (s.document.querySelector(".navghost")) return 0;
  return s.document.querySelectorAll("#view .fbar [data-back], body > [data-navfix] [data-back]").length;
});
export const noDuplicateBackBar = always(() => backBarCount.current <= 1);

// 页面不应出现横向溢出（排除转场动画瞬间与全屏放大图查看器）
const horizontalOverflowPx = extract((s) => {
  if (s.document.querySelector(".navghost, .vzv")) return 0;
  return Math.max(0, s.document.documentElement.scrollWidth - s.window.innerWidth);
});
export const noHorizontalOverflow = always(() => horizontalOverflowPx.current <= 2);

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

// —— 动作生成：默认点击/输入/滚动/导航 + 键盘快捷键/焦点切换 + 笔记/表单特殊文本 + 多视口 ——
const inTextField = extract((s) => {
  const a = s.document.activeElement;
  return !!a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && /^(text|search|url|password|)$/i.test((a as HTMLInputElement).type)));
});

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
  [1, navigation],
  [2, waitOnce],
  [2, viewportActions],
]);
