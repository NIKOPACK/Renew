# 课程格式

课程可用 Markdown（`.md`）或纯文本（`.txt`，UTF-8）写成，一门课可以是一个整课文件，也可以按章节拆成多个文件。内置课程见[计算机操作系统](../content/os408.md)，纯文本示例见[学习的科学](../examples/learn.txt)，跨章引用和多层次练习见[数据结构与算法 · 从图到题](../examples/algorithms.renew.md)。

## 结构（Markdown 与 `@` 指令双支持）

### 方式一：Markdown Frontmatter + 标题（推荐，兼容通用 MD 工具）

```markdown
---
id: os408
title: 计算机操作系统
color: "#2862bd"
cat: 示例课程
desc: 从打开一个文件讲起，学习操作系统如何管理资源。
icon: terminal
source: 章节与考点参考 https://github.com/2486809961-alt/wangdao-408
---

# 第1章 计算机系统概述 {#os408c1}
## 1.1 操作系统的基本概念

::kp 操作系统如何打开文件 ★★
@id os408-interface
@type concept
@objective 解释打开文件时内核的职责
- 应用通过系统调用请求服务。
- 内核查找文件并检查访问权限。
- 打开成功后，进程可以用文件描述符访问文件。
---
在类 Unix 系统中，阅读器可以通过 open 请求内核打开讲义。内核返回的描述符只在该进程的描述符表中有明确含义。

@practice

::tf
@id os408-example-q
@kp os408-interface
@level L2
两个进程的文件描述符都是 3，因此它们一定打开了同一个文件。
= 错
?? 每个进程有自己的描述符表，相同的整数可以指向不同的文件。
```

- **YAML Frontmatter**：放在文件最开头（允许前导 `#!` 注释），用 `---` 包裹。支持字段：`id`、`title`、`color`、`cat`（别名 `category`）、`desc`（别名 `description`）、`cover`、`icon`、`author`、`source`。
- **Markdown 章节标题**：当文件使用 Frontmatter 或以 `#` / `##` 组织（且未使用 `@chapter` / `@section`）时：
  - `# 章标题 {#章id}`：开始一章。省略 `{#id}` 时自动生成 `<课程id>c<序号>`。
  - `## 节标题`：开始一节，节 id 自动生成为 `<章id>s<序号>`。
  - `### ` / `#### ` 始终作为卡片正文内的小标题，不会切分章节。

### 方式二：经典 `@` 指令（100% 向下兼容）

```text
@course os408 | 计算机操作系统 | #2862bd | 示例课程 | 一句话简介
@cover ./assets/cover.jpg
@chapter os408c1 | 第1章 计算机系统概述
@section 1.1 操作系统的基本概念
（卡片……）
@practice
（本节练习题……）
@section 1.2 操作系统发展历程
……
```

| 指令 | 说明 |
|---|---|
| `@course id \| 标题 \| 颜色 \| 分类 \| 简介` | 开始一门课。`id` 用小写字母和数字，全局唯一 |
| `@course id` | 单独一行：在另一个文件里续写已有的课程 |
| `@cover 路径或URL` | 设置课程封面图（支持本地相对路径、`https://` 或 `asset:<key>`） |
| `@icon 图标名` | 指定默认封面图标名（无图片封面时生效） |
| `@meta key: value` | 补充 `author` / `source` 等课程元信息 |
| `@chapter id \| 标题` | 开始一章。`id` 一般为「课程 id + c + 章号」，如 `os408c1` |
| `@section 标题` | 开始一节。节的 id 自动生成为「章 id + s + 序号」，如 `os408c1s1` |
| `@practice` | 之后的题目是本节练习（「练习」步骤）；之前的题目是穿插在知识点之间的随堂小测。一节没有 `@practice` 时，所有题目都算练习 |

课程的显示顺序按文件名排序后首次出现的顺序，可以用文件名前缀控制（如 `1-xxx.md`、`2-yyy.md`）。

## 卡片

