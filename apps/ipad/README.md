# apps/ipad — iPad 应用

把 PI-Desktop 改造成 iPad 应用。设计方案见产品文档仓库的 `docs/ipad-port-design.md`。

目前完成了 P1：应用在 iPad 内部独立运行，不需要 Mac。界面、内嵌 Node、Rust host-core 都在应用进程里：

| 部分 | 作用 | 代码 |
|---|---|---|
| Swift 壳 | 生成两枚随机令牌，启动 host-core 和内嵌 Node，再用 WKWebView 加载界面 | `KaoyanMath/KaoyanMathApp.swift`、`KaoyanMath/MobileHost.swift` |
| 界面 | PI-Desktop 的 React 界面，通过 `pi-app://` 自定义协议提供静态文件，经 WebSocket 桥连本机 | `KaoyanMath/WebShell.swift` |
| 内嵌 Node | nodejs-mobile（Node 24）原样运行 PI-Desktop 桌面版主进程的构建产物 | `KaoyanMath/NodeRunner.swift`、`mobile-host/` |
| Rust host-core | `crates/host-core-ffi` 静态库，在应用进程内监听本机端口，连接时先校验令牌 | `crates/host-core-ffi` |

`mobile-host/` 里是让桌面主进程在 iPad 上跑起来的部分：

- `electron-shim.mjs`：Electron 替身。主进程用到 Electron 的地方由它接住，没专门实现的接口返回空的假对象。
- `updater-shim.mjs`：`electron-updater` 的替身。
- `mobile-main.mjs`：内嵌 Node 的入口。设置别名，把主进程启动 host-core 的子进程改成连应用内的本机端口，把 agent-runtime 改成工作线程，其他子进程一律拒绝，然后加载主进程。
- `smoke.mjs`：测试脚本，经桥走一遍"添加服务 → 建会话 → 发消息 → 读回会话"。

调试版右上角的听诊器按钮显示端口、数据目录和最近的日志。

## 「上岸」第一版（M1：圈了能问）

iPad 上打开应用看到的是「上岸」的书架和讲义页，不再是 PI-Desktop 的聊天界面（设置面板沿用）。需求以产品文档 `product-form.md` 的“第一版只做这些”为准，界面见 `ui-design.md` 和 `design/prototype.html`。

| 部分 | 作用 | 代码 |
|---|---|---|
| 入口 | 在 iPad 壳里（或网页地址带 `?surface=study`）用「上岸」界面代替桌面聊天界面 | `apps/desktop/src/features/study/study-shell.ts`、`features/app/AppShell.tsx` |
| 书架 | 最近看过的讲义、导入 PDF、长按删除（讲义和对话一起删） | `features/study/StudyApp.tsx`、`Bookshelf.tsx` |
| 讲义页 | 左边 pdf.js 竖向滚动显示讲义，笔直接圈、手指先点“圈”；右边和老师对话 | `features/study/ReaderScreen.tsx`、`PdfPane.tsx`、`ChatPane.tsx`、`pdf.ts` |
| 老师 | 一个只读模式 `kaoyan-tutor` 写系统提示；一份讲义对应一个会话 | `features/study/tutor.ts`、`tutor-messages.ts`、`useTutorChat.ts` |
| 讲义存储 | 主进程把 PDF 和书架列表存在数据目录的 `study/` 下，界面经 `pi-desktop/study/*` 通道读写 | `apps/desktop/electron/main/study-library.ts`、`ipc/study-ipc.ts` |

提问时发给模型的内容：学生的话前面加一段 `<study-context>` 材料说明（第几页、圈中和整页从 PDF 抽出的文字），附上圈出部分和整页的图片。模型在设置里标了支持图片才会真的收到图片；不支持时（例如 DeepSeek）只靠抽出的文字。

网页桥原来只能传 JSON，导入和读取 PDF 要传字节，所以桥两端加了二进制编码（`packages/shared/src/web-bridge-codec.ts`）。

## 活的图

老师讲到有实在几何对象的题时，在回答里放一张能动手的图：平面图拖线、拖点、调滑块，立体图用手指转，也能拖老师放开的点。需求见产品文档 `product-form.md`，验收题见 `figure-syllabus.md`。

