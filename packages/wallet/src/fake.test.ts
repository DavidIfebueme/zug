import { describe, expect, it } from "vitest";
import { Effect } from "effect";
import { parseZatoshis } from "@zug/core";
import { makeFakeWallet, type IncomingNote } from "./index.js";

const note: IncomingNote = {
  txid: "a".repeat(64),
  outputIndex: 0,
  blockHeight: 10,
  confirmations: 2,
  valueZat: parseZatoshis(1_000_000n),
  memo: new TextEncoder().encode("hi"),
  pool: "ironwood"
};

const config = {
  tipHeight: 12,
  spendableZat: parseZatoshis(5_000_000n),
  ufvk: "utest1ufvk",
  notes: [note]
};

describe("fake wallet", () => {
  it("lists notes from a height", async () => {
    const wallet = await Effect.runPromise(makeFakeWallet(config));
    const none = await Effect.runPromise(wallet.listIncoming(11));
    const all = await Effect.runPromise(wallet.listIncoming(0));
    expect(none).toHaveLength(0);
    expect(all).toHaveLength(1);
  });

  it("proposes and sends deterministically", async () => {
    const wallet = await Effect.runPromise(makeFakeWallet(config));
    const payments = [
      { to: "utest1vault", amountZat: parseZatoshis(1n), memo: new Uint8Array() }
    ] as const;
    const proposal = await Effect.runPromise(
      wallet.propose({ payments, idempotencyKey: "idem-1" })
    );
    expect(proposal.id).toBe("proposal-1");
    const txid = await Effect.runPromise(wallet.send(proposal));
    expect(txid).toBe("tx-proposal-1");
    expect(await Effect.runPromise(wallet.sentTxids)).toEqual(["tx-proposal-1"]);
  });

  it("exposes balance and ufvk", async () => {
    const wallet = await Effect.runPromise(makeFakeWallet(config));
    expect(await Effect.runPromise(wallet.spendableZat)).toBe(5_000_000n);
    expect(await Effect.runPromise(wallet.ufvk)).toBe("utest1ufvk");
  });
});