每张卡片以 `::类型` 开头，在下一张卡片、章节指令、`@practice` 或文件末尾结束。卡片内可以写[教学信息与知识关系](#教学信息与知识关系)。标题后可以加 `★`（0~3 个）表示重要程度，两颗星及以上会显示「高频」。`??` 之后的正文是详细解答。

### 知识点 `::kp`

```text
::kp 标题 ★★
- 要点 1（3~6 行，必须记住的结论）
- 要点 2
---
详解：原理、推导、例子、易错点……
```

### 单选 / 多选 `::choice` / `::multi`

```text
::choice ★★
题干
A. 选项
B. 选项
C. 选项
D. 选项
= B
?? 详细解答：为什么选 B，其他选项错在哪里
```

多选题的答案行写成 `= ABD`。

### 判断 `::tf`

```text
::tf
命题
= 对
?? 解答
```

### 问答 `::qa`

```text
::qa
问题
---
答案
?? 补充说明
```

### 填空 `::cloze`

```text
::cloze
等待磁盘的进程被唤醒时，从{{阻塞}}态进入{{就绪}}态。
?? 解答
```

### 思考 / 计算题 `::think`

适合需要推导的题目，在手机上一步步展开提示：

```text
::think 标题
题目
>> 第 1 步提示
>> 第 2 步提示
= 结论
?? 详细解答
```

### 知识点与题目关联 `@kp`

把题目和知识点绑定后，学生**学完知识点可一键刷关联练习**，**做错题后可一键主动回想知识点并拓展同类题/变式题**，掌握度统计也更准确：

1. **随堂小测自动关联**：位于 `@practice` 之前、紧跟在 `::kp` 后的题目，如未单独写 `@kp`，会自动关联前面最近的一张 `::kp`。
2. **显式关联（推荐在 `@practice` 练习题中使用）**：在题目卡片内部写一行 `@kp 知识点标题`（多个用 `|` 分隔，支持同节优先、全课匹配，也支持给 `::kp 标题 {#alias}` 设简短别名并用 `@kp alias` 引用）：

```text
::kp 进程的三态转换 {#states} ★★
- 就绪进程只等 CPU，阻塞进程还在等待事件
---
磁盘读取完成后，等待它的进程被唤醒，回到就绪队列等待调度。

@practice

::choice ★★
在三态模型中，等待磁盘读取的进程刚被唤醒，进入哪个状态？
A. 就绪
B. 运行
= A
@kp states
?? 唤醒解除等待，进程还要获得 CPU 才能运行。
```

没有 `@practice` 的小节会把所有题目归为课后练习。这时请显式填写 `@kp`。若整节只有随堂小测，在末尾保留一行 `@practice`。

### 教学信息与知识关系

以下为可选的 v3 字段。每条指令独占一行，写在所属卡片内。代码块里的同名文本会保留原样。下面这一段可以直接存为 UTF-8 文本导入。

```text
@course arraydemo | 数组入门 | #247968 | 计算机
@chapter arraydemoc1 | 顺序存储
@section 从下标到地址
::kp 数组下标
@id array-index
@type concept
@difficulty 1
@minutes 2
@objective 写出长度为 n 的数组的合法下标范围
本课约定第一个元素的下标为 0。
---
一共 n 个元素，从 0 开始，最后一个下标为 n−1。
::cloze
@id array-last
@level L1
长度为 8 的数组，最后一个元素的下标是 {{7}}。
?? 下标从 0 数到 7，一共 8 个。
@practice

@section 访问代价
::kp 按下标寻址
@id array-access
@type formula
@requires array-index
@source 讲义第 4 页
等宽元素的地址由首地址和下标直接计算。
---
若首地址是 B，每个元素占 w 字节，则下标 i 对应的地址为 B + i × w。
@practice
::qa
@id array-address
@level L3
首地址是 100，每项 4 字节，下标 3 对应的地址是多少？
---
112
@kp array-index | array-access
?? 跳过三个元素，共 12 字节，地址为 100 + 12。
```

| 指令 | 适用卡片 | 含义与约束 |
|---|---|---|
| `@id` | 全部 | 稳定的卡片 ID。1–128 个英文字母、数字、下划线或连字符，区分大小写，同课唯一。请避免 `constructor`、`toString` 等对象保留名 |
| `@type` | 知识点 | `concept` 概念、`formula` 公式、`algorithm` 算法、`mechanism` 机制、`contrast` 对比、`theorem` 定理、`structure` 结构 |
| `@objective` | 知识点 | 单行学习目标，可重复写多行 |
| `@requires` | 知识点 | 先学哪些知识点。详情页会自动列出反向的后续知识。禁止自依赖和循环 |
| `@related` | 知识点 | 适合对照理解的知识点。写一边即可双向查看，不影响学习顺序 |
| `@kp` | 题目 | 该题实际考查的知识点 |
| `@level` | 题目 | `L1` 记忆、`L2` 理解、`L3` 应用、`L4` 分析、`L5` 综合 |
| `@difficulty` | 全部 | 1–5 的整数。作者标注的内容难度，与学习者的 FSRS 难度独立 |
| `@minutes` | 全部 | 预计初学或做题用时，1–1440 的整数，单位为分钟 |
| `@source` | 全部 | 单行教材名、页码或出处。整门课的来源仍用 Frontmatter 的 `source` 或 `@meta source` |

`@requires`、`@related`、`@kp` 只指向同一门课中的知识点，支持跨节、向后引用和多个引用（用 `|` 或 `｜` 分隔）。解析时依次检查精确 ID、`{#alias}` 别名、本节标题、全课标题。别名和标题匹配时忽略大小写并合并连续空白。匹配到多个候选时保留待修复的引用，请改用明确的 ID。别名用于编写引用，不会改变卡片 ID。

## 正文语法

正文是精简的 Markdown：

- `**粗体**`、`*斜体*`、`==高亮==`、`` `代码` ``、列表（可以缩进两格写二级列表）、表格
- 图片：标准 Markdown 语法 `![图注说明](./assets/fig1.png)` 或 `![说明](https://example.com/a.png "图注")`。支持**本地相对路径**（打包 `.renew.json` 时自动优化并内嵌，或 `--external-assets` 外置托管）、`https://` 外链、以及课程内置 `asset:<key>`。点击任意插图可全屏双指缩放查看，深色模式下自动配浅色画布衬底。
- 公式：行内 `$...$`，独立公式 `$$...$$`（KaTeX）
- 代码块：` ``` `
- 图示：用下面的作图代码块（plot / graph / tree / cells / seq），App 会画成跟随主题配色的矢量图（离线可用）。不要用字符拼画示意图；旧的 ` ```diagram ` 仍按等宽文字显示
- 提示块：

```text
> [!analogy] 打个比方
> 内容……
```

提示块类型：`analogy` 打个比方、`example` 例题、`warn` 易错、`exam` 怎么考、`tip` 技巧/口诀、`why` 为什么、`key` 重点、`note` 注意。

## 编译、校验与导入

对于带封面或插图的课程，推荐打包为**单文件图文压缩包 `.renew.zip`**（内含 `course.md`、`course.json` 与 `assets/` 原图二进制，零 base64 膨胀，解压即可用任意 Markdown 编辑器查看修改）；纯文字课程也可用单个 `.md` / `.txt` 或 `.renew.json`：

- **校验格式**：`npm run course:check -- path/to/course.md`（或 `python3 scripts/build_content.py --check path/to/course.md`，支持 `--strict` 将警告视为失败；检查卡片语法、代码块与公式配对、作图块、缺详解提示与本地图片文件是否存在）
- **打包成单文件图文课程包 `.renew.zip`（推荐）**：`npm run course:pack -- out/course.renew.zip path/to/course.md`（自动优化封面与插图并按二进制原图写入 `assets/`；若仅需 JSON 也可输出 `out/course.renew.json` 或加 `--external-assets out/assets`；支持 `--max-width 1400`、`--quality 84`、`--no-optimize`）
- **解包课程包为 Markdown 目录**：`python3 scripts/build_content.py --unpack out/dir path/to/course.renew.zip`（也支持 `.renew.json`），一键还原 `course.md` + `assets/` 便于在任意编辑器里修改后再重新打包
- **合并多文件分片为单一源码**：`python3 scripts/build_content.py --merge out/course.md part1.md part2.md`
- **生成 GitHub 课程仓库目录**：`npm run course:catalog -- out/repo --format zip --title "我的温新课程库" path/to/courses/`，会生成 `catalog.json` 以及每门课独立的 `<id>.renew.zip`（不加 `--format zip` 时默认生成 `.renew.json`）。推送到公开的 GitHub 仓库后，在 App「新建课程 → 从网络导入」中直接输入仓库链接（如 `https://github.com/用户名/仓库名`）即可浏览、多选导入或保进度更新。
- **导入到已安装的 App**：
  - 本地导入：在「课程 → 新建课程 → 导入」中选择单个 `.renew.zip` / `.zip`、`.renew.json`、`.md` 或 `.txt` 文件（若同时多选 `.md`/`.txt` 与其引用的本地图片，或直接把文件夹打成 `.zip` 压缩包，App 会自动匹配并打包进课程；也支持一次多选分片源码自动合并导入）
  - 网络导入：在「课程 → 新建课程 → 从网络导入」中输入 GitHub 公开仓库链接、`catalog.json` 目录链接，或单个 `.renew.zip` / `.renew.json` / `.md` / `.txt` 直链（远端 `.md`/`.txt` 中的相对图片路径会自动转为绝对地址）；支持勾选多门课程一次性导入或更新（同 `id` 课程自动保留 FSRS 进度、笔记与收藏），导入后的课程在课程页「… → 从网络更新」可一键拉取新版
- **编译进内置课程**：放在 `content/` 下，或放在仓库外并设置 `RENEW_CONTENT=目录`，然后 `npm run build`

## 卡片 id 与复习记录

整课导入时，显式 `@id` 优先。未指定的卡片沿用旧规则，按节 ID、类型和标题（无标题时用正文第一行）计算。使用旧规则时，改标题、改题干首行或移节可能产生新的卡片 ID。

迁移旧课时，先在新版应用中导出课程源码或 ZIP，保留自动写入的 `@id`，再改标题、重排章节。导入时保留原课程 ID 并选「更新（保留进度）」。相同卡片 ID 可以继续使用原有的学习记录、笔记和收藏。给旧卡另起 ID 会产生新记录。重复 ID 会阻止导入。更新时，若源码存在解析错误、课程包没有有效卡片或跳过残缺卡片会导致旧卡丢失，应用会保留原课程。

「另存一份」或导入其他课程遇到卡片 ID 冲突时，应用会为冲突卡片生成独立 ID 并同步替换引用。手动把文本粘贴到小节、接收 AI 输出时，片段内的 ID 仅用于解析引用，入库时分配新 ID。编译进同一应用的多门内置课共用卡片索引，建议用课程短名作 ID 前缀。

## 检查课程质量

运行 `npm run course:check -- --strict content examples` 检查内置课和样课。命令行会检查格式、引用、前置循环、缺失详解、题目关联和图示的部分语法。`--strict` 会把警告也视为失败。发布前还应在应用里查看图示和公式，核对知识点、答案与来源。

课程页「… → 课程质量检查」按当前可见卡片统计详解、题目覆盖和题目关联。跨节引用计入统计，按标题推测的临时关联不计入。点击问题可编辑卡片、为未覆盖的知识点添加题目或进入空小节。生成草稿时，取消勾选被引用的知识点也会触发检查。无效引用和循环修复后才能保存所选草稿。

## 课程包结构（`.renew.zip` 与 `.renew.json`）

### `.renew.zip`（单文件图文课程压缩包，推荐）

标准 ZIP 归档，兼容任意 ZIP 工具解压与常见 Markdown 编辑器直接编辑：

```text
os408.renew.zip
├── course.md          # 标准 Markdown 课程源码（Frontmatter + # 章 {#id} + ## 节 + ![图注](assets/xxx.png)）
├── course.json        # 预编译课程结构（含 mdSig 签名与可选 progress，图片以 path: "assets/..." 引用）
└── assets/
    ├── cover.jpg      # 封面原图（二进制 STORE 存储）
    └── a1234567890.png
```

解压后修改 `course.md` 并重新打包为 `.zip` 直接导入即可生效（`mdSig` 不一致时 App 会自动重新解析 `course.md`，无需手动删除 `course.json`）。

### `.renew.json`（JSON 课程包）

应用与 `build_content.py --pack` 都支持 v3 教学信息、前置和相关知识。导入端继续读取 v1、v2 和旧版 `xueliu-course`。普通课程包可以继续使用原版本。含 v3 字段的课程包示例如下。

```json
{
  "format": "renew-course",
  "v": 3,
  "course": {
    "id": "os408", "title": "计算机操作系统", "cat": "示例课程", "color": "#2862bd", "desc": "……",
    "cover": "asset:cover", "icon": "terminal", "author": "……", "source": "……",
    "chapters": [
      { "id": "os408c1", "title": "第1章 ……", "sections": [
        { "id": "os408c1s1", "title": "1.1 ……", "items": [
          { "id": "os408-interface", "t": "kp", "title": "操作系统如何打开文件", "q": "要点", "d": "详解", "meta": { "type": "concept", "difficulty": 1 } },
          { "id": "os408-syscall", "t": "kp", "title": "用户态、内核态与系统调用", "q": "要点", "d": "详解\n![图注](asset:a1234567890)", "imp": 2,
            "requires": ["os408-interface"], "meta": { "estimatedMinutes": 3, "objectives": ["追踪一次系统调用中的控制权转移"], "source": "第 3 页" } },
          { "id": "os408-call-q", "t": "choice", "q": "题干", "o": ["A", "B", "C", "D"], "a": 1, "x": "解答", "pr": 1,
            "kps": ["os408-interface", "os408-syscall"], "meta": { "level": "L3" } }
        ] }
      ] }
    ]
  },
  "assets": {
    "cover": { "type": "image/jpeg", "data": "<base64>", "name": "cover.jpg" },
    "a1234567890": { "type": "image/png", "data": "<base64>", "name": "fig1.png" }
  },
  "progress": {}
}
```

`t` 为卡片类型；`q` 题干或要点；`d` 详解；`o` 选项；`a` 答案（单选为序号，多选为序号数组，判断为布尔值，问答为文本）；`x` 解答；`st` 思考题步骤；`imp` 重要程度；`pr: 1` 表示本节练习；`kps` 为题目关联的知识点 `id` 数组；`assets` 为图片资源字典（支持 `data` base64 内嵌或 `url` 外链，仅允许 `png/jpg/webp/gif/avif`）；`progress` 为可选的学习进度。旧版本导出的含 `cards` 字段课程包或改名前「学流」导出的 `xueliu-course` 课程包同样可以兼容导入（其中的 `cards` 字段会自动忽略）。

教学属性位于卡片的 `meta` 对象中。`requires`、`related` 和 `kps` 直接存放知识点 ID 数组。未能匹配的引用保留在 `unresolved` 的相应字段里，便于在质量检查中定位修复。

## 作图

在知识点、解答、笔记和 AI 回答里都可以使用。点开任意一张图可以全屏查看：双指缩放、拖动、双击放大，矢量图放大后依然清晰。AI 写成 Mermaid 的流程图（`flowchart` / `graph`）、时序图（`sequenceDiagram`）和饼图（`pie`，显示为柱状图）也会自动转换显示。语言名决定图的种类，写错时会显示源文本和错误原因。

### plot：函数图像、数据折线、柱状图

````
```plot
x 0..30 天                    # 横轴范围与名称
y 0..100 记住的比例(%)         # 纵轴（不写则自动）
f 100*exp(-x/1.5) | 不复习     # 函数，变量 x；| 后是图例名
f 100*exp(-(x-1)/4) @1..5     # @a..b 限定定义域；没有名字时接着上一条画（分段函数）
p (1,1) (2,2) (3,4) 名称       # 数据点连线（s 开头为阶梯线）
h 8 ssthresh                  # 水平参考线；v 9 超时 为竖直参考线
xt off                        # 隐藏横轴刻度（yt off 隐藏纵轴刻度，grid off 去掉网格）
t (5,60) 文字                  # 标注
```
````

函数支持 `+ - * / ^`、`sin cos tan exp ln log log2 sqrt abs min max floor ceil` 和常数 `pi e`，`2x` 这样的隐式乘法也可以。柱状图单独一行：`bar O(1):1 | O(n):8 | O(n²):64`。

### graph：流程图、状态图、有向图、无向带权图

````
```graph
dir TB                        # TB 从上到下（默认），LR 从左到右
A(开始) -> B[读入 x] -> C{x > 0?}
C -> D[输出 正数] : 是          # 冒号后是边上的文字或权值
C -> E[输出 非正数] : 否
D -> F((结束))
E -> F
```
````

节点形状：`[方框]`、`(圆角)`、`((圆))`、`{菱形}`，节点后加 `*` 高亮。边：`->` 有向、`--` 无向、`<->` 双向、`-.->` 虚线。全是无向边时自动用环形布局（`layout circle` / `layout layer` 可指定）。

### tree：树、二叉树

````
```tree
A
  B
    D
    -          # - 表示空孩子，用来区分二叉树的左右
  C *          # 结尾 * 高亮
  <1> E        # <文字> 写在连向该结点的边上（如哈夫曼编码）
```
````

### cells：数组、链表、栈、指令格式、栈帧

````
```cells
arr[数组]: 3 | 1 | 4 | 1 | 5 *     # * 高亮；>> 后写右侧注释
idx: auto                         # 下标
list: 1 | 2 | 3 | NULL            # 链表
ptr: 0=slow | 2=fast              # 指向上一行第 i 个格子（从 0 数）
arr[指令]: OP@4 | A1@4 | A2@8 >> 16 位    # @n 为宽度占比
stack: c | b | a                  # 栈，第一个是栈顶
col: 高级语言机器 => 编译 | 汇编语言机器   # 竖排格子，=> 后是右侧说明
arr[模式]: ~ | a | b               # ~ 为空白占位，用于错位对齐
text: 说明文字
```
````

### seq：时序图（协议交互）

````
```seq
客户端 -> 服务器 : SYN, seq=x
服务器 -> 客户端 : SYN, ACK, seq=y, ack=x+1
--- 连接建立 ---               # 分隔线
客户端 --> 服务器 : 虚线消息
note 客户端 : TIME-WAIT 2MSL   # 在某一方下方标注
```
````

### 可交互的函数图像：滑块、实时读数、旋转体 3D

在 `plot` 里加上 `slider`，图就变成可以拖动的：拖滑块时曲线、点、涂色、读数和提示实时变化，旁边的 ▶ 可以自动演示一遍。适合讲参数对图像的影响、导数与切线、定积分的累积、旋转体体积等。

````
```plot
x 0..2pi x
y -0.05..0.7 y
xt 0:0 | pi/4:π/4 | pi/2:π/2 | pi:π | 3pi/2:3π/2 | 2pi:2π
f exp(-x/2)*sqrt(sin(x)) @0..pi
fill
band pi..2pi | (π, 2π) 内 sin x < 0\n曲线无定义 !
pt (pi/4, f1(pi/4)) 最高点
pt (2pi, 0) 孤立点 !
slider k 0..pi = 1.4 | 微元截面位置 x
seg (k, 0) (k, f1(k))
pt (k, f1(k))
val 半径 y(x) = f1(k)
val 截面面积 πy² = pi*f1(k)^2
hint 0..pi/4 | 单调递增区间 (0, π/4)
hint pi/4..pi | 单调递减区间 (π/4, π)
rev
```
````

| 写法 | 作用 |
| --- | --- |
| `slider k 0..pi = 1.4 \| 说明` | 滑块：参数名、范围、初值、说明。最多 3 个，表达式里直接用参数名 |
| `f1(u)`、`f1'(u)`、`I1(a, b)` | 第 1 条曲线在 u 处的值、导数、在 [a, b] 上的定积分（`f2` 是第 2 条，依此类推）；曲线只能引用写在它前面的曲线 |
| `f 表达式 \| -` | 只用来计算、不画出来的辅助曲线 |
| `fill` / `fill f1 0..k` | 给曲线和 x 轴之间涂色，默认是上一条曲线；区间可以随滑块变化 |
| `pt (x, y) 名称` | 点。坐标里有滑块变量时是跟着动的黄色点；名称后加 `!` 用红色（间断点、孤立点等） |
| `seg (x1, y1) (x2, y2)` | 虚线段，如截面线、高 |
| `band a..b \| 说明` | 给 x 区间涂底色并写说明，`\n` 换行；加 `!` 用红色 |
| `val 名称 = 表达式` | 图上方的实时读数 |
| `hint a..b \| 文字` | 第一个滑块在 [a, b] 内时，在滑块旁显示的提示 |
| `xt 0:0 \| pi/2:π/2` | 在指定位置写刻度文字（不写位置时仍是均匀排开） |
| `rev`（或 `rev 2`） | 加一个「绕 x 轴旋转体」3D 视图，手指放在图上任意方向拖动旋转、双指捏合缩放（电脑上鼠标拖动、滚轮缩放），截面圆跟着第一个滑块移动 |

没有 `slider` 和 `rev` 的 `plot` 仍是普通的静态图，原来的写法都不受影响。

### 交互增强：图内挖空与分步演进

任意一种作图都支持以下两种交互写法：

- **图内挖空**：把节点、格子、消息或标注中的关键内容写成 `{{答案}}`（如 `arr: 1 | {{2}} | 3` 或 `A -> B : {{SYN}}`），App 会自动盖上遮罩，点按即可原地翻开；放在 `::cloze` 填空卡里时，会与卡片的「显示全部答案」及 FSRS 评分联动。
- **分步演进**：在同一个作图代码块内用单独一行 `=== 步骤说明` 分隔多帧画面，App 会渲染成带「上一步 / 下一步」与进度点的可交互分步图示，适合展示算法过程、指针移动、树旋转或协议状态变化：

````
```cells
=== 第 1 步：初始状态
arr: 5 * | 2 | 4
ptr: 0=i
=== 第 2 步：交换后
arr: 2 | 5 * | 4
ptr: 1=i
```
````
