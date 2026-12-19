import { describe, expect, it } from "vitest";
import { parseZatoshis } from "@zug/core";
import { runAgentStep } from "./agent.js";
import { loadConfig } from "./config.js";
import { gameRulesRecord, numberCommitment } from "./game-rules.js";
import { EMPTY_SEASON, type GameRecord } from "./game-types.js";
import { GameStore } from "./state.js";
import type {
  WalletGateway,
  WalletHistory,
  WalletPayment
} from "./wallet.js";

const address =
  "u1m3zg5dyayfvdv0zx3r4jp7gt0hjp5ytv9e95s0dx77hkn0ae7yymf9qw3jm0r89t4fz824t34hghawcyc0drx3twmyhfj7fzrgq7gw2a";

const config = loadConfig({
  ZUG_NETWORK: "mainnet",
  ZUG_MNEMONIC: "test mnemonic",
  DEEPSEEK_API_KEY: "test-key",
  WEB_ORIGIN: "https://zugzec.xyz"
});

interface SentPayment {
  readonly accountId: string;
  readonly payments: readonly WalletPayment[];
  readonly idempotencyKey: string;
}

class FakeWallet implements WalletGateway {
  notes: WalletHistory[] = [];
  spendable = 0n;
  readonly payments: SentPayment[] = [];
  readonly singleSends: string[] = [];

  sync(): Promise<void> {
    return Promise.resolve();
  }

  balance(): Promise<{ readonly spendable: bigint; readonly total: bigint }> {
    return Promise.resolve({ spendable: this.spendable, total: this.spendable });
  }

  history(): Promise<readonly WalletHistory[]> {
    return Promise.resolve(this.notes);
  }

  send(
    accountId: string,
    memo: string,
    amountZat: bigint,
    to: string,
    idempotencyKey: string
  ): Promise<string | null> {
    this.singleSends.push(`${accountId}:${memo}:${amountZat.toString()}:${to}:${idempotencyKey}`);
    return Promise.resolve("single-tx");
  }

  sendPayments(
    accountId: string,
    payments: readonly WalletPayment[],
    idempotencyKey: string
  ): Promise<string | null> {
    this.payments.push({ accountId, payments, idempotencyKey });
    return Promise.resolve("payouttx");
  }
}

function note(
  txid: string,
  outputIndex: number,
  blockHeight: number,
  valueZat: bigint,
  memo: string
): WalletHistory["notes"][number] {
  return {
    txid,
    outputIndex,
    blockHeight,
    valueZat,
    address,
    memo,
    isChange: false
  };
}

function history(entries: readonly WalletHistory["notes"][number][], txid: string, height: number): WalletHistory {
  return { txid, height, notes: entries };
}

