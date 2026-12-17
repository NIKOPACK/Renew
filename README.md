<p align="center"><img src="docs/images/icon.png" width="112" alt="温新"></p>

<h1 align="center">温新 Renew</h1>

> 温故而知新——像刷帖子一样学习的开源记忆卡片 App。

温新把知识拆成一张张卡片，按信息流的方式一张接一张地刷：知识点卡讲清楚原理，随堂小测马上检验，学完的内容按记忆规律（FSRS 算法）自动安排复习。AI 用你自己的 API Key，帮你出题、讲解、答疑，把教材整理成课程。

**数据只存在你的设备上，没有服务器，没有账号。**

<p>
<img src="docs/images/today.png" width="200" alt="今日学习流：知识点要点和读详解入口">
<img src="docs/images/learn.png" width="200" alt="详解：用时序图展示打开文件的过程">
<img src="docs/images/library.png" width="200" alt="课程书架：计算机操作系统，已学 1/115 张">
<img src="docs/images/mastery.png" width="200" alt="掌握概览：按章查看已评估和未评估的知识点">
</p>

**第一次打开**，可以在「今日」里直接学习《计算机操作系统》。点「读详解」或向左滑，看看双击讲义后，阅读器怎样请内核打开文件。读完自评后可以接着做配套练习，已经理解的内容也能在卡片上直接点「我已理解」。

## 功能

