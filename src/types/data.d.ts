// 存下来的数据长什么样（只用于类型检查，不参与打包）。
// 这些数据会长期保存在用户设备和云端，字段改名 / 改类型都要写迁移（见 010-state.js 的 migrateState）。
// 新增字段先在这里加上，类型检查才会放行。

/** 学习数据 app/state */
interface AppState {
  v: number;
  plan: Plan;
  /** 小节状态：skip 跳过；external 外部课程标成已学 */
  sec: Record<string, 'skip' | 'external' | string>;
  /** 每门课当前学到的小节：课程 id → 小节 id */
  cur: Record<string, string>;
  /** 每天的学习量：日期 YYYY-MM-DD → 统计 */
  stats: Record<string, DayStats>;
  /** 打卡的日期 */
  checkins: Record<string, 1>;
  /** 收藏的卡片 */
  stars: Record<string, 1>;
  /** 隐藏的卡片 */
  hidden: Record<string, 1>;
  /** 隐藏的课程 */
  hiddenCourses: Record<string, 1>;
  /** 最近的操作记录（最多 80 条） */
  log: { t: number; text: string }[];
  /** 卡片上写的笔记：卡片 id → 文字 */
  notes?: Record<string, string>;
  /** 每天每个小节的数量：日期 → 小节 id → [新学, 复习, 答对, 答错] */
  hist?: Record<string, Record<string, [number, number, number, number]>>;
  /** AI 学情报告：课程 id → 报告 */
  reports?: Record<string, Report>;
  /** 课程笔记读到哪：课程 id → 位置 */
  reading?: Record<string, { it: string; sec: string; at: number }>;
  /** 首页推荐配置（见 067-homecfg.js） */
  home?: HomeCfg;
  /** 多元来源知识点学情记录（手动标注、AI 交互评估、上传作业/外部练习）：知识点 id → 元数据 */
  kpMeta?: Record<string, KpMeta>;
  /** 云端同步用的修改时间 */
  _t?: number;
}

interface KpStatusLog {
  t: number;
  /** 来源：manual 用户标注；ai AI 交互评估；upload 用户上传/外部练习 */
  src: 'manual' | 'ai' | 'upload' | string;
  level?: 'zero' | 'low' | 'mid' | 'high' | string;
  pct?: number;
  tag?: string;
  note?: string;
  ok?: boolean;
  total?: number;
  right?: number;
}

interface KpMeta {
  level?: 'zero' | 'low' | 'mid' | 'high' | string;
  pct?: number;
  conf?: number;
  by?: 'manual' | 'ai' | 'upload' | string;
  tag?: string;
  note?: string;
  at?: number;
  logs?: KpStatusLog[];
}

interface Plan {
  /** 今日按时间安排学习，此偏好不改变常规学习流 */
  block?: { mode: string; minutes: number; practice: boolean };
  courses: Record<string, CoursePlan>;
  /** 每天复习上限 */
  maxReview: number;
  /** 目标记忆保持率 */
  retention: number;
  /** 外部课程每天的量 */
  extPerDay: number;
  /** 每天加练薄弱点的数量 */
  boost?: number;
  /** 按记录拟合的模型参数 */
  fit?: Fit | null;
  /** 不用个性化的 FSRS 参数 */
  fsrsOff?: boolean;
  /** 个性化的 FSRS 参数（17 个） */
  fsrsW?: number[] | null;
}

interface CoursePlan {
  /** 是否在首页学习流里 */
  on: boolean;
  /** 每天新学的量 */
  pace: number;
  /** 目标日期 YYYY-MM-DD，'' 表示没有 */
  target: string;
}

interface DayStats {
  /** 新学 */
  n: number;
  /** 复习 */
  r: number;
  ok: number;
  bad: number;
  /** 学习时长（秒） */
  sec: number;
  /** 每门课新学的数量 */
  c?: Record<string, number>;
}

interface HomeCfg {
  learn: boolean;
  review: boolean;
  /** 是否在首页学习流穿插练习题（默认关闭，保持知识阅读连贯） */
  practice?: boolean;
  /** 每天穿插的错题数 */
  wrong: number;
  /** 每天穿插的收藏数 */
  star: number;
  /** 每天回顾一篇笔记 */
  note: boolean;
  /** 课程 id → 只从这些章推荐 */
  range: Record<string, string[]>;
  /** 旧版本的首页卡片，读到时迁移后删除 */
  cards?: unknown;
}

/** AI 学情报告：结构随模型输出变化，这里只列程序直接读写的字段 */
interface Report {
  at: number;
  n: number;
  findings?: any[];
  [k: string]: any;
}

/** 拟合的模型参数（029-models.js） */
interface Fit {
  at?: number;
  pfa?: Record<string, any>;
  [k: string]: any;
}

