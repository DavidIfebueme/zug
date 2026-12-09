import { describe, expect, it } from "vitest";
import {
  MEMO_MAX_BYTES,
  encodeMemo,
  memoMessageMaxBytes,
  parseMemo,
  type Memo
} from "./memo.js";

const reply = "utest1" + "q".repeat(100);

function memo(overrides: { quoteHeight?: number; replyAddress?: string; message?: string } = {}): Memo {
  return {
    version: 1,
    quoteHeight: overrides.quoteHeight ?? 412,
    replyAddress: overrides.replyAddress ?? reply,
    message: overrides.message ?? "hello"
  };
}

describe("memo", () => {
  it("round trips", () => {
    expect(parseMemo(encodeMemo(memo()))).toEqual(memo());
  });

  it("keeps pipes in the message", () => {
    const value = memo({ message: "a|b|c" });
    expect(parseMemo(encodeMemo(value)).message).toBe("a|b|c");
  });

  it("rejects an oversized memo", () => {
    expect(() => encodeMemo(memo({ message: "x".repeat(400) }))).toThrow(RangeError);
  });

  it("computes the message budget", () => {
    expect(memoMessageMaxBytes(reply)).toBe(280);
    expect(memoMessageMaxBytes("u1" + "q".repeat(239))).toBe(255);
  });

  it("rejects a wrong version", () => {
    expect(() => parseMemo(new TextEncoder().encode("zug|2|1|addr|hi"))).toThrow(RangeError);
  });

  it("rejects a memo over the limit", () => {
    expect(() => parseMemo(new Uint8Array(MEMO_MAX_BYTES + 1))).toThrow(RangeError);
  });

  it("rejects an empty message", () => {
    expect(() => encodeMemo(memo({ message: "" }))).toThrow(RangeError);
    expect(() => parseMemo(new TextEncoder().encode("zug|1|1|addr|"))).toThrow(RangeError);
  });
});
