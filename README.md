# 派序 veriday `v0.5.9`

<p align="left">
  <img src="./brand/logo/veriday-zh-horizontal-light.svg" alt="派序 veriday — 萌芽对勾矩阵" height="64" />
</p>

维瑞派（veripaic）生态个人效率应用——精简、本地优先（Local-first）、多主题轻手账风的个人日程、待办项目、交办跟进与周期管理工具，原生覆盖 **Windows 独立桌面端**、**macOS 独立桌面端（Apple Silicon & Intel）**、**Android 独立 APK（含 4×2 聚焦速记小部件）**、**iOS 原生 IPA** 与 **私有轻量云同步服务端**。

- **一键下载安装包（Releases）**：https://github.com/jefflujunwei/veriday/releases/latest
  - **Windows 安装版（推荐）**：下载 `veriday-v*-win-x64-setup.exe`，双击下一步完成安装（自动创建桌面与开始菜单快捷方式）。
  - **Windows 绿色便携版**：下载 `veriday-v*-win-x64-portable.exe`，免安装双击即用。
  - **macOS 安装版（Apple Silicon M 系列）**：下载 `veriday-v*-mac-arm64.dmg`，拖入「应用程序」；首次打开如遇未公证拦截，终端执行一次 `xattr -cr "/Applications/派序 veriday.app"` 即可永久放行。
  - **macOS 安装版（Intel 芯片）**：下载 `veriday-v*-mac-x64.dmg`，拖入「应用程序」使用。
  - **Android 手机版**：下载 `veriday-v*-android.apk` 传至手机直接点击安装（跨版本覆盖升级自动保留本地数据）。
  - **iOS 手机版（iPhone / iPad）**：下载 `veriday-v*-ios-unsigned.ipa`，通过 **SideStore / AltStore / Sideloadly / 爱思助手** 使用个人 Apple ID 自签安装（或在 Mac 上用 Xcode 打开 `apps/mobile/ios/App/App.xcworkspace` 直装）。

版本变更记录见 [CHANGELOG.md](./CHANGELOG.md)，统一需求术语表与整体规格书见 [docs/PRODUCT_SPEC_AND_GLOSSARY.md](./docs/PRODUCT_SPEC_AND_GLOSSARY.md)，全套矢量 Logo 资产位于 [brand/logo/](./brand/logo/)。

---

## 日常版本更新流程

每次迭代准备发新版本时，运行一条命令即可同步更新全部 workspace、前端界面版本号与 Android `versionCode` / `versionName`：

```powershell
npm run version:bump -- 0.5.10
git add -A
git commit -m "chore: release v0.5.10"
git tag v0.5.10
git push origin main --tags
```

推送 `v*` 标签后，GitHub Actions（`.github/workflows/release.yml`）会自动构建最新版本的 **Windows `.exe`**、**macOS `.dmg`（Apple Silicon + Intel）**、**Android `.apk`** 与 **iOS `.ipa`** 并发布到 GitHub Releases。

---

## 核心特性

- **Area → Project → Task 层级（Ultimate Brain 风格）**：每个事项单一归属一个领域（预置 `工作 / 生活 / 学习 / 健康 / 财务 / 家庭`，卡片底色直接按领域柔和着色），可按需挂靠阶段性项目；纯 `YYYY-MM-DD` 本地日期避免时区偏移。
- **日历 C 位卡片交互**：默认进入全宽卡片月历 / 周历，每张卡片直观展示标题、状态胶囊与领域底色；支持**双击空白日期**侧边抽屉（Side-Peek）无保存新建（留空关闭自动丢弃）、**双击卡片**编辑/完成、**右键卡片**秒改状态/领域/项目/优先级/删除、拖拽跨天改期，以及顶栏 **`无日期 (N)`** 收件箱。
- **交办跟进**：内置「交办中」状态与轻量「交办人」字段（自动补全），专设「交办跟进」视图按人聚合盯结果。
- **所见即所得 Markdown 描述（任务 & 项目）**：基于 TipTap 的 WYSIWYG Markdown 编辑器，粘贴 Markdown（标题、清单勾选框、表格、代码块、引用、链接）即刻所见即所得呈现，底层以标准 Markdown 自动保存并支持一键切回源码。
- **5 套精选配色主题 & 自动隐藏可拖拽侧栏**：内置「森系手账 / 暖陶赤霞 / 晴岚蓝瓷 / 深林夜读 / 星夜琥珀」5 套配色（外加跟随系统），复盘热力图同步联动；桌面端侧栏默认完全隐藏、鼠标靠左边缘平滑滑出（可图钉固定），9 个四字菜单项支持自由拖拽排序。
- **「待办项目」双模式整合视图**：单视图一键切换「按时间清单（时段分组/纯时间列表）」与「按项目层级（领域筛选 + 项目卡片展开直看具体任务与进度）」。
- **三合一周期引擎 + 单次例外**：
  - 固定公历周期：支持每天 / 法定工作日 / 每周几 / **按月 4 模式（固定日期、正数/倒数第 N 个工作日或休息日、第 N/最后一个星期几，可选遇休息日顺延/提前）** / 每年。
  - 弹性周期（完成后 N 天/周/月）与 **农历周期**（生日/传统节日，闰月与小月自动贴合）。
  - 单次实例支持独立拖拽改期、顺延或「仅删本次」而不影响前后其他周期；完成当期后原地保留为删除线。
