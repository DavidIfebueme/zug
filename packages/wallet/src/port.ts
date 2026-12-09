import { Effect } from "effect";
import type { Zatoshis } from "@zug/core";
import type { WalletError } from "./errors.js";

export type Pool = "ironwood";

export interface IncomingNote {
  readonly txid: string;
  readonly outputIndex: number;
  readonly blockHeight: number;
  readonly confirmations: number;
  readonly valueZat: Zatoshis;
  readonly memo: Uint8Array;
  readonly pool: Pool;
}

export interface Payment {
  readonly to: string;
  readonly amountZat: Zatoshis;
  readonly memo: Uint8Array;
}

export interface SendRequest {
  readonly payments: readonly [Payment, ...Payment[]];
  readonly idempotencyKey: string;
}

export interface Proposal {
  readonly id: string;
  readonly feeZat: Zatoshis;
  readonly payments: readonly Payment[];
}

export interface WalletPort {
  readonly getTipHeight: Effect.Effect<number, WalletError>;
  readonly listIncoming: (fromHeight: number) => Effect.Effect<readonly IncomingNote[], WalletError>;
  readonly spendableZat: Effect.Effect<Zatoshis, WalletError>;
  readonly ufvk: Effect.Effect<string, WalletError>;
  readonly propose: (request: SendRequest) => Effect.Effect<Proposal, WalletError>;
  readonly send: (proposal: Proposal) => Effect.Effect<string, WalletError>;
}
