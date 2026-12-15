# apps/ipad — iPad 应用壳（P0 原型）

把 PI-Desktop 改造成 iPad 应用的原生壳。设计方案见产品文档仓库的 `docs/ipad-port-design.md`。

目前是 P0 技术验证阶段的原型，包含三部分：

| 部分 | 作用 | 代码 |
|---|---|---|
| 界面 | 在 WKWebView 里加载 PI-Desktop 的 React 界面，通过 `pi-app://` 自定义协议提供静态文件 | `KaoyanMath/WebShell.swift` |
| Rust host-core | 链接 `crates/host-core-ffi` 静态库，在应用进程内启动 host-core，监听本机端口 | `KaoyanMath/HostCoreProbe.swift` |
| 内嵌 Node | 用 nodejs-mobile 运行 `nodejs-project/` 里的脚本 | `KaoyanMath/NodeRunner.swift` |

右下角"诊断"按钮显示 host-core 与内嵌 Node 的探针结果。

**P0 的限制**：界面目前连接的是 Mac 上开发版 PI-Desktop 提供的 WebSocket 桥，还没有连到应用内部的 host-core 和 Node；把三者在 iPad 内连起来是 P1 的工作。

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

3. 打包内嵌 Node 的探针和 agent-runtime：

```bash
pnpm --filter "@pi-desktop/agent-runtime^..." build && pnpm --filter @pi-desktop/agent-runtime bundle && (cd packages/agent-runtime && ../../node_modules/.bin/esbuild ../../apps/ipad/node-probe/entry.mjs ../../apps/ipad/node-probe/agent.mjs --bundle --splitting --format=esm --platform=node --target=node24 --outdir=../../apps/ipad/KaoyanMath/nodejs-project --out-extension:.js=.mjs --banner:js="import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);") && rm -rf apps/ipad/KaoyanMath/nodejs-project/sidecar && cp -R packages/agent-runtime/dist-bundle apps/ipad/KaoyanMath/nodejs-project/sidecar
```

4. 生成 Xcode 工程，然后在 Xcode 里选 iPad 模拟器运行 `KaoyanMath`。Rust 静态库由工程的构建前脚本自动编译。

```bash
(cd apps/ipad && xcodegen generate) && open apps/ipad/KaoyanMath.xcodeproj
```

## 运行时需要的 Mac 端服务

模拟器和 Mac 共用 `127.0.0.1`，以下两个服务在 Mac 上运行即可被模拟器访问。

**开发桥**：用独立的数据目录启动开发版 PI-Desktop，并打开桥（默认端口 18766，可在应用启动参数里用 `-bridgeUrl` 修改）：

```bash
PI_DESKTOP_DATA_DIR=/tmp/pi-ipad-dev PI_DESKTOP_DEV_WEB_BRIDGE_PORT=18766 PI_DESKTOP_DEV_WEB_BRIDGE_LOG=/tmp/pi-ipad-dev-bridge.json pnpm dev
```

桥只在设置了 `PI_DESKTOP_DEV_WEB_BRIDGE_PORT` 时开启，只监听本机，没有身份验证，不要在别人能登录的机器上打开。`PI_DESKTOP_DEV_WEB_BRIDGE_LOG` 会记录界面用到了哪些通道、是否成功。

**模拟模型服务**（可选）：不想用真实模型密钥时，启动一个 OpenAI 兼容的本机模拟服务，在界面里添加"自定义端点" `http://127.0.0.1:18765/v1`，密钥随便填：

```bash
node apps/ipad/node-probe/mock-openai.mjs 18765
```

内嵌 Node 的探针默认也连这个地址，可用启动参数 `-v2BaseUrl` 修改。

## 目录

```
project.yml            xcodegen 工程定义（KaoyanMath.xcodeproj 由它生成，不入库）
KaoyanMath/            Swift 源码与应用资源
  web/                 网页版界面（构建产物，不入库）
  nodejs-project/      内嵌 Node 运行的脚本（构建产物，不入库）
node-probe/            内嵌 Node 探针与模拟模型服务的源码
scripts/sync-web.sh    把网页版界面复制进应用
Vendor/                nodejs-mobile（下载，不入库）
```