describe("number game agent flow", () => {
  it("opens on funding, answers guesses, reveals the secret and pays the winner and organizer", async () => {
    const store = GameStore.open(":memory:");
    const range = { min: 1, max: 10, hints: true } as const;
    const salt = "salt123";
    const secret = 7;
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
      "mainnet"
    );
    const commitment = numberCommitment(range, secret, salt);
    const game: GameRecord = {
      id: "number1",
      organizerId: null,
      title: "Guess the vault",
      template: "number_guess",
      status: "awaiting_funding",
      rules,
      organizerAddress: address,
      vaultAddress: address,
      ufvk: "uview1key",
      accountId: "acc-1",
      accountIndex: 1,
      promptHash: null,
      configHash: "hash",
      prizeZat: null,
      secretNumber: secret,
      secretSalt: salt,
      commitment,
      revealNumber: null,
      revealSalt: null,
      revealedAt: null,
      season: EMPTY_SEASON,
      pendingAction: null,
      createdAt: 1,
      openedAt: null,
      closedAt: null
    };
    store.insertGame(game);
    const wallet = new FakeWallet();
    const funding = note("fundtx", 0, 100, 100_000n, "fund|number1");
    const guessFive = note("attempt1", 0, 102, 30_000n, `zug|1|101|${address}|5`);
    wallet.notes = [
      history([funding, guessFive], "attempt1", 102)
    ];

    await runAgentStep(config, wallet, store);
    expect(store.getGame("number1")?.status).toBe("open");
    expect(store.getGame("number1")?.prizeZat).toBe("100000");
    expect(store.listBroadcasts("number1")).toHaveLength(1);
    expect(store.listBroadcasts("number1")[0]?.body).toBe("Higher.");
    expect(store.listBroadcasts("number1")[0]?.kind).toBe("hint");
    expect(store.listUnprocessedAttempts("number1")).toHaveLength(0);
    expect(wallet.payments).toHaveLength(0);

    const guessSeven = note("attempt2", 0, 103, 30_000n, `zug|1|102|${address}|7`);
    const lateGuess = note("attempt3", 0, 104, 30_000n, `zug|1|103|${address}|9`);
    wallet.notes = [
      history([funding, guessFive, guessSeven], "attempt2", 103)
    ];
    await runAgentStep(config, wallet, store);
    const pending = store.getGame("number1");
    expect(pending?.pendingAction?.kind).toBe("release");
    expect(pending?.revealNumber).toBe(7);
    expect(pending?.revealSalt).toBe(salt);
    expect(store.listBroadcasts("number1").map((item) => item.body)).toEqual([
      "Higher.",
      "Correct. The vault is yours."
    ]);
    expect(wallet.payments).toHaveLength(0);

    wallet.spendable = parseZatoshis(190_000n);
    wallet.notes = [
      history([funding, guessFive, guessSeven, lateGuess], "attempt3", 104)
    ];
    await runAgentStep(config, wallet, store);
    expect(wallet.payments).toHaveLength(1);
    const sent = wallet.payments[0];
    expect(sent?.accountId).toBe("acc-1");
    expect(sent?.idempotencyKey).toBe("release-number1-attempt2:0");
    expect(sent?.payments).toEqual([
      { to: address, amountZat: 100_000n, memo: "release|attempt2:0" },
      { to: address, amountZat: 60_000n, memo: null }
    ]);
    const closed = store.getGame("number1");
    expect(closed?.status).toBe("closed");
    expect(closed?.pendingAction).toBeNull();
    expect(closed?.season.status).toBe("closed");
    expect(closed?.season.winningAttemptId).toBe("attempt2:0");
    expect(closed?.season.payoutAmountZat).toBe("100000");
    expect(closed?.season.payoutTxid).toBe("payouttx");
    expect(closed?.season.organizerPayoutAmountZat).toBe("60000");
    expect(store.listAttempts("number1")).toHaveLength(3);
    store.close();
  });

  it("refunds a fixed pending amount and leaves in-flight fees in the vault", async () => {
    const store = GameStore.open(":memory:");
    const rules = gameRulesRecord(
      {
        template: "guardian",
        feeMode: "doubling",
        baseFeeZat: 71_000n,
        feeInterval: 10,
        poolGrows: true,
        prompt: "rules",
        range: null,
        fundingTargetZat: 100_000n
      },
      "mainnet"
    );
    const game: GameRecord = {
      id: "refundme",
      organizerId: null,
      title: "Cancelled",
      template: "guardian",
      status: "cancelling",
      rules,
      organizerAddress: address,
      vaultAddress: address,
      ufvk: "uview1key",
      accountId: "acc-2",
      accountIndex: 2,
      promptHash: "hash",
      configHash: "hash",
      prizeZat: "100000",
      secretNumber: null,
      secretSalt: null,
      commitment: null,
      revealNumber: null,
      revealSalt: null,
      revealedAt: null,
      season: EMPTY_SEASON,
      pendingAction: {
        kind: "refund",
        address,
        amountZat: "100000",
        requestedAt: 1
      },
      createdAt: 1,
      openedAt: 1,
      closedAt: null
    };
    store.insertGame(game);
    const wallet = new FakeWallet();
    wallet.spendable = parseZatoshis(130_000n);
    await runAgentStep(config, wallet, store);
    expect(wallet.payments).toHaveLength(0);
    expect(wallet.singleSends).toEqual([
      `acc-2:refund|refundme:100000:${address}:refund-refundme`
    ]);
    const cancelled = store.getGame("refundme");
    expect(cancelled?.status).toBe("cancelled");
    expect(cancelled?.season.refundAmountZat).toBe("100000");
    store.close();
  });
});
