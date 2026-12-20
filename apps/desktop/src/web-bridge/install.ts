/**
 * iPad port (P0 / V1): a `window.piDesktop` for renderers running outside
 * Electron. Same shape as the Electron preload (`electron/preload/index.ts`),
 * but every invoke and event travels over a WebSocket to a host that serves
 * the IPC contract — today the desktop app's dev web bridge, later the
 * embedded mobile host inside the iPad app.
 *
 * Loaded by `index.web.html` before `main.tsx`, so the bridge exists before
 * the renderer reads it.
 */
import { IPC, IPC_WHITELIST } from "@pi-desktop/shared/protocol";
import {
  browserBinaryCodec,
  webBridgeReplacer,
  webBridgeReviver,
} from "@pi-desktop/shared/web-bridge-codec";

// 二进制参数和结果（例如 PDF、图片）按 base64 过桥，见 web-bridge-codec。
const encodeFrame = webBridgeReplacer(browserBinaryCodec);
const decodeFrame = webBridgeReviver(browserBinaryCodec);

type Listener = (...args: unknown[]) => void;
type Pending = { resolve: (value: unknown) => void };

const params = new URLSearchParams(window.location.search);
const bridgeUrl = params.get("bridge") ?? "ws://127.0.0.1:18766";

let socket: WebSocket | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
const queue: string[] = [];
const listeners = new Map<string, Set<Listener>>();

function connect(): void {
  const ws = new WebSocket(bridgeUrl);
  socket = ws;
  ws.addEventListener("open", () => {
    while (queue.length > 0 && ws.readyState === WebSocket.OPEN) ws.send(queue.shift()!);
  });
  ws.addEventListener("message", (message) => {
    let frame: { type?: string; id?: number; result?: unknown; channel?: string; payload?: unknown };
    try {
      frame = JSON.parse(String(message.data), decodeFrame);
    } catch {
      return;
    }
    if (frame.type === "result" && typeof frame.id === "number") {
      pending.get(frame.id)?.resolve(frame.result);
      pending.delete(frame.id);
    } else if (frame.type === "event" && typeof frame.channel === "string") {
      for (const listener of listeners.get(frame.channel) ?? []) {
        try {
          listener(frame.payload);
        } catch (error) {
          console.error("[web-bridge] listener failed", frame.channel, error);
        }
      }
    }
  });
  ws.addEventListener("close", () => {
    // In-flight calls cannot complete on a new connection; fail them.
    for (const [id, call] of pending) {
      call.resolve({ ok: false, error: { code: "INTERNAL", message: "bridge disconnected" } });
      pending.delete(id);
    }
    setTimeout(connect, 1000);
  });
}

function send(frame: string): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(frame);
  else queue.push(frame);
}

function assertChannel(channel: string): void {
  if (!IPC_WHITELIST.has(channel)) throw new Error(`IPC channel not allowed: ${channel}`);
}

const api = {
  invoke: <T = unknown>(channel: string, ...args: unknown[]): Promise<T> => {
    assertChannel(channel);
    const id = nextId++;
    return new Promise<T>((resolve) => {
      pending.set(id, { resolve: resolve as (value: unknown) => void });
      send(JSON.stringify({ type: "invoke", id, channel, args }, encodeFrame));
    });
  },
  on: (channel: string, listener: Listener) => {
    assertChannel(channel);
    let set = listeners.get(channel);
    if (!set) listeners.set(channel, (set = new Set()));
    set.add(listener);
    return () => set!.delete(listener);
  },
  // Live voice hands the page an Electron MessagePort; not available here.
  onLiveVoicePort: () => () => {},
  channels: IPC,
  platform: "darwin" as NodeJS.Platform,
  /** iPad app: hide desktop-only affordances (see lib/touch-shell.ts). */
  touchShell: true,
  locale: navigator.language,
  startupAnimation: null,
  // There is no file system path for a picked file in a web view.
  getDroppedFilePath: (_file: File): string | null => null,
};

(window as unknown as { piDesktop: typeof api }).piDesktop = api;
connect();
