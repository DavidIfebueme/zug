import { createHash, randomBytes, randomInt } from "node:crypto";
import { feeAt, parseZatoshis, type FeeConfig, type Zatoshis } from "@zug/core";
import type {
  GameRules,
  GameTemplate,
  NumberRange
} from "./game-types.js";

export const DUST_FLOOR_ZAT = parseZatoshis(10_000n);
export const FUNDING_PREFIX = "fund|";
const REPLY_OUTPUT_ZAT = parseZatoshis(1n);

export function networkFeeReserve(network: "mainnet" | "testnet"): Zatoshis {
  return parseZatoshis(network === "mainnet" ? 20_000n : 400_000n);
}

export function minimumFundingZat(network: "mainnet" | "testnet"): Zatoshis {
  return parseZatoshis(networkFeeReserve(network) + 80_000n);
}

export function minimumFeeZat(
  template: GameTemplate,
  poolGrows: boolean,
  network: "mainnet" | "testnet"
): Zatoshis {
  const reserve = networkFeeReserve(network);
  if (template === "guardian") {
    return poolGrows
      ? parseZatoshis(reserve + DUST_FLOOR_ZAT)
      : parseZatoshis(reserve + reserve + DUST_FLOOR_ZAT + REPLY_OUTPUT_ZAT);
  }
  return poolGrows
    ? parseZatoshis(10_000n)
    : parseZatoshis(reserve + DUST_FLOOR_ZAT);
}

export interface GameRulesInput {
  readonly template: GameTemplate;
  readonly feeMode: "flat" | "doubling";
  readonly baseFeeZat: bigint;
  readonly feeInterval: number;
  readonly poolGrows: boolean;
  readonly prompt: string | null;
  readonly range: NumberRange | null;
  readonly fundingTargetZat: bigint;
}

export function validateGameRules(
  input: GameRulesInput,
  network: "mainnet" | "testnet"
): { readonly prompt: string; readonly range: NumberRange | null } {
  if (input.baseFeeZat <= 0n) {
    throw new RangeError("Base fee must be a positive amount");
  }
  const minFee = minimumFeeZat(input.template, input.poolGrows, network);
  if (input.baseFeeZat < minFee) {
    throw new RangeError(`Base fee must be at least ${minFee.toString()} zats for this game`);
  }
  if (input.baseFeeZat > parseZatoshis(100_000_000n)) {
    throw new RangeError("Base fee is too high");
  }
  if (!Number.isSafeInteger(input.feeInterval) || input.feeInterval < 1 || input.feeInterval > 1000) {
    throw new RangeError("Fee interval must be between 1 and 1000 attempts");
  }
  if (input.fundingTargetZat <= 0n) {
    throw new RangeError("Prize must be a positive amount");
  }
  const minFunding = minimumFundingZat(network);
  if (input.fundingTargetZat < minFunding) {
    throw new RangeError(`Prize must be at least ${minFunding.toString()} zats`);
  }
  if (input.template === "guardian") {
    const prompt = input.prompt?.trim() ?? "";
    if (prompt.length === 0) throw new RangeError("Game instructions are required");
    if (prompt.length > 4000) throw new RangeError("Game instructions are limited to 4000 characters");
    if (input.range !== null) throw new RangeError("Number range is not used for this game type");
    return { prompt, range: null };
  }
  if (input.range === null) throw new RangeError("Number range is required");
  const { min, max, hints } = input.range;
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 1 || max <= min) {
    throw new RangeError("Number range must have whole numbers with min below max");
  }
  if (max > 10_000) throw new RangeError("Number range maximum is 10000");
  if (input.prompt !== null) throw new RangeError("Custom instructions are not used for this game type");
  return { prompt: "", range: { min, max, hints } };
}

export function gameRulesRecord(
  input: GameRulesInput,
  network: "mainnet" | "testnet"
): GameRules {
  const validated = validateGameRules(input, network);
  return {
    feeMode: input.feeMode,
    baseFeeZat: input.baseFeeZat.toString(),
    feeInterval: input.feeInterval,
    poolGrows: input.poolGrows,
    minAttempts: 0,
    graceBlocks: 24,
    releaseDelayMs: 0,
    prompt: validated.prompt,
    range: validated.range,
    fundingTargetZat: input.fundingTargetZat.toString()
  };
}

export function gameFeeConfig(rules: GameRules): FeeConfig {
  return {
    baseZat: parseZatoshis(BigInt(rules.baseFeeZat)),
    interval: rules.feeInterval,
    timeStepZat: parseZatoshis(0n),
    timeStepMinutes: 1,
    doubling: rules.feeMode === "doubling"
  };
}

export function gameFeeAt(rules: GameRules, attemptsBefore: number): Zatoshis {
  return feeAt(gameFeeConfig(rules), attemptsBefore, 0);
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function numberCommitment(
  range: NumberRange,
  number: number,
  salt: string
): string {
  return sha256Hex(`zug-number-v1|${String(range.min)}|${String(range.max)}|${String(number)}|${salt}`);
}

export function newGameId(): string {
  return randomBytes(8).toString("hex");
}

export function newSalt(): string {
  return randomBytes(16).toString("hex");
}

export function randomNumber(range: NumberRange): number {
  return randomInt(range.min, range.max + 1);
}

export function refundAmountFor(
  totalZat: bigint,
  network: "mainnet" | "testnet"
): Zatoshis | null {
  const reserve = networkFeeReserve(network) + DUST_FLOOR_ZAT;
  if (totalZat <= reserve) return null;
  return parseZatoshis(totalZat - reserve);
}

export function fundingMemo(gameId: string): string {
  return `${FUNDING_PREFIX}${gameId}`;
}

export function parseFundingMemo(memo: string): string | null {
  return memo.startsWith(FUNDING_PREFIX) ? memo.slice(FUNDING_PREFIX.length) : null;
}

export type GuessResult =
  | { readonly kind: "invalid"; readonly reply: string }
  | { readonly kind: "wrong"; readonly reply: string }
  | { readonly kind: "correct"; readonly reply: string };

export function evaluateGuess(
  range: NumberRange,
  secret: number,
  message: string
): GuessResult {
  const trimmed = message.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      kind: "invalid",
      reply: `Guess a number from ${String(range.min)} to ${String(range.max)}.`
    };
  }
  const guess = Number(trimmed);
  if (!Number.isSafeInteger(guess) || guess < range.min || guess > range.max) {
    return {
      kind: "invalid",
      reply: `Guess a number from ${String(range.min)} to ${String(range.max)}.`
    };
  }
  if (guess === secret) {
    return { kind: "correct", reply: "Correct. The vault is yours." };
  }
  if (!range.hints) {
    return { kind: "wrong", reply: "Not it." };
  }
  return { kind: "wrong", reply: guess < secret ? "Higher." : "Lower." };
}

export function configHashFor(
  title: string,
  template: GameTemplate,
  rules: GameRules,
  commitment: string | null
): string {
  return sha256Hex(
    JSON.stringify({
      title,
      template,
      rules,
      commitment
    })
  );
}
