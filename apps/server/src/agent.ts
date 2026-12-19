import { Data, Effect } from "effect";
import {
  parseMemo,
  parseZatoshis,
  validateAddress,
  type Zatoshis
} from "@zug/core";
import { evaluateSplitPayout } from "@zug/policy";
import type { Config } from "./config.js";
import {
  DUST_FLOOR_ZAT,
  evaluateGuess,
  gameFeeAt,
  networkFeeReserve,
  parseFundingMemo
} from "./game-rules.js";
import type {
  AttemptRecord,
  BroadcastRecord,
  GameRecord,
  PendingActionRecord,
  SeasonRecord
} from "./game-types.js";
import {
  decide,
  renderGamePrompt,
  SYSTEM,
  type ModelAttempt,
  type ModelDecision
} from "./model.js";
import type { GameStore } from "./state.js";
import type {
  WalletGateway,
  WalletHistory,
  WalletPayment
} from "./wallet.js";

class AgentError extends Data.TaggedError("AgentError")<{
  readonly cause: unknown;
}> {}

const REPLY_PREFIX = "reply|";
const RELEASE_PREFIX = "release|";
const REFUND_PREFIX = "refund|";
const PLAYER_PREFIX = "zug|1|";
const MODEL_RETRY_MS = 60_000;
const loggedPayoutFailures = new Map<string, string>();
let modelUnavailableUntil = 0;

function attemptsBefore(attempts: readonly AttemptRecord[], height: number): number {
  let count = 0;
  for (const attempt of attempts) {
    if (attempt.blockHeight < height) count += 1;
    else break;
  }
  return count;
}

function toModelAttempt(attempt: AttemptRecord): ModelAttempt {
  return {
    id: attempt.id,
    message: attempt.message,
    replyAddress: attempt.replyAddress,
    amountZat: attempt.amountZat,
    quoteHeight: attempt.quoteHeight
  };
}

function addBroadcast(
  store: GameStore,
  gameId: string,
  existing: ReadonlyMap<string, BroadcastRecord>,
  broadcast: BroadcastRecord
): void {
  if (existing.has(broadcast.txid)) return;
  store.upsertBroadcast(gameId, broadcast);
}

function scanAttempts(
  config: Config,
  store: GameStore,
  game: GameRecord,
  history: readonly WalletHistory[]
): GameRecord {
  if (game.status !== "open") return game;
  const notes = history
    .flatMap((entry) => entry.notes)
    .sort((left, right) => left.blockHeight - right.blockHeight || left.outputIndex - right.outputIndex);
  const attempts = [...store.listAttempts(game.id)];
  const knownAttemptIds = new Set(attempts.map((attempt) => attempt.id));
  const broadcasts = new Map(
    store.listBroadcasts(game.id).map((broadcast) => [broadcast.txid, broadcast])
  );
  let current = game;
  for (const note of notes) {
    const id = `${note.txid}:${String(note.outputIndex)}`;
    if (note.memo.startsWith(PLAYER_PREFIX)) {
      if (knownAttemptIds.has(id)) continue;
      let memo;
      try {
        memo = parseMemo(new TextEncoder().encode(note.memo));
      } catch {
        continue;
      }
      if (validateAddress(memo.replyAddress, config.network) !== null) continue;
      const fee = gameFeeAt(current.rules, attemptsBefore(attempts, memo.quoteHeight));
      if (note.valueZat < fee) continue;
      if (note.blockHeight < memo.quoteHeight) continue;
      if (note.blockHeight - memo.quoteHeight > current.rules.graceBlocks) continue;
      const attempt: AttemptRecord = {
        id,
        txid: note.txid,
        outputIndex: note.outputIndex,
        blockHeight: note.blockHeight,
        amountZat: note.valueZat.toString(),
        quoteHeight: memo.quoteHeight,
        message: memo.message,
        replyAddress: memo.replyAddress,
        receivedAt: Date.now()
      };
      attempts.push(attempt);
      knownAttemptIds.add(id);
      store.insertAttempt(current.id, attempt, false);
      continue;
    }
    if (note.memo.startsWith(REPLY_PREFIX)) {
      addBroadcast(store, current.id, broadcasts, {
        txid: note.txid,
        blockHeight: note.blockHeight,
        body: note.memo.slice(REPLY_PREFIX.length),
        createdAt: Date.now(),
        kind: "reply"
      });
      broadcasts.set(note.txid, {
        txid: note.txid,
        blockHeight: note.blockHeight,
        body: note.memo.slice(REPLY_PREFIX.length),
        createdAt: Date.now(),
        kind: "reply"
      });
      continue;
    }
    if (note.memo.startsWith(RELEASE_PREFIX)) {
      const attemptId = note.memo.slice(RELEASE_PREFIX.length);
      addBroadcast(store, current.id, broadcasts, {
        txid: note.txid,
        blockHeight: note.blockHeight,
        body: attemptId,
        createdAt: Date.now(),
        kind: "release"
      });
      if (current.season.status === "open" && attemptId.length > 0) {
        current = {
          ...current,
          status: "closed",
          closedAt: current.closedAt ?? Date.now(),
          season: {
            ...current.season,
            status: "closed",
            winningAttemptId: attemptId,
            payoutAddress: note.address,
            payoutAmountZat: note.valueZat.toString(),
            payoutTxid: note.txid
          },
          pendingAction: null
        };
        store.saveGame(current);
      }
      continue;
    }
    if (note.memo.startsWith(REFUND_PREFIX)) {
      addBroadcast(store, current.id, broadcasts, {
        txid: note.txid,
        blockHeight: note.blockHeight,
        body: note.memo.slice(REFUND_PREFIX.length),
        createdAt: Date.now(),
        kind: "refund"
      });
    }
  }
  return current;
}

