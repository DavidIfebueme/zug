import { parseZatoshis, type Zatoshis } from "@zug/core";

export type PayoutPhase = "request" | "execute";
export type SeasonStatus = "open" | "paused" | "closed";
export type AttemptStatus = "pending" | "sealed" | "rejected" | "expired" | "malformed";

export interface PayoutPolicyConfig {
  readonly minSealedAttempts: number;
  readonly dustFloorZat: Zatoshis;
  readonly delayMs: number;
}

export interface PoolPayoutRules {
  readonly poolGrows: boolean;
  readonly fixedPrizeZat: Zatoshis;
}

export interface SeasonState {
  readonly status: SeasonStatus;
  readonly sealedAttempts: number;
  readonly hasPayout: boolean;
  readonly hasPendingRequest: boolean;
}

export interface AttemptState {
  readonly id: string;
  readonly status: AttemptStatus;
  readonly replyAddress: string;
}

export interface PayoutContext {
  readonly phase: PayoutPhase;
  readonly now: number;
  readonly season: SeasonState;
  readonly attempt: AttemptState;
  readonly noteReplyAddress: string;
  readonly spendableZat: Zatoshis;
  readonly networkFeeZat: Zatoshis;
  readonly requestedAt: number | null;
}

export type PayoutRejection =
  | "season-not-open"
  | "attempt-not-sealed"
  | "address-mismatch"
  | "already-paid"
  | "pending-request"
  | "not-enough-attempts"
  | "amount-not-positive"
  | "prize-not-funded"
  | "request-missing"
  | "delay-not-elapsed";

export type PayoutDecision =
  | { readonly ok: true; readonly amountZat: Zatoshis; readonly executeAfter: number }
  | { readonly ok: false; readonly reason: PayoutRejection };

export type SplitPayoutDecision =
  | {
      readonly ok: true;
      readonly winnerAmountZat: Zatoshis;
      readonly organizerAmountZat: Zatoshis;
      readonly executeAfter: number;
    }
  | { readonly ok: false; readonly reason: PayoutRejection };

export function validatePayoutConfig(config: PayoutPolicyConfig): void {
  if (!Number.isSafeInteger(config.minSealedAttempts) || config.minSealedAttempts < 0) {
    throw new RangeError("minSealedAttempts must be a non-negative integer");
  }
  if (!Number.isSafeInteger(config.delayMs) || config.delayMs < 0) {
    throw new RangeError("delayMs must be a non-negative integer");
  }
}

export function evaluateSplitPayout(
  context: PayoutContext,
  config: PayoutPolicyConfig,
  rules: PoolPayoutRules
): SplitPayoutDecision {
  validatePayoutConfig(config);
  if (rules.fixedPrizeZat < 0n) {
    throw new RangeError("fixedPrizeZat must be a non-negative integer");
  }
  if (context.season.status !== "open") return { ok: false, reason: "season-not-open" };
  if (context.attempt.status !== "sealed") return { ok: false, reason: "attempt-not-sealed" };
  if (context.attempt.replyAddress !== context.noteReplyAddress) {
    return { ok: false, reason: "address-mismatch" };
  }
  if (context.season.hasPayout) return { ok: false, reason: "already-paid" };
  if (context.phase === "request" && context.season.hasPendingRequest) {
    return { ok: false, reason: "pending-request" };
  }
  if (context.season.sealedAttempts < config.minSealedAttempts) {
    return { ok: false, reason: "not-enough-attempts" };
  }
  if (context.spendableZat <= context.networkFeeZat + config.dustFloorZat) {
    return { ok: false, reason: "amount-not-positive" };
  }
  const remaining = parseZatoshis(
    context.spendableZat - context.networkFeeZat - config.dustFloorZat
  );
  if (!rules.poolGrows && remaining < rules.fixedPrizeZat) {
    return { ok: false, reason: "prize-not-funded" };
  }
  const executeAfter =
    context.phase === "request"
      ? context.now + config.delayMs
      : context.requestedAt === null
        ? null
        : context.requestedAt + config.delayMs;
  if (executeAfter === null) return { ok: false, reason: "request-missing" };
  if (context.phase === "execute" && context.now < executeAfter) {
    return { ok: false, reason: "delay-not-elapsed" };
  }
  const winnerAmountZat = rules.poolGrows ? remaining : rules.fixedPrizeZat;
  const organizerAmountZat = rules.poolGrows
    ? parseZatoshis(0n)
    : parseZatoshis(remaining - rules.fixedPrizeZat);
  return { ok: true, winnerAmountZat, organizerAmountZat, executeAfter };
}

export function evaluatePayout(context: PayoutContext, config: PayoutPolicyConfig): PayoutDecision {
  const decision = evaluateSplitPayout(context, config, {
    poolGrows: true,
    fixedPrizeZat: parseZatoshis(0n)
  });
  if (!decision.ok) return decision;
  return {
    ok: true,
    amountZat: decision.winnerAmountZat,
    executeAfter: decision.executeAfter
  };
}
