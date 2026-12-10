---
name: renew-course
description: 为温新（Renew）记忆卡片 App 制作、修订、审计与打包导入教材级深度课程。适用于用户提供电子书（EPUB/PDF）、Word/Markdown/TXT 教材、讲义或大纲，希望完整提取原教材概念、推导、表格、插图、例题与习题，并打包为单一整课文件（.renew.zip / .md / .renew.json）导入 App 的场景。
---

# 温新（Renew）课程全量提取与设计工作流

本 Skill 用于将**电子书、教材、讲义或大纲**制作成高密度、深讲解、完整闭环的 Renew 课程，最终输出单一整课文件（图文推荐 `.renew.zip`，纯文字也支持 `.md` / `.renew.json` / `.txt`）。

> [!IMPORTANT] 核心设计理念：**先全量提取，再结构拆卡，详细学习写透，课后练全闭环**。
> 绝不把整节教材压缩成 3–6 张空洞摘要卡。

---

## 核心铁律

1. **无截断通读原书，严禁略读与脑补**
   - 必须使用 `extract_book.py` 逐段完整读取原教材。若 `read` 触发 `--max-chars` 上限，必须按提示加 `--offset` 续读或 `--out` 导出全文读完，**严禁仅凭前 2 万字代表全章**。
   - 若 PDF 平均每页不足 40 字（扫描版），使用 `render-pages` 转 PNG 查看或提示用户提供 OCR/清晰截图，切勿猜测原文。
2. **动态拆卡，取消「每节 3–6 张」人为上限**
   - **粒度铁律**：**一个独立概念 / 一个定理或公式 / 一种算法或数据结构 / 一组核心机制对比 = 一张独立的 `::kp` 卡片**。不要把互不隶属的 3 个小主题强行塞进同一张卡。
   - **参考体量（不设上限）**：
     - 轻量导入节（原书 ~1,500–2,500 字）：**4–6 张** `::kp` + **5–8 道** 题
     - 常规核心节（原书 ~2,500–5,000 字）：**7–12 张** `::kp` + **8–14 道** 题
     - 重难点大节（原书 > 5,000 字）：**12–22+ 张** `::kp` + **12–25+ 道** 题（若单节内容过多，可按原书三级子节拆分为更细的 `## 节`）
3. **「详细学习」写透教材（单卡 `---` 后建议 450–1,200 字，复杂考点不封顶）**
   - 顶部要点区（3–6 行精炼结论）只放需要记忆的骨架；
   - `---` 后的 **详细学习** 正文是主学习区：完整覆盖原书的定义前提与严格边界、推导跳步补全、算法/状态演进流程、对比表格（原书表格必须还原，勿压缩成一句话）、直观类比（`> [!analogy]`）、原书完整例题或具象例子（`> [!example]`）、常见误区反例（`> [!warn]`）、命题角度（`> [!exam]`）与速记口诀（`> [!tip]`）。
   - 超出原教材的延伸知识（历史背景、进阶变体等）必须放入 `> [!note] 拓展：……`，绝不混入原书主干结论。
4. **「原图 + 矢量图」双引擎，绝不丢失原书图表**
   - 复杂结构框图、硬件/时序/解剖/几何示意图或题干原图，用 `extract_book.py images` / `render-pages` 提取并以 `![图注](./assets/xxx.png)` 嵌入详细学习或题干；封面图写入 Frontmatter `cover: ./assets/cover.jpg`。
   - 可形式化的函数曲线、流程图、树、数组/指针/内存结构、协议时序，改写为 Renew 交互矢量图（`plot`/`graph`/`tree`/`cells`/`seq`，善用 `===` 分步演进、`slider`/`rev` 交互、`{{}}` 图内挖空）。严禁使用 ASCII 字符拼画示意图。
5. **课后练与 `@kp` 关联全闭环（0 孤立知识点）**
   - 原书**全部典型例题**与**课后习题主干**必须尽量转化为课程题目（计算/证明题改写为分步 `::think`，概念辨析优先 `::tf` / `::choice` / `::multi`，公式关键词用 `::cloze`）。
   - **每张 `::kp` 必须至少关联 1–3 道题目**：紧邻知识点后的随堂小测自动关联；`@practice` 中的题目（及需要跨卡/跨节关联的题）必须写 `@kp 知识点标题`（或 `@kp alias`，多个用 `|` 分隔），保证 Renew 的「详细学习 → 课后练 → 错题知识回想 & 同知识点拓展」全链路生效。
6. **大部头教材防缩水**：多章书籍按章循环编写与审计，**后半本与前半本保持同等拆卡密度与详细学习深度**，严禁因篇幅长而草率缩减。

---

## 完整执行步骤

### 第一步：解构原教材、提取图片与制定全书蓝图

1. 查看全书结构与插图资源：
   ```bash
   python3 .claude/skills/renew-course/scripts/extract_book.py toc "<教材路径>"
   python3 .claude/skills/renew-course/scripts/extract_book.py images "<教材路径>" --out "<课程目录>/assets" [--range 1..20]
   ```
   （PDF 若提示存在矢量绘图页，用 `extract_book.py render-pages "<PDF>" --out "<临时目录>" --range <页码>` 检查关键图表。）