- **打开就学**：「今日」按计划穿插新内容和复习卡，点顶部进度条查看今天的任务，也可以按可用时间安排一次学习
- **一切按课程组织**：书架按分类摆放课程，封面下显示已学卡片数和小节数。自建课程可以换封面和主题色，知识点和题目可以编辑、调整顺序或移到其他小节
- **一个「学习计划」管到底**：学哪几门课、每天学多少、每门课学哪几章、目标日期（今日弹层里显示还有几天），以及首页推不推新内容、到期复习、错题、收藏、笔记回顾
- **刷卡学习**：知识点卡（在详解页展开「学习信息」查看难度与目标，展开「回看核心要点」对照原卡）、单选、多选、判断、问答、填空、分步思考题；支持公式（KaTeX）、表格、代码和「打个比方 / 易错 / 怎么考」等提示块
- **内置作图**：函数图像、流程图、状态图、树、数组与链表、协议时序图，都画成跟随主题配色的矢量图，点开可以双指缩放；函数图像可以加滑块变成可交互的（拖动看曲线、切线、面积和读数怎么变，还能切换成可旋转的绕 x 轴旋转体 3D 视图），课程和 AI 回答里都能用；能用图说明的内容先画图（[写法](docs/content-format.md#作图)）
- **学习流程**：每一节分为「学习 → 练习 → 小结」，答错的题自动进入错题本
- **间隔复习**：FSRS 算法为每张卡片单独安排复习时间，可设置目标记忆保持率和每日上限；今日页右上角是复习入口（带待复习数量），复习也会穿插在学习流里；复习的卡片带「复习」标记，打开「主动回忆」后，复习时知识点先遮住要点（显示需要回忆的条数），回忆后再显示；主动回忆比重读记得更牢，自评也更准确
- **进度规划**：设置每天新学多少、计划完成日期；在别处学过的章节可以「标记已学」
- **我的笔记**：「笔记」页汇总所有课程的笔记，采用所见即所得块级编辑（支持标题、列表、待办、引用、公式与插图）；讲义支持阅读进度与收藏
- **AI（自带 Key）**：对话模型支持 DeepSeek、通义千问、Kimi、智谱、Claude、OpenAI 或任意 OpenAI 兼容接口
  - 就某张卡片提问、生成详解、补充练习题、修正内容；回答里直接画图
  - 统一对话输入框：可以加图片、视频、文件、链接，显示当前模型和思考强度，点开即可跳转设置切换模型，支持语音输入（浏览器支持时）
  - 在课程的「资料」页导入 PDF / Word / 照片 / 文字，整理成带讲解和练习的卡片
  - 对话式助手，可以查看和调整你的学习计划和首页推送，也可以直接建课程：在「AI 助手」里说想学什么（可附教材照片或文件），AI 问清楚后规划目录并建好（修改前会征得你同意）
  - 写笔记：根据学习记录起草感悟，润色、扩写、提炼要点（需要示意图时可让 AI 用内置作图绘制）
- **阅读排版**：默认优先用宋体显示知识标题和书名，正文用系统字体。在「设置 → 阅读排版」可切换字体，调整字号、行距、公式、代码和表格大小。支持[深色模式](docs/images/today-dark.png)和护眼主题
- **学习情况**：「掌握概览」按章列出知识点，点标题可查看对应记录。空心圆表示未评估，0% 则表示已经评估。「学习记录」按日期回看学过的小节，近 30 天有至少两天记录时显示趋势图
- **学情分析**：从「掌握概览」右上角进入，查看知识地图、推荐巩固顺序、错因分布和近四周的掌握度变化。答错时可以标记错因，错题本支持筛选、导出和变式练习（[掌握度怎么算](docs/ai-learning-analysis.md#掌握概览)）
  - 拍照录题：逐题识别两次比对、原图对照、没答案的题 AI 独立解 3 次，确认后入库
  - AI 判错因、出变式题（答案经过盲解验证）、写学情报告（数字由本机填入，模型写错的结论会被删掉）
  - 自动记录你问 AI 的学习问题（卡片上的问 AI 和 AI 对话），归到小节，作为「常问」计入学情、补弱和报告；错题本「问过」里可以把问过的题一键加入练习
- **本机数据**：学习记录、笔记、资料都在设备上；可导出完整备份、课程包、Markdown 笔记、Anki 卡片；重新导入同一门课的课程包时可以直接更新并保留进度
- **App 体验**：每日复习提醒、触感反馈、右滑返回、下拉关闭。可在设置里关闭界面动效

## 下载

在 [Releases](https://github.com/NIKOPACK/Renew/releases) 下载 Android 安装包。iOS 版需要自行用 Xcode 编译（见下文）。

## 课程内容

默认内置[《计算机操作系统》](content/os408.md)。课程参考 [wangdao-408](https://github.com/2486809961-alt/wangdao-408) 中「Ⅱ 操作系统」的章节和考点总览编排，讲解、图示和练习为本课编写。5 章 18 节共含 40 个知识点、24 道随堂小测、51 道课后练习和 27 张图。

| 章节 | 练习示例 |
| --- | --- |
| 计算机系统概述 | 区分系统调用、异常和外部中断 |
| 进程与线程 | 推演时间片轮转，用银行家算法判断安全序列 |
| 内存管理 | 拆分页地址，拖动滑块观察快表命中率如何影响访存时间 |
| 文件管理 | 判断链接是否仍有效，计算混合索引能表示的文件容量 |
| 输入/输出管理 | 计算双缓冲耗时，对比不同磁盘调度策略的磁头移动距离 |

还可以下载以下课程的原始文件，在「课程 → 新建课程 → 导入文件」中选择文件离线学习。

- [学习的科学](examples/learn.txt) 是原内置课程，保留了原课程和卡片 ID。它与《计算机操作系统》分别记录进度。
- [数据结构与算法 · 从图到题](examples/algorithms.renew.md) 包含 5 章 20 节、100 个知识点、260 道题和 20 张图。每章都有从记忆到综合应用的五个层次的练习。

### 创建和学习课程

- **从教材建课**　在「资料」中选择 AI 整理，核对目录、页码和知识点清单，确认预计请求次数后开始。默认先保存草稿，可以暂停、继续、修改和逐节确认。
- **编写与检查**　按[课程格式](docs/content-format.md)编写 Markdown 或纯文本，也能导入 `.renew.zip` 和 `.renew.json`。课程页「… → 课程质量检查」列出未覆盖的知识点、缺失解答和错误引用，点击问题进入编辑。
- **按关系学习**　在课程页「… → 知识关系图」搜索目标，点选节点查看上下游。切到「前置路线」可查看完整学习顺序并按时间安排这条路线。编辑卡片时可填写教学目标、难度和预计用时，跨节关联题目。
- **安排本次学习**　点首页顶部的「今日」统计条，选择「按时间安排学习」。输入可用分钟数，在系统精学、考试备考、查漏补缺之间切换，核对任务、理由和预计用时后开始。

例如，在《计算机操作系统》的关系图中搜索「快表命中率」，选择「前置路线」，就能先复习地址转换和两级页表，再练习计算平均访存时间。

在《数据结构与算法 · 从图到题》的关系图中搜索 `Kruskal` 并选择「前置路线」。首次学习这条路线共需 6 个知识点，预计 21 分钟。选择 5 分钟的「系统精学」，在今日额度充足且没有到期复习时，会先安排「顶点与边」和「连通分量」。

## 开发

需要 Node.js 22.13+ 和 Python 3.9+。

```bash
npm install
npm run build        # 编译课程内容，构建独立的 App / 网页版产物（www/）
npm run serve        # 在浏览器预览 App：http://localhost:8780
npm run check        # 代码检查（ESLint）+ 类型检查（tsc），约 5 秒
npm run test:unit    # 单元测试（node:test，含课程编译器往返测试）
npm run course:check -- --strict content examples  # 校验内置课和可选样课
npm run course:pack -- build/os408.renew.zip content/os408.md
npm test             # 检查 + 单元测试 + 端到端测试（首次需要 npx playwright install chromium）
npx bombadil browser test --headless --no-sandbox --time-limit=2m --exit-on-violation http://localhost:8780 bombadil/spec.ts  # 网页版属性模糊测试（需先 serve）
EVAL_KEY=sk-... node scripts/eval-ai.mjs --provider deepseek --model deepseek-chat   # 学情分析在真实模型上的准确率（见 tests/eval）
```

打包手机 App（[Capacitor](https://capacitorjs.com)）：

```bash
npm run android      # 构建并用 Android Studio 打开（或 cd android && ./gradlew assembleDebug）
npm run ios          # 构建并用 Xcode 打开（需要 macOS）
```

把私有课程放在仓库外并一起编译：`RENEW_CONTENT=../my-courses npm run build`。

更多文档：

- [架构说明](docs/architecture.md)：源码结构、平台适配层、数据存储、界面原则
- [课程格式](docs/content-format.md)：卡片文本格式、作图写法与课程包格式
- [AI 服务](docs/ai-providers.md)：对话模型与分析模型、AI 作图、接口协议与隐私
- [AI 学情分析与提分](docs/ai-learning-analysis.md)：录题、作答记录、学情模型与诊断报告的调研与方案
- [发布](docs/release.md)：版本号、签名与自动发布
- [隐私政策](docs/privacy.md)、[用户协议](docs/terms.md)：App 内「设置 → 关于」和首次启动时显示的就是这两份文件

## 参与贡献

欢迎提交 Issue 和 Pull Request，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

[MIT](LICENSE)

使用的开源组件：[Capacitor](https://capacitorjs.com)（MIT）、[KaTeX](https://katex.org)（MIT）、[pdf.js](https://mozilla.github.io/pdf.js/)（Apache-2.0）、[mammoth.js](https://github.com/mwilliamson/mammoth.js)（BSD-2-Clause）、[Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript)（MIT）、[Phosphor Icons](https://phosphoricons.com)（MIT）。

---

## English

**Renew** is an open-source, feed-style flashcard app: scroll through knowledge cards and quizzes like a social feed, with FSRS spaced repetition, built-in vector diagrams (function plots, flowcharts, trees, arrays and linked lists, sequence diagrams) that both course content and the AI can draw, personal notes, bring-your-own-key AI (DeepSeek, Qwen, Kimi, GLM, Claude, OpenAI or any OpenAI-compatible endpoint), and all data stored locally on your device. Built with plain JavaScript and [Capacitor](https://capacitorjs.com) for Android and iOS. The UI is currently in Chinese. Licensed under MIT.