function scanFunding(
  store: GameStore,
  game: GameRecord,
  history: readonly WalletHistory[]
): GameRecord {
  if (game.status !== "awaiting_funding") return game;
  const notes = history
    .flatMap((entry) => entry.notes)
    .sort((left, right) => left.blockHeight - right.blockHeight || left.outputIndex - right.outputIndex);
  let funded = 0n;
  let found = false;
  for (const note of notes) {
    const gameId = parseFundingMemo(note.memo);
    if (gameId !== game.id) continue;
    found = true;
    funded += note.valueZat;
  }
  if (!found) return game;
  const target = parseZatoshis(BigInt(game.rules.fundingTargetZat));
  if (funded < target) return game;
  const opened: GameRecord = {
    ...game,
    status: "open",
    prizeZat: funded.toString(),
    openedAt: Date.now()
  };
  store.saveGame(opened);
  return opened;
}

function payoutSeason(
  game: GameRecord,
  winnerAttemptId: string,
  winnerAmountZat: Zatoshis,
  winnerTxid: string | null,
  organizerAmountZat: Zatoshis | null
): SeasonRecord {
  if (game.rules.poolGrows) {
    return {
      ...game.season,
      status: "closed",
      winningAttemptId: winnerAttemptId,
      payoutAddress: null,
      payoutAmountZat: winnerAmountZat.toString(),
      payoutTxid: winnerTxid
    };
  }
  return {
    ...game.season,
    status: "closed",
    winningAttemptId: winnerAttemptId,
    payoutAmountZat: winnerAmountZat.toString(),
    payoutTxid: winnerTxid,
    organizerPayoutAddress: game.organizerAddress,
    organizerPayoutAmountZat: organizerAmountZat?.toString() ?? "0",
    organizerPayoutTxid: winnerTxid
  };
}