老师不写代码，只在回答末尾写一段图的说明（`figure` 代码块，JSON），应用自己计算、自己画，没有新增绘图库。老师写错个别东西时跳过那一样；整张都画不出来时，对话里写一句“这张图没画出来，我先用文字讲。”，并自动请老师改用文字讲这一步。

| 部分 | 作用 | 代码（`apps/desktop/src/features/study/`） |
|---|---|---|
| 讲法 | 什么时候画、图的说明怎么写，拼在老师的系统提示后面；提示总长不能超过 16 KB | `tutor-figure-prompt.ts` |
| 读说明 | 容错读 JSON、算式求值、把每样东西变成可计算的模型 | `figure/loose-json.ts`、`expr.ts`、`compiler.ts`、`compile-plane.ts`、`compile-space.ts`、`spec.ts` |
| 跟着动 | 学生拖的点要带着切线、切平面、法向量和方程一起动；老师写死了就改成跟着走。“看 A”这类按钮核对过才放，到不了的去掉 | `figure/follow.ts` |
| 画 | 平面图、立体图（曲面网格、遮挡、虚线）、标签避让，画到画布 | `figure/plane.ts`、`space.ts`、`mesh.ts`、`raster.ts`、`labels.ts`、`paint.ts` |
| 动手 | 拖动、吸附、读数、复位、放大盖住讲义 | `figure/drag.ts`、`readouts.ts`、`FigureView.tsx`、`FigureCard.tsx` |
| 记住位置 | 图停在哪跟着讲义存，存在数据目录的 `study/` 下，删讲义时一起删 | `figure/figure-store.ts`、`electron/main/study-figures.ts` |

学生动过图再提问，会把图现在的样子（调到几、读数、从哪个角度看）写进 `<study-context>`，输入框上显示“带图”，可以去掉。

## 准备

需要 Xcode、pnpm、Rust 的 iOS 编译目标和 xcodegen：

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
```

```bash
brew install xcodegen
```

下载 nodejs-mobile iOS 版（digidem 分支，Node 24）到 `Vendor/`：

```bash
mkdir -p apps/ipad/Vendor/nodejs-mobile-24.20.0-0 && cd apps/ipad/Vendor/nodejs-mobile-24.20.0-0 && gh release download v24.20.0-0 -R digidem/nodejs-mobile -p 'nodejs-mobile-ios-24.20.0-0.zip' && unzip -q nodejs-mobile-ios-24.20.0-0.zip && rm nodejs-mobile-ios-24.20.0-0.zip
```

## 构建

以下命令都在仓库根目录运行。

1. 安装依赖并构建工作区包：

```bash
pnpm install && pnpm --filter "@pi-desktop/desktop^..." build
```

2. 构建网页版界面并复制进应用：

```bash
(cd apps/desktop && pnpm exec vite build --config vite.web.config.ts) && apps/ipad/scripts/sync-web.sh
```

上面是正式版的网页包。要在模拟器里用调试工具（讲义页的“笔 / 手指”开关），改用调试网页包：

```bash
(cd apps/desktop && pnpm exec vite build --config vite.web.config.ts --mode debug) && apps/ipad/scripts/sync-web.sh
```

3. 构建桌面主进程和 agent-runtime 打包产物，组装内嵌 Node 运行的目录：

```bash
(cd apps/desktop && pnpm exec electron-vite build) && pnpm --filter @pi-desktop/agent-runtime bundle && apps/ipad/scripts/sync-node.sh
```

4. 生成 Xcode 工程，然后在 Xcode 里选 iPad 模拟器运行 `KaoyanMath`。Rust 静态库由工程的构建前脚本自动编译。

```bash
(cd apps/ipad && xcodegen generate) && open apps/ipad/KaoyanMath.xcodeproj
```

改了 `apps/desktop` 或 `mobile-host/` 之后，重跑对应的第 2、3 步再构建应用。

## 测试

**模拟模型服务**：不想用真实模型密钥时，在 Mac 上启动一个 OpenAI 兼容的模拟服务。模拟器和 Mac 共用 `127.0.0.1`，在应用里添加"自定义端点" `http://127.0.0.1:18765/v1`，密钥随便填：

```bash
node apps/ipad/node-probe/mock-openai.mjs 18765
```

**走一遍「上岸」**：把 PDF 复制到模拟器“文件”App 的“我的 iPad”，它在 Mac 上的位置是模拟器数据目录里 `group.com.apple.FileProvider.LocalStorage` 那个 AppGroup 下的 `File Provider Storage/`。然后在应用里导入、圈一处、点快捷问题、追问。用上面的模拟模型时，回答是固定的一段话。

