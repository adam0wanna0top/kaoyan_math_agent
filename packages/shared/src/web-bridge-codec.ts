/**
 * iPad 网页桥的二进制编码。
 *
 * 网页桥用 JSON 文本帧传 IPC 调用和结果，而 JSON 放不下二进制：
 * `ArrayBuffer` 会变成 `{}`，Node 的 `Buffer` 会变成一长串数字数组。
 * 这里把二进制值换成 `{ "$piBinary": "<base64>" }`，两端用
 * `JSON.stringify` 的 replacer 和 `JSON.parse` 的 reviver 处理，
 * 普通值原样经过。
 *
 * 渲染进程收到的二进制是 `Uint8Array`，主进程收到的是 `Buffer`
 * （也是 `Uint8Array`），两边已有的 `bytesOf` 之类检查都能直接接受。
 */

export const WEB_BRIDGE_BINARY_KEY = "$piBinary";

export type WebBridgeBinaryCodec = {
  toBase64: (bytes: Uint8Array) => string;
  fromBase64: (base64: string) => Uint8Array;
};

function binaryView(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

/**
 * `JSON.stringify` 的 replacer。读 `this[key]` 拿原始值，因为 `Buffer`
 * 的 `toJSON` 在 replacer 之前已经把它换成了数字数组。
 */
export function webBridgeReplacer(codec: WebBridgeBinaryCodec) {
  return function replace(this: unknown, key: string, value: unknown): unknown {
    const holder = this as Record<string, unknown> | null;
    const raw = holder && typeof holder === "object" ? holder[key] : value;
    const bytes = binaryView(raw);
    return bytes ? { [WEB_BRIDGE_BINARY_KEY]: codec.toBase64(bytes) } : value;
  };
}

/** `JSON.parse` 的 reviver，把 `{ $piBinary }` 还原成字节。 */
export function webBridgeReviver(codec: WebBridgeBinaryCodec) {
  return (_key: string, value: unknown): unknown => {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).length === 1 &&
      typeof (value as Record<string, unknown>)[WEB_BRIDGE_BINARY_KEY] === "string"
    ) {
      return codec.fromBase64((value as Record<string, string>)[WEB_BRIDGE_BINARY_KEY]);
    }
    return value;
  };
}

/** 浏览器端的 base64 编解码（`btoa` / `atob`），分块避免参数过长。 */
export const browserBinaryCodec: WebBridgeBinaryCodec = {
  toBase64(bytes) {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  },
  fromBase64(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  },
};