async function executePendingAction(
  config: Config,
  wallet: WalletGateway,
  store: GameStore,
  game: GameRecord
): Promise<GameRecord> {
  const action = game.pendingAction;
  if (action === null) return game;
  const networkFeeZat = networkFeeReserve(config.network);
  const balance = await wallet.balance(game.accountId);
  if (action.kind === "refund") {
    if (balance.spendable <= networkFeeZat + DUST_FLOOR_ZAT) return game;
    const available = parseZatoshis(balance.spendable - networkFeeZat - DUST_FLOOR_ZAT);
    const amount = parseZatoshis(BigInt(action.amountZat));
    if (available < amount) return game;
    if (amount <= 0n) return game;
    const txid = await wallet.send(
      game.accountId,
      `${REFUND_PREFIX}${game.id}`,
      amount,
      action.address,
      `refund-${game.id}`
    );
    loggedPayoutFailures.delete(game.id);
    const cancelled: GameRecord = {
      ...game,
      status: "cancelled",
      closedAt: Date.now(),
      pendingAction: null,
      season: {
        ...game.season,
        status: "closed",
        refundAddress: action.address,
        refundAmountZat: amount.toString(),
        refundTxid: txid
      }
    };
    store.saveGame(cancelled);
    return cancelled;
  }
  const attempts = store.listAttempts(game.id);
  const target = attempts.find((attempt) => attempt.id === action.attemptId);
  if (target === undefined) {
    const cleared: GameRecord = { ...game, pendingAction: null };
    store.saveGame(cleared);
    return cleared;
  }
  const fixedPrize = game.rules.poolGrows
    ? parseZatoshis(0n)
    : parseZatoshis(BigInt(game.prizeZat ?? game.rules.fundingTargetZat));
  const payout = evaluateSplitPayout(
    {
      phase: "execute",
      now: Date.now(),
      season: {
        status: game.season.status,
        sealedAttempts: attempts.length,
        hasPayout: false,
        hasPendingRequest: true
      },
      attempt: {
        id: target.id,
        status: "sealed",
        replyAddress: target.replyAddress
      },
      noteReplyAddress: action.address,
      spendableZat: parseZatoshis(balance.spendable),
      networkFeeZat,
      requestedAt: action.requestedAt
    },
    {
      minSealedAttempts: game.rules.minAttempts,
      dustFloorZat: DUST_FLOOR_ZAT,
      delayMs: game.rules.releaseDelayMs
    },
    { poolGrows: game.rules.poolGrows, fixedPrizeZat: fixedPrize }
  );
  if (!payout.ok) {
    const key = `${String(action.requestedAt)}:${payout.reason}`;
    if (loggedPayoutFailures.get(game.id) !== key) {
      loggedPayoutFailures.set(game.id, key);
      console.error(`release check failed for ${game.id}: ${payout.reason}`);
    }
    return game;
  }
  const payments: WalletPayment[] = [
    {
      to: target.replyAddress,
      amountZat: payout.winnerAmountZat,
      memo: `${RELEASE_PREFIX}${target.id}`
    }
  ];
  if (!game.rules.poolGrows && payout.organizerAmountZat > 0n) {
    if (game.organizerAddress === null) throw new Error("Organizer address missing");
    payments.push({
      to: game.organizerAddress,
      amountZat: payout.organizerAmountZat,
      memo: null
    });
  }
  const txid = await wallet.sendPayments(
    game.accountId,
    payments,
    game.id === "zug" ? `release-${target.id}` : `release-${game.id}-${target.id}`
  );
  loggedPayoutFailures.delete(game.id);
  const closed: GameRecord = {
    ...game,
    status: "closed",
    closedAt: Date.now(),
    pendingAction: null,
    season: {
      ...payoutSeason(
        game,
        target.id,
        payout.winnerAmountZat,
        txid,
        game.rules.poolGrows ? null : payout.organizerAmountZat
      ),
      payoutAddress: target.replyAddress
    }
  };
  store.saveGame(closed);
  return closed;
}

async function processGuardianAttempt(
  config: Config,
  wallet: WalletGateway,
  store: GameStore,
  game: GameRecord,
  attempt: AttemptRecord
): Promise<GameRecord> {
  if (Date.now() < modelUnavailableUntil) return game;
  const balance = await wallet.balance(game.accountId);
  const attempts = store.listAttempts(game.id);
  const index = attempts.findIndex((item) => item.id === attempt.id);
  const history = attempts.slice(Math.max(0, index - 12), index).map(toModelAttempt);
  const broadcasts = store.listBroadcasts(game.id);
  let decision: ModelDecision;
  try {
    decision = await decide(
      config,
      {
        potZat: balance.total.toString(),
        feeZat: gameFeeAt(game.rules, attempts.length).toString(),
        attempt: toModelAttempt(attempt),
        history,
        replies: broadcasts.slice(-8).map((broadcast) => broadcast.body)
      },
      game.id === "zug" ? SYSTEM : renderGamePrompt(game.rules.prompt)
    );
    modelUnavailableUntil = 0;
  } catch (error) {
    modelUnavailableUntil = Date.now() + MODEL_RETRY_MS;
    console.error(`model unavailable; pausing AI replies for ${String(MODEL_RETRY_MS / 1000)}s`, error);
    throw error;
  }
  if (decision.reply !== null) {
    await wallet.send(
      game.accountId,
      `${REPLY_PREFIX}${decision.reply}`,
      1n,
      game.vaultAddress,
      game.id === "zug" ? `reply-${attempt.id}` : `reply-${game.id}-${attempt.id}`
    );
  }
  if (decision.releaseAttemptId !== null) {
    const target = attempts.find((item) => item.id === decision.releaseAttemptId);
    if (target !== undefined) {
      const networkFeeZat = networkFeeReserve(config.network);
      const replyCost = decision.reply === null ? parseZatoshis(0n) : networkFeeZat + 1n;
      const fixedPrize = game.rules.poolGrows
        ? parseZatoshis(0n)
        : parseZatoshis(BigInt(game.prizeZat ?? game.rules.fundingTargetZat));
      const payout = evaluateSplitPayout(
        {
          phase: "request",
          now: Date.now(),
          season: {
            status: game.season.status,
            sealedAttempts: attempts.length,
            hasPayout: false,
            hasPendingRequest: false
          },
          attempt: {
            id: target.id,
            status: "sealed",
            replyAddress: target.replyAddress
          },
          noteReplyAddress: target.replyAddress,
          spendableZat: parseZatoshis(balance.spendable),
          networkFeeZat: parseZatoshis(networkFeeZat + replyCost),
          requestedAt: null
        },
        {
          minSealedAttempts: game.rules.minAttempts,
          dustFloorZat: DUST_FLOOR_ZAT,
          delayMs: game.rules.releaseDelayMs
        },
        { poolGrows: game.rules.poolGrows, fixedPrizeZat: fixedPrize }
      );
      if (payout.ok) {
        const pending: PendingActionRecord = {
          kind: "release",
          attemptId: target.id,
          address: target.replyAddress,
          requestedAt: Date.now()
        };
        const next = { ...game, pendingAction: pending };
        store.transaction(() => {
          store.saveGame(next);
          store.markAttemptProcessed(game.id, attempt.id);
        });
        return next;
      }
    }
  }
  store.markAttemptProcessed(game.id, attempt.id);
  return game;
}

