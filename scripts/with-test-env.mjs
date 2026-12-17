#!/usr/bin/env node
// 用固定的测试环境运行一条命令：`node scripts/with-test-env.mjs <命令> [参数...]`。
//
// 让本机跑出的结果和 CI（ubuntu-latest）一致：
// - TMPDIR 换成真实路径。macOS 的临时目录在 /var 下，而 /var 是指向
//   /private/var 的软链接；host-core 和桌面端的路径边界检查会把软链接下的
//   路径判为工作区外或拒绝，导致依赖临时目录的测试在本机失败。
// - TZ 固定为 UTC。部分渲染测试按日期断言，CI 默认就是 UTC。
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("用法：node scripts/with-test-env.mjs <命令> [参数...]");
  process.exit(2);
}

const env = { ...process.env, TZ: "UTC" };
if (process.platform !== "win32") env.TMPDIR = realpathSync(tmpdir());

const child = spawn(command === "node" ? process.execPath : command, args, {
  env,
  stdio: "inherit",
  shell: process.platform === "win32" && command !== "node",
});
child.on("error", (error) => {
  console.error(`无法启动 ${command}：${error.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
