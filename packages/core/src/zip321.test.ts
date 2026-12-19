import { describe, expect, it } from "vitest";
import { parseZec } from "./money.js";
import { base64url, buildZip321, buildZip321Text } from "./zip321.js";

describe("zip321", () => {
  it("encodes base64url without padding", () => {
    expect(base64url(new TextEncoder().encode("a"))).toBe("YQ");
    expect(base64url(new TextEncoder().encode("ab"))).toBe("YWI");
    expect(base64url(new TextEncoder().encode("hello"))).toBe("aGVsbG8");
  });

  it("builds a single-payment URI", () => {
    const uri = buildZip321({
      address: "utest1vault",
      amountZat: parseZec("0.00125"),
      memo: { version: 1, quoteHeight: 412, replyAddress: "utest1reply", message: "hi" }
    });
    expect(uri.startsWith("zcash:utest1vault?amount=0.00125000&memo=")).toBe(true);
    expect(uri.endsWith("&message=ZUG%20attempt")).toBe(true);
    const memoPart = uri.split("&memo=")[1]?.split("&message=")[0] ?? "";
    expect(memoPart).not.toContain("=");
  });

  it("builds a funding URI from plain memo text", () => {
    const uri = buildZip321Text({
      address: "u1vault",
      amountZat: parseZec("0.02"),
      memoText: "fund|abc123",
      label: "ZUG funding"
    });
    expect(uri.startsWith("zcash:u1vault?amount=0.02000000&memo=")).toBe(true);
    expect(uri.endsWith("&message=ZUG%20funding")).toBe(true);
  });

  it("rejects empty and oversized plain memos", () => {
    expect(() =>
      buildZip321Text({
        address: "u1vault",
        amountZat: parseZec("0.02"),
        memoText: ""
      })
    ).toThrow(RangeError);
    expect(() =>
      buildZip321Text({
        address: "u1vault",
        amountZat: parseZec("0.02"),
        memoText: "a".repeat(513)
      })
    ).toThrow(RangeError);
  });
});
