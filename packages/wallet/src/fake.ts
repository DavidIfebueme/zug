import { Effect, Ref } from "effect";
import { parseZatoshis, type Zatoshis } from "@zug/core";
import type { IncomingNote, Proposal, SendRequest, WalletPort } from "./port.js";

export interface FakeWalletConfig {
  readonly tipHeight: number;
  readonly spendableZat: Zatoshis;
  readonly ufvk: string;
  readonly notes: readonly IncomingNote[];
  readonly feeZat?: Zatoshis;
}

export interface FakeWallet extends WalletPort {
  readonly sentTxids: Effect.Effect<readonly string[]>;
}

export function makeFakeWallet(config: FakeWalletConfig): Effect.Effect<FakeWallet> {
  return Effect.gen(function* () {
    const counter = yield* Ref.make(0);
    const sent = yield* Ref.make<readonly string[]>([]);
    const feeZat = config.feeZat ?? parseZatoshis(100_000n);
    return {
      getTipHeight: Effect.succeed(config.tipHeight),
      listIncoming: (fromHeight: number) =>
        Effect.succeed(config.notes.filter((note) => note.blockHeight >= fromHeight)),
      spendableZat: Effect.succeed(config.spendableZat),
      ufvk: Effect.succeed(config.ufvk),
      sentTxids: Ref.get(sent),
      propose: (request: SendRequest) =>
        Effect.gen(function* () {
          const id = yield* Ref.updateAndGet(counter, (value) => value + 1);
          return { id: `proposal-${String(id)}`, feeZat, payments: request.payments } satisfies Proposal;
        }),
      send: (proposal: Proposal) =>
        Effect.gen(function* () {
          const txid = `tx-${proposal.id}`;
          yield* Ref.update(sent, (ids) => [...ids, txid]);
          return txid;
        })
    };
  });
}
