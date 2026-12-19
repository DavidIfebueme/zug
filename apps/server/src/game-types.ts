export type GameTemplate = "guardian" | "number_guess";
export type GameStatus = "awaiting_funding" | "open" | "cancelling" | "closed" | "cancelled";
export type FeeMode = "flat" | "doubling";
export type BroadcastKind = "reply" | "hint" | "release" | "system" | "refund";

export interface NumberRange {
  readonly min: number;
  readonly max: number;
  readonly hints: boolean;
}

export interface GameRules {
  readonly feeMode: FeeMode;
  readonly baseFeeZat: string;
  readonly feeInterval: number;
  readonly poolGrows: boolean;
  readonly minAttempts: number;
  readonly graceBlocks: number;
  readonly releaseDelayMs: number;
  readonly prompt: string;
  readonly range: NumberRange | null;
  readonly fundingTargetZat: string;
}

export interface AttemptRecord {
  readonly id: string;
  readonly txid: string;
  readonly outputIndex: number;
  readonly blockHeight: number;
  readonly amountZat: string;
  readonly quoteHeight: number;
  readonly message: string;
  readonly replyAddress: string;
  readonly receivedAt: number;
}

export interface BroadcastRecord {
  readonly txid: string;
  readonly blockHeight: number;
  readonly body: string;
  readonly createdAt: number;
  readonly kind: BroadcastKind;
}

export interface SeasonRecord {
  readonly status: "open" | "closed";
  readonly winningAttemptId: string | null;
  readonly payoutAddress: string | null;
  readonly payoutAmountZat: string | null;
  readonly payoutTxid: string | null;
  readonly organizerPayoutAddress?: string | null;
  readonly organizerPayoutAmountZat?: string | null;
  readonly organizerPayoutTxid?: string | null;
  readonly refundAddress?: string | null;
  readonly refundAmountZat?: string | null;
  readonly refundTxid?: string | null;
}

export type PendingActionRecord =
  | {
      readonly kind: "release";
      readonly attemptId: string;
      readonly address: string;
      readonly requestedAt: number;
    }
  | {
      readonly kind: "refund";
      readonly address: string;
      readonly amountZat: string;
      readonly requestedAt: number;
    };

export interface GameRecord {
  readonly id: string;
  readonly organizerId: string | null;
  readonly title: string;
  readonly template: GameTemplate;
  readonly status: GameStatus;
  readonly rules: GameRules;
  readonly organizerAddress: string | null;
  readonly vaultAddress: string;
  readonly ufvk: string;
  readonly accountId: string;
  readonly accountIndex: number;
  readonly promptHash: string | null;
  readonly configHash: string;
  readonly prizeZat: string | null;
  readonly secretNumber: number | null;
  readonly secretSalt: string | null;
  readonly commitment: string | null;
  readonly revealNumber: number | null;
  readonly revealSalt: string | null;
  readonly revealedAt: number | null;
  readonly season: SeasonRecord;
  readonly pendingAction: PendingActionRecord | null;
  readonly createdAt: number;
  readonly openedAt: number | null;
  readonly closedAt: number | null;
}

export interface OrganizerRecord {
  readonly id: string;
  readonly email: string;
  readonly handle: string;
  readonly displayName: string;
  readonly createdAt: number;
}

export interface OtpRecord {
  readonly email: string;
  readonly codeHash: string;
  readonly expiresAt: number;
  readonly attempts: number;
  readonly lastSentAt: number;
  readonly windowStart: number;
  readonly sendCount: number;
}

export interface LegacyAttemptRecord {
  readonly id: string;
  readonly txid: string;
  readonly outputIndex: number;
  readonly blockHeight: number;
  readonly amountZat: string;
  readonly quoteHeight: number;
  readonly message: string;
  readonly replyAddress: string;
  readonly receivedAt: number;
}

export interface LegacyBroadcastRecord {
  readonly txid: string;
  readonly blockHeight: number;
  readonly body: string;
  readonly createdAt: number;
}

export interface LegacyPendingReleaseRecord {
  readonly attemptId: string;
  readonly address: string;
  readonly requestedAt: number;
}

export interface LegacyState {
  readonly attempts: readonly LegacyAttemptRecord[];
  readonly broadcasts: readonly LegacyBroadcastRecord[];
  readonly season: {
    readonly status: "open" | "closed";
    readonly winningAttemptId: string | null;
    readonly payoutAddress: string | null;
    readonly payoutAmountZat: string | null;
    readonly payoutTxid: string | null;
  };
  readonly pendingRelease?: LegacyPendingReleaseRecord | null;
}

export const EMPTY_SEASON: SeasonRecord = {
  status: "open",
  winningAttemptId: null,
  payoutAddress: null,
  payoutAmountZat: null,
  payoutTxid: null
};
