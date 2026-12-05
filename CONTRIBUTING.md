# 参与贡献

感谢你愿意改进温新！

## 报告问题

提交 Issue 时请写明：设备与系统版本（或浏览器）、App 版本（设置页底部）、复现步骤、期望结果和实际结果。涉及 AI 的问题请注明服务商和模型名，**不要贴出你的 API Key**。

## 提交代码

1. Fork 本仓库，从 `main` 新建分支
2. `npm install`，然后 `npm run build && npm run serve` 在浏览器里调试
3. 修改后运行 `npm test`（代码检查、类型检查、单元测试、端到端测试依次跑），确保全部通过；改动小时可以先跑 `npm run check` 和 `npm run test:unit`（几秒钟）；只想跑部分端到端测试时用 `node tests/e2e.mjs 组名片段`（先 `npm run build`）；涉及界面和交互改动时建议加跑 Bombadil 属性模糊测试（见 `bombadil/spec.ts`，改完 `spec.ts` 用 `npx tsc -p .` 校验类型）。新功能请尽量补充测试：不依赖界面的计算（复习算法、数据合并、结构检查等）写单元测试（`tests/unit/`，用 `load.mjs` 把要测的源文件按拼接顺序放进独立的 vm 上下文，缺的依赖传假对象），界面和流程写端到端测试（`tests/e2e.mjs`）
4. 提交 Pull Request，说明改了什么、为什么改；界面改动请附截图

## 代码约定

- 源码是不经编译的原生 JavaScript，`src/js/` 下的文件按文件名顺序拼接成一个脚本（顺序见 `scripts/sources.mjs`），新模块按编号插入合适的位置
- 所有文件共享同一个全局作用域：顶层的函数 / 变量名不能和其他文件重名，重名时构建直接失败
- `npm run lint` 检查拼接后的脚本：未定义的名字、没用到的变量和函数、重复的键等。用不到的代码直接删掉，不要留着
- `npm run typecheck` 用 TypeScript 检查同一份脚本（不开 strict）。存下来的数据（学习数据、设置、复习状态、笔记）和平台接口的结构写在 `src/types/`：新增或改动字段时先改那里；改了已有字段的含义要在 `migrateState` 里写迁移。页面元素（`$()`、事件目标）按宽松类型处理，不用标注
- 核心代码不要直接调用 `window.Capacitor` 或其他平台接口，统一通过 `Platform`（见 `src/platform/common.js` 开头的接口说明）
- 界面文字使用简体中文，简洁直接；能用图标、数字、进度、颜色表达的不写说明文字（见 [界面原则](docs/architecture.md#界面原则能用图表达的不写字)）
- 课程内容和 AI 提示同样「图优先」：结构、过程、状态变化用内置作图画出来（见 [作图](docs/content-format.md#作图)）
- 动效要尊重系统的「减弱动态效果」设置和设置页里的「界面动效」开关（使用 `Motion.anim` 等封装）
- 不引入需要打包器的依赖；第三方库放在 `www/vendor/`，由 `scripts/build.mjs` 从 `node_modules` 复制
- 拼进 HTML 的文字用 `esc()` 转义；外部进来的数据（课程包、备份、旧版本留下的文档）在入口用 `safeId()` 和 `src/js/006-docs.js` 的 `docProblem` 检查结构，新增文档类型或带 id 的字段时一并补上
- 页面带内容安全策略（`scripts/build.mjs` 里的 `CSP`）：不能写内联脚本、`onclick=` 之类的属性或 `eval`；要从新的域名加载样式、字体或脚本时先改策略

## 贡献课程内容

示例课程之外的课程内容欢迎以单独仓库或课程包的形式发布。如果要向本仓库提交课程，请确保内容为原创或有明确的开源授权，并在 Pull Request 中说明来源与授权。

## 许可

提交到本仓库的代码按 [MIT 许可证](LICENSE) 授权。
