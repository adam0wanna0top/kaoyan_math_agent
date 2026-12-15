// P0 / V2 entry: runs inside nodejs-mobile on iPad.
// argv: node entry.mjs <reportPath> <baseUrl> [apiKey]
const tEval = performance.now();
const [reportPath, baseUrl, apiKey] = process.argv.slice(2);
const fs = await import("node:fs");
const report = { stage: "started", node: process.version, versions: { v8: process.versions.v8, mobile: process.versions.mobile }, platform: `${process.platform}/${process.arch}`, events: [] };
const write = () => fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
const mem = () => { const m = process.memoryUsage(); return { rssMB: +(m.rss / 1048576).toFixed(1), heapUsedMB: +(m.heapUsed / 1048576).toFixed(1) }; };
process.on("uncaughtException", (e) => { report.stage = "crashed"; report.error = String(e?.stack ?? e); write(); });
write();
try {
  report.memAtStart = mem();
  // Node built-ins agent-runtime relies on in its core path.
  const { AsyncLocalStorage } = await import("node:async_hooks");
  const { createHash, randomUUID } = await import("node:crypto");
  const vm = await import("node:vm");
  const als = new AsyncLocalStorage();
  report.builtins = {
    asyncLocalStorage: await als.run(42, async () => { await null; return als.getStore() === 42; }),
    sha256: createHash("sha256").update("pi").digest("hex").slice(0, 12),
    randomUUID: randomUUID().length === 36,
    vmScript: (() => { try { new vm.Script("let x = 1"); return true; } catch (e) { return String(e); } })(),
    fetch: typeof fetch,
    wasm: typeof WebAssembly,
  };
  const tImport = performance.now();
  const lib = await import("./agent.mjs");
  report.importPiMs = Math.round(performance.now() - tImport);
  report.memAfterImport = mem();
  report.stage = "running agent";
  write();
  report.result = await lib.runAgent({ baseUrl, apiKey, onEvent: (e) => { report.events.push(e); write(); } });
  report.memAfterRun = mem();
  report.stage = "loading agent-runtime sidecar";
  write();
  report.sidecar = await probeSidecar(new URL("./sidecar/sidecar.js", import.meta.url).href);
  report.memAfterSidecar = mem();
  report.stage = "done";
} catch (e) {
  report.stage = "failed";
  report.error = String(e?.stack ?? e);
}
report.totalMs = Math.round(performance.now() - tEval);
write();

// Load the real PI-Desktop agent-runtime bundle in-process. It talks NDJSON
// JSON-RPC on stdin/stdout, so swap those for in-memory streams first.
async function probeSidecar(url) {
  const { PassThrough } = await import("node:stream");
  const input = new PassThrough();
  const out = [];
  const err = [];
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  Object.defineProperty(process, "stdin", { value: input, configurable: true });
  process.stdout.write = (chunk, ...rest) => { out.push(String(chunk)); return true; };
  process.stderr.write = (chunk, ...rest) => { err.push(String(chunk)); return true; };
  const t0 = performance.now();
  try {
    await import(url);
    const loadMs = Math.round(performance.now() - t0);
    input.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "sidecar.health", params: {} }) + "\n");
    const deadline = Date.now() + 5000;
    while (!out.some((l) => l.includes('"id":1')) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    return { loadMs, stdout: out.join("").slice(0, 600), stderr: err.join("").slice(0, 600) };
  } catch (e) {
    return { error: String(e?.stack ?? e), stderr: err.join("").slice(0, 600) };
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }
}