- **日历与轻复盘**：月历内置农历、二十四节气、法定节假日「休 / 班」标示；复盘页自带近半年维瑞派四阶「光合绿」完成热力图。
- **双通道 Local-first 同步与离线防丢灾备**：离线秒开读写；桌面端内置零配置局域网同步主机（扫码/配对码直连），支持单文件 `v3` 完整备份包（内嵌全部图片与语音原文件）、桌面端定时自动备份至 OneDrive / iCloud / 坚果云同步盘并滚动清理旧档，以及手机端「旧电脑换新一键全量推送救回」。
- **外部机器人定时简报**：由私有服务端定时推送每日简报（逾期 / 今日 / 周期 / 交办待盯）到 **企业微信 / 飞书（支持签名校验）/ 通用 Webhook**。
- **双端专属效率能力**：
  - **Windows（Electron）**：本地 SQLite + 附件磁盘缓存、系统托盘驻留、全局快捷键（默认 `Alt+Shift+Space`）随时弹出速记浮窗。
  - **Android（Capacitor）**：本地缓存 + 原生手账风 **今日待办桌面小组件**（支持在手机桌面直接勾选并回写同步）。

---

## 仓库结构

```text
brand/logo       # 派序 veriday 萌芽对勾矩阵（Botanical Check-V）矢量 Logo 与主图资产
packages/core    # 共享 TypeScript 核心（农历、节假日、周期推演、LWW 合并、日报与热力图）
apps/server      # Node.js (node:sqlite) + Fastify 私有同步与定时推送服务端 + Dockerfile
apps/web         # React + Tailwind 森系植物手账风共享前端 UI
apps/desktop     # Windows Electron 桌面客户端（SQLite + 托盘 + 全局速记 + electron-builder）
apps/mobile      # Android Capacitor 工程 + 原生今日待办小组件
.github/workflows/build-android.yml  # GitHub Actions 云端自动构建 APK
.github/workflows/release.yml        # GitHub Release 自动产出 Windows .exe 与 Android .apk
```

---

## 快速上手

### 1. 本地预览与开发

```powershell
# 启动私有同步服务端（本地开发可开启 ALLOW_INSECURE_LOCAL=true 或设置 AUTH_SECRET）
$env:AUTH_SECRET="my-local-dev-token"
npm run dev:server

# 启动前端开发服务器（浏览器访问 http://localhost:5173）
npm run dev:web

# 运行全部单测与服务端集成测试
npm test
```

### 2. 运行与打包 Windows 桌面端（`.exe`）

> 提示：npm 11 默认跳过 `electron` 安装脚本。首次启动或打包桌面端前，需允许执行一次 Electron 二进制下载脚本：
> ```powershell
> node node_modules/electron/install.js
> ```

```powershell
# 先构建核心和前端，再启动 Electron 桌面端
npm run build:core
npm run build:web
npm run dev:desktop

# 一键产出 Windows NSIS 安装包与绿色便携版（输出到 apps/desktop/release/）
npm run package:win
```

### 3. 部署私有同步服务端（轻量云服务器）

在轻量云服务器上拉取仓库，进入 `apps/server`：

```bash
export AUTH_SECRET="替换为你生成的32位以上随机令牌"
docker compose up -d --build
```

建议前端套一层 Caddy / Nginx 提供 HTTPS（例如 `https://sync.yourdomain.com`），随后在客户端「设置 → 私有同步 & 机器人推送」填入地址和 `AUTH_SECRET` 即可双端自动同步，并可直接配置企业微信/飞书每日定时推送及一键发送测试简报。

### 4. 构建 Android APK（云端 / 本地双轨）

- **方式 A（推荐，免装本地 Android SDK）**：将仓库推送到你的 GitHub，进入 GitHub **Actions → Build Android APK** 或 Releases 页面下载最新 `veriday-v*-android.apk` / `veriday-android-debug-apk` 安装到手机即可。
- **方式 B（本机打包）**：本机安装 JDK 21 与 Android Command-line Tools，配置 `ANDROID_HOME` 后执行：
  ```powershell
  npm run build:core
  npm run build:web
  npm run sync --workspace=@daybook/mobile
  Push-Location apps/mobile/android
  .\gradlew.bat assembleDebug
  Pop-Location
  ```
  APK 位于 `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`。
