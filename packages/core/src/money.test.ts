import { describe, expect, it } from "vitest";
import { formatZec, formatZecTrimmed, parseZec, parseZatoshis, ZATOSHIS_PER_ZEC } from "./money.js";

describe("money", () => {
  it("parses whole and fractional ZEC", () => {
    expect(parseZec("1")).toBe(100_000_000n);
    expect(parseZec("0.00000001")).toBe(1n);
    expect(parseZec("12.34567890")).toBe(1_234_567_890n);
  });

  it("rejects invalid amounts", () => {
    expect(() => parseZec("1.123456789")).toThrow(RangeError);
    expect(() => parseZec("-1")).toThrow(RangeError);
    expect(() => parseZec("abc")).toThrow(RangeError);
    expect(() => parseZatoshis(-1n)).toThrow(RangeError);
  });

  it("formats without losing a zatoshi", () => {
    expect(formatZec(parseZec("1.5"))).toBe("1.50000000");
    expect(formatZecTrimmed(parseZec("1.50000000"))).toBe("1.5");
    expect(formatZecTrimmed(parseZec("1"))).toBe("1");
    expect(formatZecTrimmed(parseZec("0.00000001"))).toBe("0.00000001");
  });

  it("keeps the unit fixed", () => {
    expect(ZATOSHIS_PER_ZEC).toBe(100_000_000n);
  });
});
