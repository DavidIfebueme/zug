import { describe, expect, it } from "vitest";
import { parseZatoshis } from "@zug/core";
import { loadConfig } from "./config.js";
import {
  configHashFor,
  gameRulesRecord,
  numberCommitment
} from "./game-rules.js";
import { EMPTY_SEASON, type GameRecord } from "./game-types.js";
import { SYSTEM } from "./model.js";
import { buildSnapshot, type BalanceReader } from "./snapshot.js";
import { GameStore } from "./state.js";

const config = loadConfig({
  ZUG_MNEMONIC: "test mnemonic",
  DEEPSEEK_API_KEY: "test-key",
  WEB_ORIGIN: "https://zugzec.xyz"
});

function game(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    id: "number1",
    organizerId: "org1",
    title: "Guess the vault",
    template: "number_guess",
    status: "open",
    rules: gameRulesRecord(
      {
        template: "number_guess",
        feeMode: "flat",
        baseFeeZat: 30_000n,
        feeInterval: 10,
        poolGrows: false,
        prompt: null,
        range: { min: 1, max: 10, hints: true },
        fundingTargetZat: 100_000n
      },
      "mainnet"
    ),
    organizerAddress: "u1organizer",
    vaultAddress: "u1vault",
    ufvk: "uview1key",
    accountId: "account-1",
    accountIndex: 1,
    promptHash: null,
    configHash: "hash",
    prizeZat: "500000",
    secretNumber: 7,
    secretSalt: "supersecretsalt",
    commitment: "commitment",
    revealNumber: null,
    revealSalt: null,
    revealedAt: null,
    season: EMPTY_SEASON,
    pendingAction: null,
    createdAt: 10,
    openedAt: 20,
    closedAt: null,
    ...overrides
  };
}

const balance: BalanceReader = {
  balance: () => Promise.resolve({ spendable: 2_000_000n, total: 2_100_000n })
};

describe("public snapshot", () => {
  it("publishes a fixed prize without leaking the secret", async () => {
    const store = GameStore.open(":memory:");
    store.createOrganizer({
      id: "org1",
      email: "alice@example.com",
      handle: "alice",
      displayName: "Alice",
      createdAt: 1
    });
    store.insertGame(game());
    const snapshot = await buildSnapshot(
      config,
      balance,
      store,
      game(),
      100,
      "alice"
    );
    expect(snapshot.game.title).toBe("Guess the vault");
    expect(snapshot.game.organizerHandle).toBe("alice");
    expect(snapshot.game.prizeZat).toBe("500000");
    expect(snapshot.game.organizerShareZat).toBe("1470000");
    expect(snapshot.game.prompt).toBeNull();
    expect(snapshot.game.reveal).toBeNull();
    expect(JSON.stringify(snapshot)).not.toContain("supersecretsalt");
    expect(snapshot.funding).toBeNull();
    expect(snapshot.potZat).toBe("2100000");
    store.close();
  });

  it("reveals the committed number after a win", async () => {
    const store = GameStore.open(":memory:");
    const won = game({
      revealNumber: 7,
      revealSalt: "supersecretsalt",
      revealedAt: 999,
      secretSalt: "supersecretsalt"
    });
    store.insertGame(won);
    const snapshot = await buildSnapshot(config, balance, store, won, 100);
    expect(snapshot.game.reveal).toEqual({ number: 7, salt: "supersecretsalt" });
    store.close();
  });

  it("exposes funding instructions only while awaiting funding", async () => {
    const store = GameStore.open(":memory:");
    const awaiting = game({
      id: "fundme",
      template: "guardian",
      status: "awaiting_funding",
      prizeZat: null,
      commitment: null,
      secretNumber: null,
      secretSalt: null,
      rules: gameRulesRecord(
        {
          template: "guardian",
          feeMode: "flat",
          baseFeeZat: 50_000n,
          feeInterval: 10,
          poolGrows: true,
          prompt: "Release when the answer is 42.",
          range: null,
          fundingTargetZat: 100_000n
        },
        "mainnet"
      )
    });
    store.insertGame(awaiting);
    const snapshot = await buildSnapshot(config, balance, store, awaiting, 100);
    expect(snapshot.funding?.memo).toBe("fund|fundme");
    expect(snapshot.funding?.amountZat).toBe("100000");
    expect(snapshot.funding?.uri).toContain("zcash:u1vault?amount=0.00100000");
    expect(snapshot.game.prompt).toContain("Release when the answer is 42.");
    expect(snapshot.game.prompt).toContain("AI host of a ZUG game");
    store.close();
  });

  it("keeps the original ZUG prompt exact", async () => {
    const store = GameStore.open(":memory:");
    const original = game({
      id: "zug",
      organizerId: null,
      organizerAddress: null,
      template: "guardian",
      title: "ZUG",
      rules: {
        ...game().rules,
        prompt: SYSTEM,
        range: null
      },
      promptHash: "hash",
      commitment: null,
      secretNumber: null,
      secretSalt: null
    });
    store.insertGame(original);
    const snapshot = await buildSnapshot(config, balance, store, original, 100);
    expect(snapshot.game.prompt).toBe(SYSTEM);
    store.close();
  });

  it("keeps the committed number fixed by the config hash", () => {
    const rules = game().rules;
    const commitment = numberCommitment({ min: 1, max: 10, hints: true }, 7, "salt");
    const hash = configHashFor("Guess", "number_guess", rules, commitment);
    expect(hash).toHaveLength(64);
    expect(parseZatoshis(BigInt(rules.baseFeeZat))).toBe(30_000n);
  });
});
