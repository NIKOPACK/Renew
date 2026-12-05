# 架构说明

温新是一个不依赖打包器的原生 JavaScript 单页应用，用 [Capacitor](https://capacitorjs.com) 打包成 Android / iOS App。所有逻辑（复习调度、进度规划、内容解析、AI 调用）都在设备上运行，没有服务器。

## 目录

```
content/              课程源文本（示例课程）
resources/            图标源图（icon-symbol.png）、界面内品牌标志（brand-mark*.png）与生成的网页图标
scripts/
  build.mjs           构建脚本（生成独立的 www/ 产物）
  sources.mjs         源码拼接顺序与内置协议文本（LEGAL）注入
  lint.mjs            拼接脚本 ESLint 检查与顶层重名拦截
  typecheck.mjs       拼接脚本 tsc --checkJs 类型检查
  build_content.py    课程编译器：*.txt → build/data/*.json
  make_icons.py       由图标源图生成 Android / iOS / 网页的全部图标、启动图和界面内品牌标志
  make_icon_set.mjs   从 Phosphor Icons 生成界面图标集 src/js/001-icons.js
  eval-ai.mjs         学情分析真实模型评测脚本
src/
  body.html           页面骨架
  css/app.css         全部样式（浅色 / 深色 / 护眼主题、动效）
  js/NNN-*.js         核心代码，按文件名顺序拼接成一个脚本
  platform/           平台适配层（common.js 公共存储与震动 + device.js 原生/浏览器实现）
  ai/                 自带 Key 的 AI：客户端（clients.js）、设置（settings.js）、模型选择（models.js）
  types/              TypeScript 类型定义（data.d.ts、globals.d.ts，仅类型检查用）
  sdk-entry.mjs       Anthropic SDK 的浏览器打包入口
tests/
  unit/               单元测试（node:test，无浏览器）
  e2e.mjs             端到端测试（Playwright，并发分组执行）
  eval/               学情分析评测数据集
bombadil/spec.ts      Bombadil 网页版属性模糊测试规范
android/  ios/        Capacitor 原生工程
```

## 构建产物

`scripts/build.mjs` 将源码与第三方库全部本地化打包到 `www/` 目录，供 Capacitor App 与独立网页版共用（完全离线可用，不依赖外部 CDN 或托管平台）。

公式由 KaTeX 用 HTML 加自带的数学字体排版（另附隐藏的 MathML 供读屏软件使用），不依赖各浏览器对 MathML 的支持，所以 iOS、Android、桌面显示一致。KaTeX 的样式和 woff2 字体打包到 `www/vendor/katex/`。

拼接顺序：`"use strict"` → `docs/*.md` 生成的 `LEGAL` → `platform/common.js` → `ai/clients.js` → `platform/device.js` → `src/js/*.js`（启动模块 `165-boot.js` 之前插入 `ai/settings.js` 与 `ai/models.js`）。所有文件在同一个脚本作用域里，函数声明全局可见。

## 核心模块（`src/js/`）

| 模块 | 职责 |
|---|---|
| `000-util` / `001-icons` | DOM、日期等工具；界面图标集（生成文件，勿手改） |
| `005-store` / `006-docs` | 文档存储（内存 `Store.docs` 经 `Platform` 持久化，预留云端合并）；外部与旧版文档结构校验（`docProblem` 与 `Store.aside` 隔离） |
| `010-state` / `015-content` | 用户状态与课程加载（内置课程 + 用户自建课程 + AI 生成内容） |
| `020-fsrs` | FSRS v4.5 调度 |
| `025-derive` | 小节状态、进度、到期与错题等派生数据 |
| `034-charts` | 学情图表：折线 / 面积（手指拖动看数值，键盘左右键同样可用）、两端点对比 |
| `029-models` | 按你的记录拟合：FSRS 参数个性化、PFA 答对预测（留出检验更准才启用） |
| `027-attempts` / `028-mastery` | 作答记录（每次作答的对错、选项、用时、作答前预测的回忆概率、错因）与规则错因；本机学情模型：Beta 分布掌握度与区间、错因分布、周正确率、预测准确度 |
| `030-markdown` / `035-dsl` | 精简 Markdown 渲染（公式、表格、提示块）与卡片文本解析 |
| `032-viz` / `033-vizview` | 内置作图（plot / graph / tree / cells / seq，支持图内挖空 `{{答案}}` 与分步演进 `===`，兼容 Mermaid）与全屏缩放查看器 |
| `045-sheets` / `055-motion` | 底部弹层、页面转场、手势与动效（含卡片评分印章微光、左侧记忆色印记、数字翻牌微滚、会话步骤滑块、主动回忆显影与填空印墨揭晓） |
| `056-iconfx` | 图标动效：点按时每个图标的专属小动作（齿轮转、星星旋、垃圾桶抖、沙漏翻、大脑脉动等），按钮换图标时旧图标转出、新图标弹入；图标通过 `data-icon` 标记名称 |
| `050-ai` | AI 调用入口、出题格式与作图说明（`VIZ_SPEC`） |
| `060-nav` | 导航、标签栏（今日 · 课程 · AI · 笔记 · 记录；AI 是中间的圆形按钮，从底部整屏升起）、页面渲染 |
| `066-home` | 首页学习流：按计划把新内容和到期复习排成信息流，今日条与「今日」弹层 |
| `067-homecfg` | 首页学习流：每门课的学习范围（哪几章）、首页推送（新内容 / 复习 / 错题 / 收藏 / 笔记回顾），在「学习计划」里调；旧版首页卡片的迁移 |
| `097-item-edit` | 手动新建、编辑、删除知识点和题目，移到同一门课的其他小节（保留复习进度）；内置卡片以修正保存；调整小节内容的顺序 |
| `087-records` | 学习记录：按天汇总、学习历史 |
| `086-asks` | 提问记录：卡片上问 AI 直接记下卡片与小节；AI 对话里的提问由分析模型在后台判断是否为学习提问、归到已有小节、记下不懂的点和题目；「常问」统计 |
| `088-insight` / `089-wrongbook` | 学情页分三页：概览（知识地图、要补的、AI 分析）、记忆（遗忘预测、最先忘）、进步（掌握度变化、每周正确率）；设置里的「学情分析」（开关、个性化、预测准确度）；卡片的记忆曲线；错题本页（待巩固 / 已攻克 / 问过，筛选、移出、举一反三、导出） |
| `090-session` | 学习会话（信息流）：悬浮控制栏 + 贴顶进度线、出卡、作答、评分、FSRS 调度 |
| `src/ai/models.js` | 选择模型面板：常用模型说明、更多模型、思考强度（effort）、服务入口 |
| `058-composer` | 所有 AI 对话共用的输入框：附件（拍照、图片、视频截帧、文件取文字、链接取正文）、模型、语音、发送 |
| `097-diagnose` / `098-variants` | AI 错因诊断（依据校验、两次一致）、题目关联知识点、学情报告（证据包 + 占位符 + 校验）；盲解验证与举一反三 |
| `092-detail` / `093-speech` | 详解页（左滑跟手滑入、右滑返回）；碎片听学（离线 Web Speech API 朗读卡片、详解与会话连播） |
| `112-reminder` / `113-legal` | 每日复习提醒（只在支持通知的平台出现）；首次启动用户协议与隐私政策同意页及查看弹层 |
| `115-files` / `120-materials` | 本机文件与下载/分享封装；资料（按课程存放）：导入、识别文字、PDF.js 共享 Worker、AI 整理成课程 |
| `122-capture` | 录题：照片 / PDF / 文字逐题识别（两次比对、原图裁剪）、无答案的题盲解、确认页与入库 |
| `135-notes` / `137-mynotes` / `138-note-editor` | 讲义阅读（进度、收藏）；我的笔记、所见即所得块级编辑器与「笔记」标签页，笔记里的 AI 写作与插入本机图片 |
| `145-views` | 课程、小节、学习记录、资料、设置等页面 |
| `155-assistant` / `160-chat-ui` | AI 助手：对话界面与工具调用（查看目录、标记进度等，修改数据前需要用户确认） |
| `165-boot` | 启动 |

## 平台适配层

核心代码不直接访问任何平台能力，统一通过全局对象 `Platform`（接口说明见 `src/platform/common.js` 开头）：

| 接口 | App（Capacitor） | 普通浏览器 |
|---|---|---|
| `loadDocs` / `writeDoc` / `dropDoc` | Filesystem：`docs/<路径>.json`，串行先写 `.tmp` 再改名（临时文件写失败不覆写正式文件、改名失败回退直写并清理 `.tmp`、损坏恢复或 `.bad` 保留、退避重试） | IndexedDB（400ms 合并写、`strict` 事务、`pagehide` 兜底 `localStorage`，满额重启保留未迁移项待下次迁回） |
| `cloudDb` / `cloudFiles` | 预留扩展点（默认返回 `null`） | 预留扩展点（默认返回 `null`） |
| `blobs` | Filesystem：`blobs/` | IndexedDB |
| `ai()` | 自带 Key 的客户端 | 自带 Key 的客户端 |
| `aiConfig` / `anConfig` | 对话模型、分析模型配置（Preferences） | localStorage |
| `save(name, blob)` | 写入缓存目录后调起系统分享 | 浏览器下载 |
| `haptic` / `notify` / `onTheme` | Haptics / LocalNotifications / StatusBar | 网页震动 / — / — |

Capacitor 插件通过运行时注入的 `window.Capacitor.Plugins` 访问，因此不需要打包器。Android 返回键、App 切到后台时保存数据、重排提醒等也在 `platform/device.js` 中处理。

如果以后要加入账号和云同步，只需实现一个 `cloudDb()`（提供 `doc(path).get/set/delete` 与 `collection(name).get()`），`Store` 现有的按时间戳合并逻辑可以直接复用。

## 数据

用户数据是一组 JSON 文档，路径相同、跨平台通用（完整备份即这组文档）：

| 路径 | 内容 |
|---|---|
| `app/state` | 学习计划、小节状态、每日统计、打卡、收藏、隐藏、操作日志、首页推送（`home`：推送哪几类内容、各门课的学习范围） |
| `app/prefs` | 排版、主题、动效、触感、提醒 |
| `srs/<课程id>` | 每张卡片的 FSRS 状态 |
| `sec/<小节id>` | AI 生成、导入或手动新建的卡片，对内置卡片的修正，以及用户调整过的顺序（`order`） |
| `course/<课程id>` | 用户自建课程的目录 |
| `mat/<资料id>` | 资料库条目（原文件、逐页文字、照片的引用） |
| `job/<任务id>` | AI 整理资料的任务进度 |
| `note/<笔记id>` | 我的笔记（标题、Markdown 正文、配图引用、所属课程和小节） |
| `att/<YYYY-MM>` | 作答记录，按月一个文档（字段见 `027-attempts.js` 开头） |
| `ask/<YYYY-MM>` | 问 AI 的学习提问，按月一个文档（字段见 `086-asks.js` 开头） |

AI 对话记录和少量界面状态存在 localStorage；对话模型和分析模型的配置在 App 中存于 Capacitor Preferences，不进入备份。笔记里的图片存在文件区（`blobs`），文档里保存引用，导出完整备份时会一并打包本机笔记图片。

## 界面原则：能用图表达的不写字

- 状态、数量、进度用图标、数字、进度条/环、颜色表达，不写成句子（例：今日条是「图标 + 数字」，小节页用 💡2 ✎5 表示知识点和练习数）。
- 空状态只放图标和一个短标题，不写使用说明。
- 菜单项只写动作名，不加解释性的副标题；按钮是「图标 + 两三个字」。
- 表单标签不重复「（可选）」这类可以从控件看出的信息；输入框提示只写几个字的示例。
- 必要的提醒压缩成图标 + 几个字（例：🔒 仅存本机）。
- 内容同理：结构、过程、状态变化先画图（见 docs/content-format.md「作图」），AI 的提示也按这个要求生成。
- 页面没有顶部导航栏：左上角是悬浮的圆形返回按钮，右上角是悬浮的操作按钮组，页面标题写在正文里（`appbar()` 生成悬浮按钮）。
