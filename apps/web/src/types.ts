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
}

export interface Season {
  readonly status: "open" | "closed";
  readonly winningAttemptId: string | null;
  readonly payoutAddress: string | null;
  readonly payoutAmountZat: string | null;
  readonly payoutTxid: string | null;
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
}