**走一遍活的图**：不想用真实模型时，启动会画图的模拟老师，在应用里把模型指向 `http://127.0.0.1:18765/v1`。问“第 1 题”到“第 9 题”返回对应的样例图，“图不对”返回重画的图，“坏图”返回画不出来的图；带着图追问时，它把收到的图的状态念回来：

```bash
node apps/ipad/node-probe/mock-figures.mjs 18765
```

真实模型画得对不对，只能人看：模型每次写的都不一样，图和文字都可能有数学错误。

**笔的那条路（调试开关）**：模拟器里没有 Apple Pencil。用调试网页包加 Xcode 的 Debug 构建时，讲义页左上角有“调试 · 笔 / 手指”开关。切到“笔”，手指或鼠标在讲义上一拖就直接圈，不用先点“圈”按钮；切回“手指”，拖动是滑讲义。只模拟笔和手指的分流，压感、倾斜、防误触都不模拟。

正式版不带这个开关，靠构建时的两道门保证，缺一道就不出现：
- 网页包：只有加了 `--mode debug` 才编进去，正式构建里这段代码被整个删掉。
- iPad 外壳：只有 Swift 的 Debug 构建（`#if DEBUG`）才在页面地址上带 `debugTools=1`。

**冒烟测试**：调试版会把桥的地址（含令牌）写到应用沙盒的 `Library/Application Support/logs/bridge-url.txt`，Mac 上的脚本读它就能连上模拟器里的应用：

```bash
node apps/ipad/mobile-host/smoke.mjs "$(cat "$(xcrun simctl get_app_container booted dev.kaoyanmath.app data)/Library/Application Support/logs/bridge-url.txt")" http://127.0.0.1:18765/v1
```

加 `--reuse` 只列出已有会话和服务，用来检查重启后数据还在。

**通道统计**：调试版把界面调用每个通道的成功、失败次数和最后一条错误写到同目录的 `bridge-usage.json`，用来找主进程在 iPad 上答不了的通道。

**Electron 替身覆盖情况**：在 Mac 上运行 `mobile-main.mjs` 时设置 `PI_MOBILE_STUB_REPORT=<文件路径>`，会记录主进程实际碰到了哪些假接口。环境变量的完整列表见 `mobile-main.mjs` 文件头。

**连 Mac 上的 PI-Desktop**（P0 时的做法，仍可用）：用启动参数 `-bridgeUrl ws://127.0.0.1:<端口>` 让界面改连 Mac 上开发版 PI-Desktop 的桥，这时应用不启动内嵌的 host-core 和 Node：

```bash
PI_DESKTOP_DATA_DIR=/tmp/pi-ipad-dev PI_DESKTOP_DEV_WEB_BRIDGE_PORT=18766 pnpm dev
```

桥只在设置了 `PI_DESKTOP_DEV_WEB_BRIDGE_PORT` 时开启，只监听本机；设置了 `PI_DESKTOP_DEV_WEB_BRIDGE_TOKEN` 时要求连接带上同样的令牌（iPad 应用内总是设置）。没设令牌时不要在别人能登录的机器上打开。

## 已知问题

- 每次安装或更新应用，iOS 沙盒路径会变，数据库里存的项目路径随之失效，侧边栏会多出一个同名的 workspace 项目。
- 依赖 Electron `utilityProcess` 的插件（如内置浏览器插件）初始化会超时；全局快捷键注册失败。不影响聊天。
- 只在模拟器上测过。

## 目录

```
project.yml            xcodegen 工程定义（KaoyanMath.xcodeproj 由它生成，不入库）
KaoyanMath/            Swift 源码与应用资源
  web/                 网页版界面（构建产物，不入库）
  nodejs-project/      内嵌 Node 运行的目录（sync-node.sh 组装，不入库）
mobile-host/           Electron 替身、内嵌 Node 入口、冒烟测试
node-probe/            模拟模型服务；entry.mjs、agent.mjs 是 P0 的探针，已不再加载
scripts/sync-web.sh    把网页版界面复制进应用
scripts/sync-node.sh   组装 nodejs-project
Vendor/                nodejs-mobile（下载，不入库）
```
