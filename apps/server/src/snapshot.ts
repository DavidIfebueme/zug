import { buildZip321Text, parseZatoshis } from "@zug/core";
import type { Config } from "./config.js";
import {
  DUST_FLOOR_ZAT,
  fundingMemo,
  gameFeeAt,
  networkFeeReserve
} from "./game-rules.js";
import type {
  AttemptRecord,
  BroadcastRecord,
  GameRecord,
  NumberRange,
  SeasonRecord
} from "./game-types.js";
import { renderGamePrompt, SYSTEM } from "./model.js";
import type { GameStore } from "./state.js";

export interface PublicGameInfo {
  readonly id: string;
  readonly title: string;
  readonly template: GameRecord["template"];
  readonly status: GameRecord["status"];
  readonly organizerHandle: string | null;
  readonly prompt: string | null;
  readonly promptHash: string | null;
  readonly configHash: string;
  readonly feeMode: GameRecord["rules"]["feeMode"];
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

export interface SnapshotResponse {
  readonly network: Config["network"];
  readonly tip: number;
  readonly vaultAddress: string;
  readonly viewingKey: string;
  readonly potZat: string;
  readonly spendableZat: string;
  readonly feeZat: string;
  readonly quoteHeight: number;
  readonly attempts: readonly AttemptRecord[];
  readonly broadcasts: readonly BroadcastRecord[];
  readonly season: SeasonRecord;
  readonly serverTime: number;
  readonly minAttempts: number;
  readonly graceBlocks: number;
  readonly game: PublicGameInfo;
  readonly funding: FundingRequest | null;
}

export interface BalanceReader {
  balance(accountId: string): Promise<{ readonly spendable: bigint; readonly total: bigint }>;
}

export async function buildSnapshot(
  config: Config,
  wallet: BalanceReader,
  store: GameStore,
  game: GameRecord,
  tip: number,
  organizerHandle: string | null = null
): Promise<SnapshotResponse> {
  const balance = await wallet.balance(game.accountId);
  const attempts = store.listAttempts(game.id);
  const broadcasts = store.listBroadcasts(game.id);
  const fee = gameFeeAt(game.rules, attempts.length);
  const prizeZat = game.rules.poolGrows
    ? balance.total.toString()
    : game.prizeZat ?? game.rules.fundingTargetZat;
  const organizerShare =
    !game.rules.poolGrows && game.prizeZat !== null
      ? (() => {
          const reserve = networkFeeReserve(config.network) + DUST_FLOOR_ZAT;
          const delta = balance.spendable - parseZatoshis(BigInt(game.prizeZat)) - reserve;
          return delta > 0n ? delta.toString() : "0";
        })()
      : null;
  const prompt =
    game.template !== "guardian"
      ? null
      : game.id === "zug"
        ? SYSTEM
        : renderGamePrompt(game.rules.prompt);
  const reveal =
    game.revealedAt !== null && game.revealNumber !== null && game.revealSalt !== null
      ? { number: game.revealNumber, salt: game.revealSalt }
      : null;
  const funding =
    game.status === "awaiting_funding"
      ? {
          address: game.vaultAddress,
          amountZat: game.rules.fundingTargetZat,
          memo: fundingMemo(game.id),
          uri: buildZip321Text({
            address: game.vaultAddress,
            amountZat: parseZatoshis(BigInt(game.rules.fundingTargetZat)),
            memoText: fundingMemo(game.id),
            label: `ZUG funding for ${game.title}`
          })
        }
      : null;
  const gameInfo: PublicGameInfo = {
    id: game.id,
    title: game.title,
    template: game.template,
    status: game.status,
    organizerHandle,
    prompt,
    promptHash: game.promptHash,
    configHash: game.configHash,
    feeMode: game.rules.feeMode,
    baseFeeZat: game.rules.baseFeeZat,
    feeInterval: game.rules.feeInterval,
    poolGrows: game.rules.poolGrows,
    prizeZat,
    organizerShareZat: organizerShare,
    range: game.rules.range,
    commitment: game.commitment,
    reveal,
    minAttempts: game.rules.minAttempts,
    graceBlocks: game.rules.graceBlocks,
    releaseDelayMs: game.rules.releaseDelayMs,
    createdAt: game.createdAt,
    openedAt: game.openedAt,
    closedAt: game.closedAt
  };
  return {
    network: config.network,
    tip,
    vaultAddress: game.vaultAddress,
    viewingKey: game.ufvk,
    potZat: balance.total.toString(),
    spendableZat: balance.spendable.toString(),
    feeZat: fee.toString(),
    quoteHeight: tip,
    attempts,
    broadcasts,
    season: game.season,
    serverTime: Date.now(),
    minAttempts: game.rules.minAttempts,
    graceBlocks: game.rules.graceBlocks,
    game: gameInfo,
    funding
  };
}

export function resolveOrganizerHandle(
  store: GameStore,
  game: GameRecord
): string | null {
  if (game.organizerId === null) return null;
  return store.getOrganizer(game.organizerId)?.handle ?? null;
}
