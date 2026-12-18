import { describe, expect, it } from "vitest";
import { EMPTY_SEASON, type GameRecord, type LegacyState } from "./game-types.js";
import { GameStore } from "./state.js";

function sampleGame(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    id: "game1",
    organizerId: "org1",
    title: "Test game",
    template: "guardian",
    status: "open",
    rules: {
      feeMode: "flat",
      baseFeeZat: "50000",
      feeInterval: 10,
      poolGrows: true,
      minAttempts: 0,
      graceBlocks: 24,
      releaseDelayMs: 0,
      prompt: "rules",
      range: null,
      fundingTargetZat: "100000"
    },
    organizerAddress: "u1organizer",
    vaultAddress: "u1vault",
    ufvk: "uview1key",
    accountId: "account-1",
    accountIndex: 1,
    promptHash: "prompt-hash",
    configHash: "config-hash",
    prizeZat: "100000",
    secretNumber: null,
    secretSalt: null,
    commitment: null,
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

const attempt = {
  id: "tx:0",
  txid: "tx",
  outputIndex: 0,
  blockHeight: 120,
  amountZat: "50000",
  quoteHeight: 119,
  message: "hello",
  replyAddress: "u1reply",
  receivedAt: 123
};

describe("game store", () => {
  it("stores and updates games", () => {
    const store = GameStore.open(":memory:");
    store.insertGame(sampleGame());
    expect(store.getGame("game1")?.title).toBe("Test game");
    expect(store.listGames()).toHaveLength(1);
    expect(store.countActiveGames()).toBe(1);
    expect(store.countOrganizerGames("org1")).toBe(1);
    store.saveGame(
      sampleGame({
        status: "closed",
        season: { ...EMPTY_SEASON, status: "closed", winningAttemptId: "tx:0" },
        closedAt: 999
      })
    );
    expect(store.getGame("game1")?.status).toBe("closed");
    expect(store.countActiveGames()).toBe(0);
    store.close();
  });

  it("queues and processes attempts once", () => {
    const store = GameStore.open(":memory:");
    store.insertGame(sampleGame());
    store.insertAttempt("game1", attempt, false);
    store.insertAttempt("game1", attempt, true);
    expect(store.listUnprocessedAttempts("game1")).toHaveLength(1);
    expect(store.hasAttempts("game1")).toBe(true);
    store.markAttemptProcessed("game1", attempt.id);
    expect(store.listUnprocessedAttempts("game1")).toHaveLength(0);
    expect(store.listAttempts("game1")[0]?.message).toBe("hello");
    store.close();
  });

  it("preserves broadcast creation time on upsert", () => {
    const store = GameStore.open(":memory:");
    store.insertGame(sampleGame());
    store.upsertBroadcast("game1", {
      txid: "b1",
      blockHeight: 5,
      body: "first",
      createdAt: 100,
      kind: "reply"
    });
    store.upsertBroadcast("game1", {
      txid: "b1",
      blockHeight: 6,
      body: "updated",
      createdAt: 200,
      kind: "hint"
    });
    const broadcast = store.listBroadcasts("game1")[0];
    expect(broadcast).toEqual({
      txid: "b1",
      blockHeight: 6,
      body: "updated",
      createdAt: 100,
      kind: "hint"
    });
    store.close();
  });

  it("stores organizers, credentials, challenges and sessions", () => {
    const store = GameStore.open(":memory:");
    store.createOrganizer({
      id: "org1",
      handle: "alice",
      displayName: "Alice",
      createdAt: 1
    });
    expect(store.getOrganizerByHandle("alice")?.id).toBe("org1");
    store.insertCredential({
      id: "cred1",
      organizerId: "org1",
      publicKey: "pk",
      counter: 0,
      transports: ["internal"],
      createdAt: 2
    });
    expect(store.listCredentials("org1")).toHaveLength(1);
    store.updateCredentialCounter("cred1", 4);
    expect(store.getCredential("cred1")?.counter).toBe(4);
    store.saveChallenge("org1", "login", "challenge", 100);
    expect(store.consumeChallenge("org1", "login", 50)).toBe("challenge");
    expect(store.consumeChallenge("org1", "login", 50)).toBeNull();
    store.saveChallenge("org1", "login", "old", 10);
    expect(store.consumeChallenge("org1", "login", 20)).toBeNull();
    store.createSession("tokenhash", "org1", 100);
    expect(store.getSession("tokenhash", 50)).toBe("org1");
    expect(store.getSession("tokenhash", 101)).toBeNull();
    store.close();
  });

  it("imports legacy state into the default game", () => {
    const store = GameStore.open(":memory:");
    const game = sampleGame({ id: "zug", organizerId: null, status: "open", organizerAddress: null });
    store.insertGame(game);
    const legacy: LegacyState = {
      attempts: [attempt],
      broadcasts: [
        {
          txid: "replytx",
          blockHeight: 121,
          body: "a reply",
          createdAt: 222
        }
      ],
      season: {
        status: "open",
        winningAttemptId: null,
        payoutAddress: null,
        payoutAmountZat: null,
        payoutTxid: null
      },
      pendingRelease: {
        attemptId: "tx:0",
        address: "u1reply",
        requestedAt: 333
      }
    };
    store.importLegacy(
      {
        ...game,
        season: legacy.season,
        pendingAction: {
          kind: "release",
          attemptId: "tx:0",
          address: "u1reply",
          requestedAt: 333
        }
      },
      legacy
    );
    expect(store.listAttempts("zug")).toHaveLength(1);
    expect(store.listUnprocessedAttempts("zug")).toHaveLength(0);
    expect(store.listBroadcasts("zug")[0]?.kind).toBe("reply");
    expect(store.getGame("zug")?.pendingAction?.kind).toBe("release");
    expect(store.getMeta("legacy_imported:zug")).toBe("1");
    store.close();
  });
});