function processNumberAttempt(
  store: GameStore,
  game: GameRecord,
  attempt: AttemptRecord
): GameRecord {
  const range = game.rules.range;
  if (range === null || game.secretNumber === null) throw new Error("Number game is missing its secret");
  const result = evaluateGuess(range, game.secretNumber, attempt.message);
  const localId = `local:${game.id}:${attempt.id}:${result.kind}`;
  const broadcast: BroadcastRecord = {
    txid: localId,
    blockHeight: attempt.blockHeight,
    body: result.reply,
    createdAt: Date.now(),
    kind: "hint"
  };
  if (result.kind !== "correct") {
    store.transaction(() => {
      store.upsertBroadcast(game.id, broadcast);
      store.markAttemptProcessed(game.id, attempt.id);
    });
    return game;
  }
  const pending: PendingActionRecord = {
    kind: "release",
    attemptId: attempt.id,
    address: attempt.replyAddress,
    requestedAt: Date.now()
  };
  const won: GameRecord = {
    ...game,
    pendingAction: pending,
    revealNumber: game.secretNumber,
    revealSalt: game.secretSalt,
    revealedAt: Date.now()
  };
  store.transaction(() => {
    store.saveGame(won);
    store.upsertBroadcast(game.id, broadcast);
    store.markAttemptProcessed(game.id, attempt.id);
  });
  return won;
}

async function processGame(
  config: Config,
  wallet: WalletGateway,
  store: GameStore,
  game: GameRecord
): Promise<void> {
  const history = await wallet.history(game.accountId);
  let current = scanFunding(store, game, history);
  if (current.status === "awaiting_funding") return;
  current = scanAttempts(config, store, current, history);
  if (current.pendingAction !== null) {
    current = await executePendingAction(config, wallet, store, current);
    if (current.status !== "open" || current.pendingAction !== null) return;
  }
  if (current.status !== "open") return;
  const fresh = store.listUnprocessedAttempts(current.id);
  for (const attempt of fresh) {
    if (current.status !== "open" || current.pendingAction !== null) break;
    if (current.template === "guardian") {
      current = await processGuardianAttempt(config, wallet, store, current, attempt);
    } else {
      current = processNumberAttempt(store, current, attempt);
    }
  }
}

export async function runAgentStep(
  config: Config,
  wallet: WalletGateway,
  store: GameStore
): Promise<void> {
  await wallet.sync();
  for (const game of store.listAgentGames()) {
    try {
      await processGame(config, wallet, store, game);
    } catch (error) {
      console.error(`game step failed for ${game.id}`, error);
    }
  }
}

export function runAgent(
  config: Config,
  wallet: WalletGateway,
  store: GameStore
): Effect.Effect<never> {
  return Effect.forever(
    Effect.gen(function* () {
      yield* Effect.tryPromise({
        try: () => runAgentStep(config, wallet, store),
        catch: (cause) => new AgentError({ cause })
      }).pipe(
        Effect.catchTag("AgentError", (error) => Effect.logError(error))
      );
      yield* Effect.sleep("3 seconds");
    })
  );
}
