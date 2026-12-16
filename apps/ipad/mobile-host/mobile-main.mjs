// Entry point of the embedded Node host (nodejs-mobile on iPad; plain Node on
// the Mac for development). It runs PI-Desktop's own main process unchanged:
//
//   - `electron` resolves to electron-shim.mjs (headless stand-ins);
//   - host-core is not spawned: the app already started it in-process
//     (host-core-ffi), so "spawning" it opens an authenticated loopback
//     connection instead;
//   - the agent-runtime sidecar is not spawned: it runs in a worker thread
//     whose stdin/stdout carry the same NDJSON protocol;
//   - every other subprocess fails the way it would on iOS (no fork/exec).
//
// The renderer reaches this host through the web bridge
// (PI_DESKTOP_DEV_WEB_BRIDGE_PORT / _TOKEN), just as on the desktop dev path.
//
// Environment (set by the Swift shell, or by hand on the Mac):
//   PI_DESKTOP_DATA_DIR            data directory (host-core's, too)
//   PI_MOBILE_HOST_CORE_PORT       loopback port of the in-process host-core
//   PI_MOBILE_HOST_CORE_TOKEN      its connection token
//   PI_DESKTOP_DEV_WEB_BRIDGE_PORT port the renderer bridge listens on
//   PI_DESKTOP_DEV_WEB_BRIDGE_TOKEN token the renderer must present
//   PI_MOBILE_RESOURCES            stands in for Electron's resourcesPath
//   PI_MOBILE_MAIN_ENTRY           built Electron main (out/main/index.js)
//   PI_MOBILE_WORKSPACE            working directory and first project
//   PI_MOBILE_ALLOW_SPAWN=1        Mac only: let other subprocesses run
//   PI_MOBILE_STUB_REPORT          write the stubbed Electron APIs used here
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

const here = dirname(fileURLToPath(import.meta.url));
const env = process.env;

// On iPad stderr only reaches the Xcode console; keep a copy in a file the app
// can show (PI_MOBILE_LOG_FILE).
if (env.PI_MOBILE_LOG_FILE) {
  const { createWriteStream } = await import("node:fs");
  mkdirSync(dirname(env.PI_MOBILE_LOG_FILE), { recursive: true });
  const file = createWriteStream(env.PI_MOBILE_LOG_FILE, { flags: "w" });
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream);
    stream.write = (chunk, ...rest) => {
      file.write(chunk);
      return write(chunk, ...rest);
    };
  }
}
const log = (message, data) =>
  process.stderr.write(`[mobile-host] ${message}${data === undefined ? "" : " " + JSON.stringify(data)}\n`);

// ---- paths ------------------------------------------------------------------
const resources = resolve(env.PI_MOBILE_RESOURCES ?? join(here, "resources"));
process.resourcesPath = resources;
const hostMarker = join(resources, "bin", "pi-desktop-host-core");
mkdirSync(dirname(hostMarker), { recursive: true });
if (!existsSync(hostMarker)) writeFileSync(hostMarker, "host-core runs in-process (host-core-ffi)\n");
env.PI_DESKTOP_HOST_BIN = hostMarker;
const sidecarEntry = join(resources, "agent-runtime", "sidecar.js");
const mainEntry = resolve(env.PI_MOBILE_MAIN_ENTRY ?? join(here, "desktop-main", "index.js"));
if (env.PI_MOBILE_WORKSPACE) {
  mkdirSync(env.PI_MOBILE_WORKSPACE, { recursive: true });
  process.chdir(env.PI_MOBILE_WORKSPACE);
  // The shim reports an unpackaged app, so without a seed the desktop main
  // would open its own checkout root (three folders above its code) as the
  // first project; on iPad that lands on the app bundle's container.
  env.PI_DESKTOP_SEED_WORKSPACE ??= env.PI_MOBILE_WORKSPACE;
}

// ---- module aliases ---------------------------------------------------------
const aliases = {
  electron: pathToFileURL(join(here, "electron-shim.mjs")).href,
  "electron-updater": pathToFileURL(join(here, "updater-shim.mjs")).href,
  "original-fs": "node:fs",
};
registerHooks({
  resolve(specifier, context, next) {
    if (Object.hasOwn(aliases, specifier)) return { url: aliases[specifier], shortCircuit: true };
    return next(specifier, context);
  },
});

// ---- subprocess replacement -------------------------------------------------
let nextPid = 90000;

class FakeChild extends EventEmitter {
  constructor(label) {
    super();
    this.label = label;
    this.pid = nextPid++;
    this.exitCode = null;
    this.signalCode = null;
    this.killed = false;
  }
  finish(code, signal = null) {
    if (this.exitCode !== null || this.signalCode !== null) return;
    this.exitCode = signal ? null : code;
    this.signalCode = signal;
    this.emit("exit", this.exitCode, signal);
    this.emit("close", this.exitCode, signal);
  }
}

