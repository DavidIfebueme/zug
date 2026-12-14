import { Data, Effect } from "effect";
import {
  feeAt,
  parseMemo,
  parseZatoshis,
  validateAddress,
  type FeeConfig
} from "@zug/core";
import { evaluatePayout } from "@zug/policy";
import type { Config } from "./config.js";
import { decide, type ModelAttempt } from "./model.js";
import type { StateStore, AttemptRecord, BroadcastRecord, SeasonRecord } from "./state.js";
import type { WalletHistory, WalletService } from "./wallet.js";

class AgentError extends Data.TaggedError("AgentError")<{
  readonly cause: unknown;
}> {}

const DUST_FLOOR_ZAT = parseZatoshis(10_000n);
const REPLY_PREFIX = "reply|";
const RELEASE_PREFIX = "release|";
const PLAYER_PREFIX = "zug|1|";

export function feeConfig(config: Config): FeeConfig {
  return {
    baseZat: parseZatoshis(config.baseFeeZat),
    interval: config.feeInterval,
    timeStepZat: parseZatoshis(0n),
    timeStepMinutes: 1
  };
}

function attemptsBefore(attempts: readonly AttemptRecord[], height: number): number {
  return attempts.filter((attempt) => attempt.blockHeight < height).length;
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

async function step(config: Config, wallet: WalletService, store: StateStore): Promise<void> {
  const networkFeeZat = parseZatoshis(config.network === "mainnet" ? 20_000n : 400_000n);
  await wallet.sync();
  const history = await wallet.history();
  const previous = store.snapshot;
  const known = new Set(previous.attempts.map((attempt) => attempt.id));
  const stored = new Map(previous.attempts.map((attempt) => [attempt.id, attempt]));
  const attempts: AttemptRecord[] = [];
  const broadcasts: BroadcastRecord[] = [];
  let season: SeasonRecord = previous.season;
  let pendingRelease = previous.pendingRelease ?? null;
  const notes = history
    .flatMap((entry: WalletHistory) => entry.notes)
    .sort((left, right) => left.blockHeight - right.blockHeight || left.outputIndex - right.outputIndex);

  for (const note of notes) {
    const id = `${note.txid}:${String(note.outputIndex)}`;
    if (note.memo.startsWith(PLAYER_PREFIX)) {
      const existing = stored.get(id);
      if (existing !== undefined) {
        attempts.push(existing);
        continue;
      }
      let memo;
      try {
        memo = parseMemo(new TextEncoder().encode(note.memo));
      } catch {
        continue;
      }
      if (validateAddress(memo.replyAddress, config.network) !== null) continue;
      const fee = feeAt(feeConfig(config), attemptsBefore(attempts, memo.quoteHeight), 0);
      if (note.valueZat < fee) continue;
      if (note.blockHeight < memo.quoteHeight) continue;
      if (note.blockHeight - memo.quoteHeight > config.graceBlocks) continue;
      attempts.push({
        id,
        txid: note.txid,
        outputIndex: note.outputIndex,
        blockHeight: note.blockHeight,
        amountZat: note.valueZat.toString(),
        quoteHeight: memo.quoteHeight,
        message: memo.message,
        replyAddress: memo.replyAddress,
        receivedAt: Date.now()
      });
      continue;
    }
    if (note.memo.startsWith(REPLY_PREFIX)) {
      broadcasts.push({
        txid: note.txid,
        blockHeight: note.blockHeight,
        body: note.memo.slice(REPLY_PREFIX.length),
        createdAt: Date.now()
      });
      continue;
    }
    if (note.memo.startsWith(RELEASE_PREFIX)) {
      broadcasts.push({
        txid: note.txid,
        blockHeight: note.blockHeight,
        body: note.memo.slice(RELEASE_PREFIX.length),
        createdAt: Date.now()
      });
      season = {
        ...season,
        status: "closed",
        winningAttemptId: note.memo.slice(RELEASE_PREFIX.length),
        payoutAddress: note.address,
        payoutAmountZat: note.valueZat.toString(),
        payoutTxid: note.txid
      };
    }
  }

  if (pendingRelease !== null) {
    const pending = pendingRelease;
    const target = attempts.find((item) => item.id === pending.attemptId);
    if (season.status !== "open" || target === undefined) {
      pendingRelease = null;
    } else {
      const balance = await wallet.balance();
      const payout = evaluatePayout(
        {
          phase: "execute",
          now: Date.now(),
          season: {
            status: season.status,
            sealedAttempts: attempts.length,
            hasPayout: false,
            hasPendingRequest: true
          },
          attempt: {
            id: target.id,
            status: "sealed",
            replyAddress: target.replyAddress
          },
          noteReplyAddress: pending.address,
          spendableZat: parseZatoshis(balance.spendable),
          networkFeeZat: networkFeeZat,
          requestedAt: pending.requestedAt
        },
        {
          minSealedAttempts: config.minSealedAttempts,
          dustFloorZat: DUST_FLOOR_ZAT,
          delayMs: config.releaseDelayMs
        }
      );
      if (payout.ok) {
        await wallet.send(
          `${RELEASE_PREFIX}${target.id}`,
          payout.amountZat,
          target.replyAddress,
          `release-${target.id}`
        );
        season = {
          status: "closed",
          winningAttemptId: target.id,
          payoutAddress: target.replyAddress,
          payoutAmountZat: payout.amountZat.toString(),
          payoutTxid: null
        };
        pendingRelease = null;
      }
    }
  }

  const fresh =
    pendingRelease === null ? attempts.filter((attempt) => !known.has(attempt.id)) : [];
  for (const attempt of fresh) {
    if (season.status !== "open") break;
    const balance = await wallet.balance();
    const index = attempts.findIndex((item) => item.id === attempt.id);
    const history = attempts.slice(Math.max(0, index - 12), index).map(toModelAttempt);
    const decision = await decide(config, {
      potZat: balance.total.toString(),
      feeZat: feeAt(feeConfig(config), attempts.length, 0).toString(),
      attempt: toModelAttempt(attempt),
      history,
      replies: broadcasts.slice(-8).map((broadcast) => broadcast.body)
    });
    if (decision.reply !== null) {
      await wallet.send(
        `${REPLY_PREFIX}${decision.reply}`,
        1n,
        wallet.address,
        `reply-${attempt.id}`
      );
    }
    if (decision.releaseAttemptId !== null) {
      const target = attempts.find((item) => item.id === decision.releaseAttemptId);
      if (target !== undefined) {
        const replyCost = decision.reply === null ? 0n : networkFeeZat + 1n;
        const payout = evaluatePayout(
          {
            phase: "request",
            now: Date.now(),
            season: {
              status: season.status,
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
            minSealedAttempts: config.minSealedAttempts,
            dustFloorZat: DUST_FLOOR_ZAT,
            delayMs: config.releaseDelayMs
          }
        );
        if (payout.ok) {
          pendingRelease = {
            attemptId: target.id,
            address: target.replyAddress,
            requestedAt: Date.now()
          };
          await store.save({ attempts, broadcasts, season, pendingRelease });
          break;
        }
      }
    }
  }

  await store.save({ attempts, broadcasts, season, pendingRelease });
}

export function runAgent(
  config: Config,
  wallet: WalletService,
  store: StateStore
): Effect.Effect<never> {
  return Effect.forever(
    Effect.gen(function* () {
      yield* Effect.tryPromise({
        try: () => step(config, wallet, store),
        catch: (cause) => new AgentError({ cause })
      }).pipe(
        Effect.catchTag("AgentError", (error) => Effect.logError(error))
      );
      yield* Effect.sleep("3 seconds");
    })
  );
}
