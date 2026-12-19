import { readFile } from "node:fs/promises";
import type { Config } from "./config.js";
import type { GameRecord, LegacyState } from "./game-types.js";
import type { GameStore } from "./state.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function importLegacyGame(
  config: Config,
  store: GameStore,
  game: GameRecord
): Promise<GameRecord> {
  if (store.getMeta("legacy_imported:zug") !== null) return game;
  if (store.hasAttempts("zug")) {
    store.setMeta("legacy_imported:zug", "1");
    return game;
  }
  let text: string;
  try {
    text = await readFile(config.statePath, "utf8");
  } catch {
    return game;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    console.error("legacy state could not be parsed", error);
    return game;
  }
  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.attempts) ||
    !Array.isArray(parsed.broadcasts) ||
    !isRecord(parsed.season)
  ) {
    return game;
  }
  const legacy = parsed as unknown as LegacyState;
  const status = legacy.season.status === "closed" ? "closed" : "open";
  const pendingRelease = legacy.pendingRelease ?? null;
  const imported: GameRecord = {
    ...game,
    status,
    season: legacy.season,
    pendingAction:
      pendingRelease === null
        ? null
        : {
            kind: "release",
            attemptId: pendingRelease.attemptId,
            address: pendingRelease.address,
            requestedAt: pendingRelease.requestedAt
          },
    closedAt: status === "closed" ? Date.now() : null
  };
  store.importLegacy(imported, legacy);
  return imported;
}
