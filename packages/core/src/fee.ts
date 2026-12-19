import { parseZatoshis, type Zatoshis } from "./money.js";

export interface FeeConfig {
  readonly baseZat: Zatoshis;
  readonly interval: number;
  readonly timeStepZat: Zatoshis;
  readonly timeStepMinutes: number;
  readonly doubling?: boolean;
}

export function feeAt(config: FeeConfig, attemptsBefore: number, minutesElapsed: number): Zatoshis {
  if (!Number.isInteger(config.interval) || config.interval <= 0) {
    throw new RangeError("interval must be a positive integer");
  }
  if (!Number.isInteger(config.timeStepMinutes) || config.timeStepMinutes <= 0) {
    throw new RangeError("timeStepMinutes must be a positive integer");
  }
  if (!Number.isInteger(attemptsBefore) || attemptsBefore < 0) {
    throw new RangeError("attemptsBefore must be a non-negative integer");
  }
  if (!Number.isFinite(minutesElapsed) || minutesElapsed < 0) {
    throw new RangeError("minutesElapsed must be non-negative");
  }
  const doublings = config.doubling === false ? 0 : Math.floor(attemptsBefore / config.interval);
  const base = config.baseZat << BigInt(doublings);
  const steps = Math.floor(minutesElapsed / config.timeStepMinutes);
  return parseZatoshis(base + BigInt(steps) * config.timeStepZat);
}
