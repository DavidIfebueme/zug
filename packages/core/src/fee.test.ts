import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parseZatoshis } from "./money.js";
import { feeAt, type FeeConfig } from "./fee.js";

const config: FeeConfig = {
  baseZat: parseZatoshis(50_000_000n),
  interval: 250,
  timeStepZat: parseZatoshis(1_000_000n),
  timeStepMinutes: 60
};

describe("fee", () => {
  it("doubles every interval", () => {
    expect(feeAt(config, 0, 0)).toBe(50_000_000n);
    expect(feeAt(config, 249, 0)).toBe(50_000_000n);
    expect(feeAt(config, 250, 0)).toBe(100_000_000n);
    expect(feeAt(config, 500, 0)).toBe(200_000_000n);
  });

  it("keeps a flat fee when doubling is disabled", () => {
    expect(feeAt({ ...config, doubling: false }, 0, 0)).toBe(50_000_000n);
    expect(feeAt({ ...config, doubling: false }, 10_000, 0)).toBe(50_000_000n);
  });

  it("adds a time step", () => {
    expect(feeAt(config, 0, 59)).toBe(50_000_000n);
    expect(feeAt(config, 0, 60)).toBe(51_000_000n);
  });

  it("never decreases", () => {
    fc.assert(
      fc.property(fc.nat(20_000), fc.nat(20_000), (attempts, minutes) => {
        const current = feeAt(config, attempts, minutes);
        const later = feeAt(config, attempts + 1, minutes + 1);
        expect(later >= current).toBe(true);
      })
    );
  });

  it("rejects invalid config", () => {
    expect(() => feeAt({ ...config, interval: 0 }, 0, 0)).toThrow(RangeError);
    expect(() => feeAt(config, -1, 0)).toThrow(RangeError);
    expect(() => feeAt(config, 0, -1)).toThrow(RangeError);
  });
});
