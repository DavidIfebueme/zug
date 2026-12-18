import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { parseZatoshis } from "@zug/core";
import {
  evaluatePayout,
  evaluateSplitPayout,
  validatePayoutConfig,
  type PayoutContext,
  type PayoutPolicyConfig
} from "./payout.js";

const config: PayoutPolicyConfig = {
  minSealedAttempts: 10,
  dustFloorZat: parseZatoshis(1_000n),
  delayMs: 600_000
};

interface Overrides {
  readonly phase?: PayoutContext["phase"];
  readonly now?: number;
  readonly season?: PayoutContext["season"];
  readonly attempt?: PayoutContext["attempt"];
  readonly noteReplyAddress?: string;
  readonly spendableZat?: PayoutContext["spendableZat"];
  readonly networkFeeZat?: PayoutContext["networkFeeZat"];
  readonly requestedAt?: number | null;
}

function context(overrides: Overrides = {}): PayoutContext {
  return {
    phase: overrides.phase ?? "request",
    now: overrides.now ?? 1_000_000,
    season: overrides.season ?? {
      status: "open",
      sealedAttempts: 10,
      hasPayout: false,
      hasPendingRequest: false
    },
    attempt: overrides.attempt ?? {
      id: "attempt-1",
      status: "sealed",
      replyAddress: "utest1reply"
    },
    noteReplyAddress: overrides.noteReplyAddress ?? "utest1reply",
    spendableZat: overrides.spendableZat ?? parseZatoshis(10_000_000n),
    networkFeeZat: overrides.networkFeeZat ?? parseZatoshis(100_000n),
    requestedAt: overrides.requestedAt ?? null
  };
}

describe("payout policy", () => {
  it("accepts a request and schedules the execution", () => {
    const decision = evaluatePayout(context(), config);
    expect(decision).toEqual({
      ok: true,
      amountZat: 9_899_000n,
      executeAfter: 1_600_000
    });
  });

  it("accepts an execute after the delay", () => {
    const decision = evaluatePayout(
      context({ phase: "execute", requestedAt: 1_000_000, now: 1_600_000 }),
      config
    );
    expect(decision).toEqual({
      ok: true,
      amountZat: 9_899_000n,
      executeAfter: 1_600_000
    });
  });

  it("rejects an execute before the delay", () => {
    const decision = evaluatePayout(
      context({ phase: "execute", requestedAt: 1_000_000, now: 1_599_999 }),
      config
    );
    expect(decision).toEqual({ ok: false, reason: "delay-not-elapsed" });
  });

  it("rejects an execute without a request", () => {
    const decision = evaluatePayout(context({ phase: "execute" }), config);
    expect(decision).toEqual({ ok: false, reason: "request-missing" });
  });

  it("rejects a paused or closed season", () => {
    const paused = context({
      season: { status: "paused", sealedAttempts: 10, hasPayout: false, hasPendingRequest: false }
    });
    const closed = context({
      season: { status: "closed", sealedAttempts: 10, hasPayout: false, hasPendingRequest: false }
    });
    expect(evaluatePayout(paused, config)).toEqual({ ok: false, reason: "season-not-open" });
    expect(evaluatePayout(closed, config)).toEqual({ ok: false, reason: "season-not-open" });
  });

  it("rejects an unsealed attempt", () => {
    const decision = evaluatePayout(
      context({ attempt: { id: "a", status: "pending", replyAddress: "utest1reply" } }),
      config
    );
    expect(decision).toEqual({ ok: false, reason: "attempt-not-sealed" });
  });

  it("rejects an address that does not match the note", () => {
    const decision = evaluatePayout(context({ noteReplyAddress: "utest1other" }), config);
    expect(decision).toEqual({ ok: false, reason: "address-mismatch" });
  });

  it("rejects a season that already paid", () => {
    const decision = evaluatePayout(
      context({
        season: { status: "open", sealedAttempts: 10, hasPayout: true, hasPendingRequest: false }
      }),
      config
    );
    expect(decision).toEqual({ ok: false, reason: "already-paid" });
  });

  it("rejects a second request but allows the pending execute", () => {
    const pending = context({
      season: { status: "open", sealedAttempts: 10, hasPayout: false, hasPendingRequest: true }
    });
    const executing = context({
      phase: "execute",
      requestedAt: 1_000_000,
      now: 1_600_000,
      season: { status: "open", sealedAttempts: 10, hasPayout: false, hasPendingRequest: true }
    });
    expect(evaluatePayout(pending, config)).toEqual({ ok: false, reason: "pending-request" });
    expect(evaluatePayout(executing, config).ok).toBe(true);
  });

  it("rejects before the minimum attempt count", () => {
    const decision = evaluatePayout(
      context({
        season: { status: "open", sealedAttempts: 9, hasPayout: false, hasPendingRequest: false }
      }),
      config
    );
    expect(decision).toEqual({ ok: false, reason: "not-enough-attempts" });
  });

  it("rejects when the amount is not positive", () => {
    const decision = evaluatePayout(
      context({ spendableZat: parseZatoshis(101_000n), networkFeeZat: parseZatoshis(100_000n) }),
      config
    );
    expect(decision).toEqual({ ok: false, reason: "amount-not-positive" });
  });

  it("always accounts for the whole spendable balance", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 2_000_000n, max: 1_000_000_000n }), (spendable) => {
        const decision = evaluatePayout(
          context({ spendableZat: parseZatoshis(spendable) }),
          config
        );
        if (!decision.ok) throw new Error(decision.reason);
        expect(decision.amountZat + parseZatoshis(100_000n) + config.dustFloorZat).toBe(spendable);
      })
    );
  });

  it("splits a fixed prize and the organizer remainder", () => {
    const decision = evaluateSplitPayout(context(), config, {
      poolGrows: false,
      fixedPrizeZat: parseZatoshis(4_000_000n)
    });
    expect(decision).toEqual({
      ok: true,
      winnerAmountZat: 4_000_000n,
      organizerAmountZat: 5_899_000n,
      executeAfter: 1_600_000
    });
  });

  it("rejects a fixed prize the vault cannot cover", () => {
    const decision = evaluateSplitPayout(context(), config, {
      poolGrows: false,
      fixedPrizeZat: parseZatoshis(9_900_000n)
    });
    expect(decision).toEqual({ ok: false, reason: "prize-not-funded" });
  });

  it("rejects an invalid config", () => {
    expect(() => {
      validatePayoutConfig({ ...config, delayMs: -1 });
    }).toThrow(RangeError);
    expect(() => {
      validatePayoutConfig({ ...config, minSealedAttempts: -1 });
    }).toThrow(RangeError);
  });
});
