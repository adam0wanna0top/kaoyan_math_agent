/**
 * WebSocket bridge for the iPad port.
 *
 * Lets a renderer running outside Electron (the iPad app's WKWebView) reach
 * this process's IPC handlers: on the Mac for development, and inside the iPad
 * app where this main process runs headless in embedded Node. Off unless
 * `PI_DESKTOP_DEV_WEB_BRIDGE_PORT` is set; binds 127.0.0.1 only. When
 * `PI_DESKTOP_DEV_WEB_BRIDGE_TOKEN` is set (always, on iPad) a client must
 * connect with `?token=<token>`; without it there is no authentication, so
 * never enable the bridge on a machine others can log into.
 *
 * Wire format (JSON text frames):
 *   client → { type: "invoke", id, channel, args }
 *   server → { type: "result", id, result }        // result is Result<T>
 *   server → { type: "event", channel, payload }   // every sendToRenderer event
 *
 * It also records which channels the web renderer used and whether they
 * worked, to `PI_DESKTOP_DEV_WEB_BRIDGE_LOG` (JSON), as the P1 channel list.
 */
import { timingSafeEqual } from "node:crypto";
import { writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { err, ErrorCodes, type Result } from "@pi-desktop/shared";
import { IPC_WHITELIST } from "@pi-desktop/shared/protocol";
import {
  webBridgeReplacer,
  webBridgeReviver,
  type WebBridgeBinaryCodec,
} from "@pi-desktop/shared/web-bridge-codec";

// 二进制参数和结果按 base64 过桥（见 web-bridge-codec）；参数还原成 Buffer。
const nodeBinaryCodec: WebBridgeBinaryCodec = {
  toBase64: (bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64"),
  fromBase64: (base64) => Buffer.from(base64, "base64"),
};
const encodeFrame = webBridgeReplacer(nodeBinaryCodec);
const decodeFrame = webBridgeReviver(nodeBinaryCodec);

type Invoker = (channel: string, args: unknown[]) => Promise<Result<unknown>>;

let invoker: Invoker | null = null;
const clients = new Set<WebSocket>();
const usage = new Map<string, { ok: number; fail: number; lastError?: string }>();
const eventsSeen = new Map<string, number>();
let flushTimer: NodeJS.Timeout | null = null;

export function setDevWebBridgeInvoker(next: Invoker): void {
  invoker = next;
}

export function forwardToDevWebBridge(channel: string, payload: unknown): void {
  if (clients.size === 0) return;
  eventsSeen.set(channel, (eventsSeen.get(channel) ?? 0) + 1);
  let frame: string;
  try {
    frame = JSON.stringify({ type: "event", channel, payload }, encodeFrame);
  } catch {
    return;
  }
  for (const client of clients) {
    if (client.readyState === client.OPEN) client.send(frame);
  }
  scheduleFlush();
}

function scheduleFlush(): void {
  const path = process.env.PI_DESKTOP_DEV_WEB_BRIDGE_LOG;
  if (!path || flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    const invokes = Object.fromEntries([...usage.entries()].sort(([a], [b]) => a.localeCompare(b)));
    const events = Object.fromEntries([...eventsSeen.entries()].sort(([a], [b]) => a.localeCompare(b)));
    try {
      writeFileSync(path, JSON.stringify({ invokes, events }, null, 2));
    } catch {
      // Diagnostics only.
    }
  }, 500);
}

export function startDevWebBridge(log: (message: string) => void): void {
  const port = Number(process.env.PI_DESKTOP_DEV_WEB_BRIDGE_PORT);
  if (!Number.isInteger(port) || port <= 0) return;
  const token = process.env.PI_DESKTOP_DEV_WEB_BRIDGE_TOKEN ?? "";
  const server = new WebSocketServer({
    host: "127.0.0.1",
    port,
    verifyClient: ({ req }: { req: IncomingMessage }) => {
      if (!token) return true;
      const presented = new URL(req.url ?? "/", "ws://127.0.0.1").searchParams.get("token") ?? "";
      const a = Buffer.from(presented);
      const b = Buffer.from(token);
      return a.length === b.length && timingSafeEqual(a, b);
    },
  });
  server.on("listening", () => log(`web bridge listening on ws://127.0.0.1:${port}${token ? " (token required)" : ""}`));
  server.on("error", (error) => log(`web bridge error: ${String(error)}`));
  server.on("connection", (socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
    socket.on("message", async (raw) => {
      let message: { type?: string; id?: unknown; channel?: unknown; args?: unknown };
      try {
        message = JSON.parse(String(raw), decodeFrame);
      } catch {
        return;
      }
      if (message.type !== "invoke" || typeof message.channel !== "string") return;
      const channel = message.channel;
      const args = Array.isArray(message.args) ? message.args : [];
      let result: Result<unknown>;
      if (!IPC_WHITELIST.has(channel)) {
        result = err(ErrorCodes.NOT_FOUND, `IPC channel not allowed: ${channel}`);
      } else if (!invoker) {
        result = err(ErrorCodes.INTERNAL, "IPC handlers are not registered yet");
      } else {
        result = await invoker(channel, args);
      }
      const entry = usage.get(channel) ?? { ok: 0, fail: 0 };
      if (result.ok) entry.ok += 1;
      else {
        entry.fail += 1;
        entry.lastError = result.error.message.slice(0, 200);
      }
      usage.set(channel, entry);
      scheduleFlush();
      let frame: string;
      try {
        frame = JSON.stringify({ type: "result", id: message.id, result }, encodeFrame);
      } catch (error) {
        frame = JSON.stringify({
          type: "result",
          id: message.id,
          result: err(ErrorCodes.INTERNAL, `result is not JSON-serializable: ${String(error)}`),
        });
      }
      if (socket.readyState === socket.OPEN) socket.send(frame);
    });
  });
}