/** 设置 app/prefs */
interface Prefs {
  /** 正文字号、行高、公式 / 代码 / 表格缩放、段距、页边距 */
  fs: number; lh: number; math: number; code: number; tbl: number; pgap: number; pad: number;
  font: string;
  theme: 'auto' | 'light' | 'dark' | string;
  feed: string;
  wrapCode: boolean;
  /** 已同意的协议版本（更新日期） */
  legal?: string;
  remind?: { on: boolean; h: number; m: number };
  autoNext?: boolean;
  /** 主动回忆：先看正面 */
  recall?: boolean;
  motion?: boolean;
  haptic?: boolean;
  autoDiag?: boolean;
  askLog?: boolean;
  /** 是否已完成首次进入引导 */
  onboarded?: boolean;
  _t?: number;
}

/** 一张卡片的复习状态（FSRS），存在 srs/<课程 id> 的 c 里 */
interface CardState {
  reps: number;
  lapses: number;
  /** 稳定性（天） */
  s?: number;
  /** 难度 1–10 */
  d?: number;
  /** 上次复习时间 */
  last?: number;
  /** 上次评分 1–4 */
  lr?: number;
  /** 下次复习时间 */
  due?: number;
  /** 间隔天数，0 表示当天再来 */
  ivl?: number;
  /** 外部课程按进度标成已学的卡片（还没真正复习过） */
  ext?: 1;
  /** 1 = 已移出错题本（手动移出或已攻克），0 = 放回错题本；再答错时删掉 */
  cl?: 0 | 1;
  /** 攻克时间，0 = 放回错题本；再答错时删掉 */
  won?: number;
}

interface SrsDoc { c: Record<string, CardState>; _t?: number }

/** 文件引用（115-files.js）：a 云端文件 id；l 本机文件 key；m 只在本次打开时的内存里；u 外链图片地址（笔记里插入的网络图片） */
interface FileRef { a?: string; l?: string; m?: string; u?: string; size?: number }

/** 我的笔记 note/<id> */
interface Note {
  id: string;
  /** 关联的课程，独立笔记为 null */
  course: string | null;
  /** 关联的小节，没有为 null */
  sec: string | null;
  title: string;
  /** Markdown 正文；图片写成 ![说明](img:key) */
  body: string;
  /** 图片 key → 文件引用 */
  imgs: Record<string, FileRef>;
  created: number;
  updated: number;
  _t?: number;
}

/** 课程包导出/导入时的静态图片资源条目（.renew.json v2 的 assets[key]） */
interface CourseAssetEntry {
  type?: string;
  data?: string;
  url?: string;
  name?: string;
}

/** 自建 / 导入课程文档 course/<id> */
interface CourseDoc {
  id: string;
  title: string;
  cat: string;
  color: string;
  desc?: string;
  /** 封面：asset:<key> 或安全图片地址 */
  cover?: string;
  icon?: string;
  author?: string;
  source?: string;
  /** 课程图片 key → 文件引用 */
  assets?: Record<string, FileRef>;
  remote?: { url: string; source?: string; at?: number };
  chapters: any[];
  _t?: number;
}

/** 课程 v3 教学属性。独立于学习者的 kpMeta、作答记录和 FSRS 难度。 */
interface CardTeachingMeta {
  type?: 'concept' | 'formula' | 'algorithm' | 'mechanism' | 'contrast' | 'theorem' | 'structure';
  difficulty?: number;
  estimatedMinutes?: number;
  source?: string;
  objectives?: string[];
  level?: 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
}
interface CourseCard {
  id?: string;
  t: string;
  title?: string;
  imp?: number;
  q: string;
  d?: string;
  o?: string[];
  a?: boolean | string | number | number[];
  x?: string;
  pr?: number;
  st?: string[];
  meta?: CardTeachingMeta;
  requires?: string[];
  related?: string[];
  kps?: string[];
  unresolved?: Partial<Record<'kps' | 'requires' | 'related', string[]>>;
  /** 从有 ID 冲突的课程包导入时，保留原主键供更新匹配。 */
  _packId?: string;
  _sourceId?: string;
  _kpAlias?: string;
  _kpRefs?: string[];
}

/** 教材整理时按小节记录已完成批次，核对通过后保留数量和可供后续小节引用的知识点 ID。 */
interface CourseGenerationStep {
  sec: string;
  a: number;
  b: number;
  points?: string[];
  st: 'wait' | 'run' | 'draft' | 'done' | 'skip' | 'err';
  signature?: string;
  parts?: string[];
  prior?: { id: string; title: string }[];
  kpIds?: string[];
  total?: number;
  draft?: CourseCard[];
  n?: number;
  msg?: string;
}
interface CourseGenerationJob {
  id: string;
  mat: string;
  course: string;
  title: string;
  mode: 'new' | 'fill';
  preview?: boolean;
  density: 'lite' | 'std' | 'full';
  steps: CourseGenerationStep[];
  status: 'paused' | 'running' | 'review' | 'done';
  createdAt: number;
  _t?: number;
}
