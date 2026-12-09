import { parseZatoshis, type Zatoshis } from "@zug/core";

export type PayoutPhase = "request" | "execute";
export type SeasonStatus = "open" | "paused" | "closed";
export type AttemptStatus = "pending" | "sealed" | "rejected" | "expired" | "malformed";

export interface PayoutPolicyConfig {
  readonly minSealedAttempts: number;
  readonly dustFloorZat: Zatoshis;
  readonly delayMs: number;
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
  | "request-missing"
  | "delay-not-elapsed";

export type PayoutDecision =
  | { readonly ok: true; readonly amountZat: Zatoshis; readonly executeAfter: number }
  | { readonly ok: false; readonly reason: PayoutRejection };

export function validatePayoutConfig(config: PayoutPolicyConfig): void {
  if (!Number.isSafeInteger(config.minSealedAttempts) || config.minSealedAttempts < 0) {
    throw new RangeError("minSealedAttempts must be a non-negative integer");
  }
  if (!Number.isSafeInteger(config.delayMs) || config.delayMs < 0) {
    throw new RangeError("delayMs must be a non-negative integer");
  }
}

export function evaluatePayout(context: PayoutContext, config: PayoutPolicyConfig): PayoutDecision {
  validatePayoutConfig(config);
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
  const amountZat = parseZatoshis(context.spendableZat - context.networkFeeZat - config.dustFloorZat);
  if (context.phase === "request") {
    return { ok: true, amountZat, executeAfter: context.now + config.delayMs };
  }
  if (context.requestedAt === null) return { ok: false, reason: "request-missing" };
  const executeAfter = context.requestedAt + config.delayMs;
  if (context.now < executeAfter) return { ok: false, reason: "delay-not-elapsed" };
  return { ok: true, amountZat, executeAfter };
}
