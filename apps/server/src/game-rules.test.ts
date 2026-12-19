import { describe, expect, it } from "vitest";
import { parseZatoshis } from "@zug/core";
import {
  configHashFor,
  evaluateGuess,
  fundingMemo,
  gameFeeAt,
  gameRulesRecord,
  minimumFeeZat,
  minimumFundingZat,
  newSalt,
  numberCommitment,
  parseFundingMemo,
  refundAmountFor,
  sha256Hex,
  validateGameRules
} from "./game-rules.js";

const mainnet = "mainnet" as const;
const range = { min: 1, max: 10, hints: true } as const;

describe("game rules", () => {
  it("sets fee floors for each template and pool mode", () => {
    expect(minimumFeeZat("guardian", true, mainnet)).toBe(30_000n);
    expect(minimumFeeZat("guardian", false, mainnet)).toBe(50_001n);
    expect(minimumFeeZat("number_guess", true, mainnet)).toBe(10_000n);
    expect(minimumFeeZat("number_guess", false, mainnet)).toBe(30_000n);
    expect(minimumFeeZat("number_guess", false, "testnet")).toBe(410_000n);
    expect(minimumFundingZat(mainnet)).toBe(100_000n);
  });

  it("computes a fixed refund that leaves the fee reserve untouched", () => {
    expect(refundAmountFor(30_000n, mainnet)).toBeNull();
    expect(refundAmountFor(130_000n, mainnet)).toBe(100_000n);
  });

  it("validates a guardian rules record", () => {
    const rules = gameRulesRecord(
      {
        template: "guardian",
        feeMode: "doubling",
        baseFeeZat: 71_000n,
        feeInterval: 10,
        poolGrows: true,
        prompt: "  Release when the player says please.  ",
        range: null,
        fundingTargetZat: 100_000n
      },
      mainnet
    );
    expect(rules.prompt).toBe("Release when the player says please.");
    expect(rules.range).toBeNull();
    expect(rules.minAttempts).toBe(0);
  });

  it("rejects a fee below the template floor", () => {
    expect(() =>
      validateGameRules(
        {
          template: "guardian",
          feeMode: "doubling",
          baseFeeZat: 29_999n,
          feeInterval: 10,
          poolGrows: true,
          prompt: "rules",
          range: null,
          fundingTargetZat: 100_000n
        },
        mainnet
      )
    ).toThrow(RangeError);
  });

  it("rejects bad number ranges and wrong prompt usage", () => {
    expect(() =>
      validateGameRules(
        {
          template: "number_guess",
          feeMode: "flat",
          baseFeeZat: 30_000n,
          feeInterval: 10,
          poolGrows: false,
          prompt: null,
          range: { min: 10, max: 10, hints: true },
          fundingTargetZat: 100_000n
        },
        mainnet
      )
    ).toThrow(RangeError);
    expect(() =>
      validateGameRules(
        {
          template: "guardian",
          feeMode: "flat",
          baseFeeZat: 30_000n,
          feeInterval: 10,
          poolGrows: true,
          prompt: "rules",
          range,
          fundingTargetZat: 100_000n
        },
        mainnet
      )
    ).toThrow(RangeError);
  });

  it("applies flat and doubling fee schedules", () => {
    const flat = gameRulesRecord(
      {
        template: "number_guess",
        feeMode: "flat",
        baseFeeZat: 30_000n,
        feeInterval: 2,
        poolGrows: false,
        prompt: null,
        range,
        fundingTargetZat: 100_000n
      },
      mainnet
    );
    expect(gameFeeAt(flat, 0)).toBe(30_000n);
    expect(gameFeeAt(flat, 100)).toBe(30_000n);
    const doubling = { ...flat, feeMode: "doubling" as const };
    expect(gameFeeAt(doubling, 0)).toBe(30_000n);
    expect(gameFeeAt(doubling, 2)).toBe(60_000n);
    expect(gameFeeAt(doubling, 4)).toBe(120_000n);
  });

  it("checks guesses with and without hints", () => {
    expect(evaluateGuess(range, 7, "5")).toEqual({ kind: "wrong", reply: "Higher." });
    expect(evaluateGuess(range, 7, "9")).toEqual({ kind: "wrong", reply: "Lower." });
    expect(evaluateGuess(range, 7, "7")).toEqual({ kind: "correct", reply: "Correct. The vault is yours." });
    expect(evaluateGuess({ ...range, hints: false }, 7, "5")).toEqual({ kind: "wrong", reply: "Not it." });
    expect(evaluateGuess(range, 7, "eleven").kind).toBe("invalid");
    expect(evaluateGuess(range, 7, "11").kind).toBe("invalid");
  });

  it("creates verifiable number commitments", () => {
    const salt = newSalt();
    const commitment = numberCommitment(range, 7, salt);
    expect(commitment).toBe(sha256Hex(`zug-number-v1|1|10|7|${salt}`));
    expect(commitment).toBe(numberCommitment(range, 7, salt));
    expect(commitment).not.toBe(numberCommitment(range, 8, salt));
    expect(commitment).not.toBe(numberCommitment(range, 7, `${salt}x`));
  });

  it("round trips funding memos and config hashes", () => {
    expect(fundingMemo("abc")).toBe("fund|abc");
    expect(parseFundingMemo("fund|abc")).toBe("abc");
    expect(parseFundingMemo("zug|1|x")).toBeNull();
    const rules = gameRulesRecord(
      {
        template: "number_guess",
        feeMode: "flat",
        baseFeeZat: 30_000n,
        feeInterval: 10,
        poolGrows: false,
        prompt: null,
        range,
        fundingTargetZat: 100_000n
      },
      mainnet
    );
    const first = configHashFor("Guess", "number_guess", rules, "commit");
    const second = configHashFor("Guess two", "number_guess", rules, "commit");
    expect(first).not.toBe(second);
    expect(configHashFor("Guess", "number_guess", rules, "commit")).toBe(first);
  });

  it("parses a serialized amount bound", () => {
    expect(parseZatoshis(30_000n)).toBe(30_000n);
  });
});
