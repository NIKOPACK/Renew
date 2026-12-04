// 运行环境和外部库的全局变量（只用于类型检查，不参与打包）

// 页面另外加载的库（vendor/ 或 CDN）
declare const katex: any;
declare const pdfjsLib: any;
declare const mammoth: any;

interface Window {
  /** Capacitor 原生壳注入 */
  Capacitor?: any;
  /** claude.ai Artifact 运行环境注入 */
  claude?: any;
  /** vendor/anthropic-sdk.js 按需加载后挂上 */
  Anthropic?: any;
  katex?: any;
  pdfjsLib?: any;
  mammoth?: any;
  SpeechRecognition?: any;
  webkitSpeechRecognition?: any;
}

// 页面元素按宽松类型处理（同 000-util.js 里的 $()）：事件目标、节点一律当作页面元素用
interface EventTarget {
  closest(selectors: string): any;
  matches(selectors: string): boolean;
}
interface Node {
  matches(selectors: string): boolean;
  readonly tagName: string;
}
interface Element {
  focus(options?: FocusOptions): void;
  blur(): void;
  readonly dataset: DOMStringMap;
}
// 只有 Chromium 内核有（TypeScript 的 DOM 类型里还没有），用来判断浏览器内核
interface Navigator { readonly userAgentData?: object }

/** 平台接口：src/platform/device.js（App / 浏览器）和 claude.js（claude.ai）各实现一份，核心代码只通过它访问平台能力 */
interface PlatformAPI {
  id: string;
  native?: boolean;
  aiConfigurable: boolean;
  /** 首次启动要先同意协议 */
  needConsent?: boolean;
  /** 退出 App（只有 Android） */
  exit?: (() => void) | null;
  /** 不填 Key 时可用的内置 AI 名称 */
  builtinAI?: string;
  /** 能用自己的 Claude Key */
  byoClaude: boolean;
  aiNeed: string;
  aiNeedShort: string;
  cloudLabel: string;
  cloudSub: string;
  readonly cloudNote: string;
  init(): Promise<void>;
  started(): void;
  onTheme?(): void;
  loadDocs(): Promise<Record<string, any>>;
  writeDoc(path: string, obj: any): void;
  dropDoc(path: string): void;
  saveKeys(keys: string[]): void;
  flush?(): Promise<any>;
  cloudDb(): Promise<any>;
  cloudFiles(): Promise<any>;
  cloudBlob(id: string): Promise<Blob>;
  blobs: { put(k: string, b: Blob): Promise<any>; get(k: string): Promise<Blob | undefined>; del(k: string): Promise<any> };
  aiConfig: LocalConfStore;
  imgConfig: LocalConfStore;
  anConfig: LocalConfStore;
  /** 返回 AI 调用函数，不可用时为 null */
  ai(): Promise<any>;
  /** 保存 / 分享文件：true 已保存，false 用户取消，null 不支持 */
  save(name: string, blob: Blob): Promise<boolean | null>;
  haptic(kind?: string): void;
  notify: null | {
    permission(): Promise<boolean>;
    cancelAll(): Promise<void>;
    schedule(list: { id: number; title: string; body: string; at: Date }[]): Promise<void>;
  };
}

interface LocalConfStore { get(): Promise<any>; set(cfg: any): Promise<void> }