/** host-core: an authenticated connection to the in-process listener. */
function connectHostCore() {
  const port = Number(env.PI_MOBILE_HOST_CORE_PORT);
  const token = env.PI_MOBILE_HOST_CORE_TOKEN ?? "";
  const child = new FakeChild("host-core");
  const socket = net.connect({ host: "127.0.0.1", port });
  socket.setNoDelay(true);
  socket.write(`${token}\n`); // must be the first line; buffered until connected
  child.stdin = socket;
  child.stdout = socket;
  child.stderr = new PassThrough();
  let failed = false;
  socket.on("error", (error) => {
    failed = true;
    log("host-core connection error", { message: error.message });
    child.emit("error", error);
  });
  socket.on("close", () => {
    child.stderr.end();
    child.finish(failed ? 1 : 0);
  });
  child.kill = (signal = "SIGTERM") => {
    child.killed = true;
    socket.destroy();
    child.finish(null, signal);
    return true;
  };
  log("host-core connected over loopback", { port });
  return child;
}

/** agent-runtime: the sidecar bundle in a worker thread. */
function startSidecarWorker(childEnv) {
  const child = new FakeChild("agent-runtime");
  const worker = new Worker(sidecarEntry, {
    stdin: true,
    stdout: true,
    stderr: true,
    env: { ...(childEnv ?? env) },
    argv: [],
    execArgv: [],
  });
  child.stdin = worker.stdin;
  child.stdout = worker.stdout;
  child.stderr = worker.stderr;
  worker.on("error", (error) => {
    log("agent-runtime worker error", { message: String(error?.stack ?? error) });
    child.emit("error", error);
  });
  worker.on("exit", (code) => child.finish(child.killed ? null : code, child.killed ? "SIGTERM" : null));
  child.kill = (signal = "SIGTERM") => {
    child.killed = true;
    void worker.terminate();
    return true;
  };
  log("agent-runtime started in a worker thread");
  return child;
}

/** Any other subprocess: fail like iOS would, asynchronously, as spawn does. */
function unsupported(command) {
  const child = new FakeChild(command);
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => false;
  queueMicrotask(() => {
    const error = Object.assign(new Error(`spawn ${command} ENOSYS (no subprocesses on iPad)`), {
      code: "ENOSYS",
      errno: -78,
      syscall: `spawn ${command}`,
      path: command,
    });
    child.emit("error", error);
    child.stdout.end();
    child.stderr.end();
    child.finish(null);
  });
  return child;
}

const real = {
  spawn: childProcess.spawn,
  execFile: childProcess.execFile,
  exec: childProcess.exec,
  fork: childProcess.fork,
  spawnSync: childProcess.spawnSync,
  execFileSync: childProcess.execFileSync,
  execSync: childProcess.execSync,
};
const allowSpawn = env.PI_MOBILE_ALLOW_SPAWN === "1";

childProcess.spawn = function spawn(command, args = [], options = {}) {
  if (Array.isArray(args) && command === hostMarker) return connectHostCore();
  if (Array.isArray(args) && args.some((a) => a === sidecarEntry || (typeof a === "string" && a.endsWith("/agent-runtime/sidecar.js")))) {
    return startSidecarWorker(options?.env);
  }
  if (allowSpawn) return real.spawn.apply(this, arguments);
  log("blocked subprocess", { command });
  return unsupported(command);
};
if (!allowSpawn) {
  const refuse = (name) =>
    function (command) {
      const error = Object.assign(new Error(`${name} ${command} ENOSYS (no subprocesses on iPad)`), { code: "ENOSYS" });
      const callback = [...arguments].reverse().find((a) => typeof a === "function");
      if (name.endsWith("Sync")) throw error;
      if (callback) queueMicrotask(() => callback(error, "", ""));
      return unsupported(command);
    };
  childProcess.execFile = refuse("execFile");
  childProcess.exec = refuse("exec");
  childProcess.fork = refuse("fork");
  childProcess.spawnSync = refuse("spawnSync");
  childProcess.execFileSync = refuse("execFileSync");
  childProcess.execSync = refuse("execSync");
}
syncBuiltinESMExports();

// ---- diagnostics --------------------------------------------------------------
process.on("uncaughtException", (error) => log("uncaught exception", { error: String(error?.stack ?? error) }));
process.on("unhandledRejection", (error) => log("unhandled rejection", { error: String(error?.stack ?? error) }));
if (env.PI_MOBILE_STUB_REPORT) {
  const shim = await import(aliases.electron);
  const dump = () =>
    writeFileSync(
      env.PI_MOBILE_STUB_REPORT,
      JSON.stringify(Object.fromEntries([...shim.stubbedPaths].sort((a, b) => b[1] - a[1])), null, 1),
    );
  setInterval(dump, 5000).unref();
  process.on("exit", dump);
}

// ---- go -------------------------------------------------------------------------
const t0 = performance.now();
await import(pathToFileURL(mainEntry).href);
log("desktop main loaded", { ms: Math.round(performance.now() - t0), node: process.version });
