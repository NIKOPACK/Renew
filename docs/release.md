# 发布

## 版本号

- 版本号写在 `package.json` 的 `version`，显示在设置页底部
- Android 的 `versionName` / `versionCode` 可以用环境变量 `RENEW_VERSION_NAME` / `RENEW_VERSION_CODE` 传入，未设置时使用 `android/app/build.gradle` 中的默认值
- 发布时推送形如 `v0.2.0` 的标签，GitHub Actions 会自动构建并创建 Release

## 自动构建（GitHub Actions）

| 工作流 | 触发 | 内容 |
|---|---|---|
| `ci.yml` | 推送到 `main`、Pull Request | `check`（代码检查 + 类型检查 + 单元测试 + 构建 `www/`）通过后，并行跑 `e2e`（Playwright 端到端测试，上传截图）与 `android`（构建 Android 调试包上传）；PR 新提交自动取消旧任务，`main` 保留每次运行 |
| `release.yml` | 推送 `v*` 标签 | 全量测试（`npm test`）→ 同步并构建 Android 安装包 → 创建 GitHub Release 并附上安装包 |

### Android 签名

不配置签名时，Release 附带的是调试签名的安装包（可以安装，但不能上架应用商店，也不能覆盖安装其他签名的版本）。

配置正式签名：

1. 生成上传密钥（只需一次，**务必备份，丢失后无法更新已发布的 App**）：
   ```bash
   keytool -genkeypair -v -keystore renew-release.jks -alias renew -keyalg RSA -keysize 4096 -validity 10000
   ```
2. 在仓库 Settings → Secrets and variables → Actions 中添加：
   - `ANDROID_KEYSTORE_BASE64`：`base64 -w0 renew-release.jks` 的输出
   - `ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`
3. 之后的 Release 会附带正式签名的 APK 和 AAB（用于 Google Play）

本地签名构建：设置 `RENEW_KEYSTORE`（密钥文件路径）、`RENEW_KEYSTORE_PASSWORD`、`RENEW_KEY_ALIAS`、`RENEW_KEY_PASSWORD` 后运行 `cd android && ./gradlew assembleRelease bundleRelease`。

## iOS

需要 macOS、Xcode 和 Apple 开发者账号：

```bash
npm run ios
```

在 Xcode 中选择开发者团队，运行到真机或 Archive 后上传 TestFlight。

## 发布前检查

- [ ] `npm test` 全部通过（可选加跑 Bombadil 网页版属性测试），并在真机上走一遍：首页学习流、复习、课程资料导入、AI 对话（含回复里的图）、点开图双指缩放、写笔记、提醒、导出备份
- [ ] 更新 `package.json` 版本号与更新说明（如修改了 `docs/privacy.md` 或 `docs/terms.md`，同步更新顶部「更新日期」以触发 App 内再次同意）
- [ ] 图标、启动图和界面内品牌标志已由 `python3 scripts/make_icons.py` 从 `resources/icon-symbol.png` 生成；更换图标时替换源图后重新运行
- [ ] 应用商店：核对 iOS `PrivacyInfo.xcprivacy` 与 `Info.plist`、隐私政策（温新不收集数据；AI 请求直接发往用户选择的服务商）、数据安全问卷
- [ ] 国内应用商店：ICP 备案、软件著作权等材料
