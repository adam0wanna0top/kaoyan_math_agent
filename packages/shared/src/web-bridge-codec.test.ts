import { describe, expect, it } from "vitest";
import {
  browserBinaryCodec,
  WEB_BRIDGE_BINARY_KEY,
  type WebBridgeBinaryCodec,
  webBridgeReplacer,
  webBridgeReviver,
} from "./web-bridge-codec.js";

const nodeCodec: WebBridgeBinaryCodec = {
  toBase64: (bytes) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64"),
  fromBase64: (base64) => Buffer.from(base64, "base64"),
};

function roundTrip(value: unknown, send: WebBridgeBinaryCodec, receive: WebBridgeBinaryCodec): unknown {
  return JSON.parse(JSON.stringify(value, webBridgeReplacer(send)), webBridgeReviver(receive));
}

describe("web-bridge-codec", () => {
  it("网页发 ArrayBuffer，主进程收到同样的字节", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    const result = roundTrip({ data: bytes.buffer, name: "a.pdf" }, browserBinaryCodec, nodeCodec) as {
      data: Uint8Array;
      name: string;
    };
    expect(result.name).toBe("a.pdf");
    expect(Array.from(result.data)).toEqual([0, 1, 2, 250, 255]);
  });

  it("主进程回 Buffer 时不会变成数字数组", () => {
    const encoded = JSON.stringify({ data: Buffer.from([9, 8, 7]) }, webBridgeReplacer(nodeCodec));
    expect(JSON.parse(encoded).data).toEqual({ [WEB_BRIDGE_BINARY_KEY]: "CQgH" });
    const decoded = JSON.parse(encoded, webBridgeReviver(browserBinaryCodec)) as { data: Uint8Array };
    expect(decoded.data).toBeInstanceOf(Uint8Array);
    expect(Array.from(decoded.data)).toEqual([9, 8, 7]);
  });

  it("只编码视图覆盖的那一段", () => {
    const whole = new Uint8Array([1, 2, 3, 4, 5]);
    const result = roundTrip([whole.subarray(1, 3)], nodeCodec, nodeCodec) as Uint8Array[];
    expect(Array.from(result[0])).toEqual([2, 3]);
  });

  it("大块数据在浏览器端分块编码后还原一致", () => {
    const bytes = new Uint8Array(200_000).map((_, i) => (i * 31) % 256);
    const result = roundTrip({ data: bytes }, browserBinaryCodec, browserBinaryCodec) as { data: Uint8Array };
    expect(result.data.length).toBe(bytes.length);
    expect(result.data.every((value, i) => value === bytes[i])).toBe(true);
  });

  it("普通值和多键对象原样经过", () => {
    const value = { a: 1, b: [true, null, "x"], c: { [WEB_BRIDGE_BINARY_KEY]: "AA==", other: 1 } };
    expect(roundTrip(value, nodeCodec, nodeCodec)).toEqual(value);
  });
});
