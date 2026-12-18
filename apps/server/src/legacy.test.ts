import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";
import { EMPTY_SEASON, type GameRecord, type LegacyState } from "./game-types.js";
import { importLegacyGame } from "./legacy.js";
import { GameStore } from "./state.js";

function defaultGame(): GameRecord {
  return {
    id: "zug",
    organizerId: null,
    title: "ZUG",
    template: "guardian",
    status: "open",
    rules: {
      feeMode: "doubling",
      baseFeeZat: "71000",
      feeInterval: 10,
      poolGrows: true,
      minAttempts: 0,
      graceBlocks: 24,
      releaseDelayMs: 0,
      prompt: "rules",
      range: null,
      fundingTargetZat: "0"
    },
    organizerAddress: null,
    vaultAddress: "u1vault",
    ufvk: "uview1key",
    accountId: "acc",
    accountIndex: 0,
    promptHash: "hash",
    configHash: "hash",
    prizeZat: "0",
    secretNumber: null,
    secretSalt: null,
    commitment: null,
    revealNumber: null,
    revealSalt: null,
    revealedAt: null,
    season: EMPTY_SEASON,
    pendingAction: null,
    createdAt: 0,
    openedAt: 0,
    closedAt: null
  };
}

describe("legacy startup import", () => {
  it("imports an open legacy state once and maps a pending release", async () => {
    const dir = await mkdtemp(join(tmpdir(), "zug-legacy-"));
    const statePath = join(dir, "state.json");
    const legacy: LegacyState = {
      attempts: [
        {
          id: "tx:0",
          txid: "tx",
          outputIndex: 0,
          blockHeight: 10,
          amountZat: "71000",
          quoteHeight: 9,
          message: "hi",
          replyAddress: "u1reply",
          receivedAt: 1
        }
      ],
      broadcasts: [{ txid: "rtx", blockHeight: 11, body: "no", createdAt: 2 }],
      season: {
        status: "open",
        winningAttemptId: null,
        payoutAddress: null,
        payoutAmountZat: null,
        payoutTxid: null
      },
      pendingRelease: { attemptId: "tx:0", address: "u1reply", requestedAt: 3 }
    };
    await writeFile(statePath, JSON.stringify(legacy), "utf8");
    const config = loadConfig({
      ZUG_MNEMONIC: "test mnemonic",
      DEEPSEEK_API_KEY: "test-key",
      WEB_ORIGIN: "https://zugzec.xyz",
      ZUG_STATE_PATH: statePath
    });
    const store = GameStore.open(":memory:");
    store.insertGame(defaultGame());
    const imported = await importLegacyGame(config, store, defaultGame());
    expect(imported.pendingAction).toEqual({
      kind: "release",
      attemptId: "tx:0",
      address: "u1reply",
      requestedAt: 3
    });
    expect(store.listAttempts("zug")).toHaveLength(1);
    expect(store.listUnprocessedAttempts("zug")).toHaveLength(0);
    expect(store.listBroadcasts("zug")[0]?.kind).toBe("reply");
    expect(store.getMeta("legacy_imported:zug")).toBe("1");
    store.close();
  });
});