2. 若用户未明确指定范围/形式，简短确认 3 件事（若已明确则直接推进）：
   - 覆盖范围（全书或指定章节）；
   - 输出形态（推荐：**Markdown v2 + `.renew.zip` 图文课程包**；或纯源码 `.md`/`.txt` / 放入 `content/`）；
   - 侧重方向（教材全覆盖精学 / 考研备考 / 速通复习）。
3. 制定全书蓝图：确定课程 Frontmatter（`id` / `title` / `color` / `cat` / `desc` / `cover` / `icon` / `author` / `source`）、全书章节与原书页码/单元映射表、全书统一数学符号与术语表。

---

### 第二步：逐节「先提取清单、再写卡」（两阶段流水线）

先阅读：[references/dsl-and-viz.md](file:///Users/nikopack/Develop/renew/.claude/skills/renew-course/references/dsl-and-viz.md)、[references/extraction-guide.md](file:///Users/nikopack/Develop/renew/.claude/skills/renew-course/references/extraction-guide.md) 及标杆示例 `content/learn.txt`。

对**每一章每一节**严格执行以下两阶段：

#### 阶段 A：全量提取原书六维清单（写卡前必做）
```bash
python3 .claude/skills/renew-course/scripts/extract_book.py inventory "<教材路径>" --range <起..止>
python3 .claude/skills/renew-course/scripts/extract_book.py read "<教材路径>" --range <起..止> --offset 0 --max-chars 40000
```
若输出末尾提示 `--offset <N>`，必须继续读取直到本节原文 100% 读完！整理出本节必须落地的 **6 类清单**：
1. **子主题列表**（对照原书三级小标题与段落结构，映射拟拆分的每张 `::kp` 标题）；
2. **核心定义 / 定理 / 公式 / 算法步骤**（含成立条件、推导过程与关键符号）；
3. **原书表格 & 插图**（决定保留 Markdown 表格、嵌入原书截图还是转为交互矢量图）；
4. **原书例题与易错对比**（编号例题如何融入对应 `::kp` 详细学习或转为 `::think`）；
5. **原书课后习题 / 真题**（拟改编入随堂小测和 `@practice` 的题目列表）；
6. **高频核心术语（含英文缩写）**（确保不遗漏、不擅改译名）。

#### 阶段 B：逐项映射写卡（写实详细学习 + 绑定 `@kp`）
1. **学习流（`@practice` 之前）**：按原书知识依赖顺序编写 `::kp`，每 1–2 张 `::kp` 后穿插 1 道轻量随堂小测（`::tf` / `::cloze` / 辨析 `::choice`）巩固即时记忆。
2. **详细学习写法**：每张 `::kp` 都要写透核心机制、推导细节、图表、例题与易错点；严禁空话套话（「非常重要，需熟练掌握」等）。
3. **课后练（`@practice` 之后）**：覆写原书课后题与考点题型，每题末尾写清 `@kp 知识点标题` 与 `??` 逐项解析，保证所有 `::kp` 均有题可练。
4. **写入文件**：
   - 中小课程可直接写入单一 `<id>.md`；
   - 大部头教材按章拆写至临时目录（如 `tmp/<id>/01-ch1.md`、`02-ch2.md`……，后续文件保留相同 `id` 的 Frontmatter 或 `@course <id>`）。

---

### 第三步：每章 & 全书双审计并打包交付

每写完一章（或整课合稿后），**必须通过双校验**：

1. **语法与富文本静态严格校验**（必须 0 错误、排查全部警告）：
   ```bash
   python3 scripts/build_content.py --check --strict "<课程文件.md>"
   ```
2. **教材覆盖率与饱满度审计**：
   ```bash
   python3 .claude/skills/renew-course/scripts/extract_book.py audit "<教材路径>" "<课程文件.md>" --range <对应章节范围>
   ```
   **审计未通过必须立即补写**后再继续下一章：
   - 存在「偏薄预警」（详细学习 < 250 字或无 `---`）→ 补全推导、例题、图示与易错分析；
   - 存在「孤立知识点」（0 关联题目）→ 为其补充随堂题或在 `@practice` 中用 `@kp` 关联练习；
   - 存在「疑似漏节 / 漏图表 / 漏缩写 / 漏例题」→ 对照 `inventory` 与 `read` 原文补全遗漏卡片或拓展内容；
   - 与原书体量比明显偏低（通常精读课程体量比不宜低于 25%–40%）→ 检查是否把多个独立知识点混卡或略过了原书细节。
3. **合稿（若分章编写）与打包为单一整课文件**：
   ```bash
   python3 scripts/build_content.py --merge "<输出目录>/<id>.md" "<分片目录>"
   python3 scripts/build_content.py --pack "<输出目录>/<id>.renew.zip" "<输出目录>/<id>.md"
   ```

---

### 第四步：导入与渲染验证

- **独立交付导入 App**：用户可在 Renew「**课程 → 新建课程 → 导入**」直接导入单一 `<id>.renew.zip`（或 `.md` / `.renew.json`）；若是已存在的同 `id` 课程更新版本，选择「**更新（保留进度）**」。
- **GitHub 仓库托管目录**：
  ```bash
  python3 scripts/build_content.py --catalog "<仓库目录>" --format zip --title "我的温新课程库" "<源目录或文件>"
  ```
- **内置课程构建验证**（仓库开发场景）：将源码放入 `content/`（或指定 `RENEW_CONTENT`）后运行：
  ```bash
  npm run build && node tests/e2e.mjs 排版与公式
  ```
