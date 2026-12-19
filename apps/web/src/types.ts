export type GameTemplate = "guardian" | "number_guess";
export type GameStatus = "awaiting_funding" | "open" | "cancelling" | "closed" | "cancelled";
export type FeeMode = "flat" | "doubling";
export type BroadcastKind = "reply" | "hint" | "release" | "system" | "refund";

export interface Attempt {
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

export interface Broadcast {
  readonly txid: string;
  readonly blockHeight: number;
  readonly body: string;
  readonly createdAt: number;
  readonly kind: BroadcastKind;
}

export interface Season {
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

export interface NumberRange {
  readonly min: number;
  readonly max: number;
  readonly hints: boolean;
}

export interface GameInfo {
  readonly id: string;
  readonly title: string;
  readonly template: GameTemplate;
  readonly status: GameStatus;
  readonly organizerHandle: string | null;
  readonly prompt: string | null;
  readonly promptHash: string | null;
  readonly configHash: string;
  readonly feeMode: FeeMode;
  readonly baseFeeZat: string;
  readonly feeInterval: number;
  readonly poolGrows: boolean;
  readonly prizeZat: string;
  readonly organizerShareZat: string | null;
  readonly range: NumberRange | null;
  readonly commitment: string | null;
  readonly reveal: { readonly number: number; readonly salt: string } | null;
  readonly minAttempts: number;
  readonly graceBlocks: number;
  readonly releaseDelayMs: number;
  readonly createdAt: number;
  readonly openedAt: number | null;
  readonly closedAt: number | null;
}

export interface FundingRequest {
  readonly address: string;
  readonly amountZat: string;
  readonly memo: string;
  readonly uri: string;
}

export interface Snapshot {
  readonly network: "mainnet" | "testnet";
  readonly tip: number;
  readonly vaultAddress: string;
  readonly viewingKey: string;
  readonly potZat: string;
  readonly spendableZat: string;
  readonly feeZat: string;
  readonly quoteHeight: number;
  readonly attempts: readonly Attempt[];
  readonly broadcasts: readonly Broadcast[];
  readonly season: Season;
  readonly serverTime: number;
  readonly minAttempts: number;
  readonly graceBlocks: number;
  readonly game: GameInfo;
  readonly funding: FundingRequest | null;
}

export interface GameSummary {
  readonly id: string;
  readonly title: string;
  readonly template: GameTemplate;
  readonly status: GameStatus;
  readonly organizerHandle: string | null;
  readonly vaultAddress: string;
  readonly potZat: string;
  readonly prizeZat: string;
  readonly feeZat: string;
  readonly attempts: number;
  readonly poolGrows: boolean;
  readonly feeMode: FeeMode;
  readonly range: NumberRange | null;
  readonly commitment: string | null;
  readonly reveal: { readonly number: number; readonly salt: string } | null;
  readonly createdAt: number;
  readonly openedAt: number | null;
  readonly closedAt: number | null;
}

export interface OrganizerInfo {
  readonly id: string;
  readonly handle: string;
  readonly displayName: string;
}

export interface OrganizerGamesResponse {
  readonly organizer: OrganizerInfo;
  readonly games: readonly Snapshot[];
}
