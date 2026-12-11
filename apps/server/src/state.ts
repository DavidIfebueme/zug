import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export interface AttemptRecord {
  readonly id: string;
  readonly txid: string;
  readonly outputIndex: number;
  readonly blockHeight: number;
  readonly amountZat: string;
  readonly quoteHeight: number;
  readonly message: string;
  readonly replyAddress: string;
  readonly receivedAt: number;
}

export interface BroadcastRecord {
  readonly txid: string;
  readonly blockHeight: number;
  readonly body: string;
  readonly createdAt: number;
}

export interface SeasonRecord {
  readonly status: "open" | "closed";
  readonly winningAttemptId: string | null;
  readonly payoutAddress: string | null;
  readonly payoutAmountZat: string | null;
  readonly payoutTxid: string | null;
}

export interface PendingReleaseRecord {
  readonly attemptId: string;
  readonly address: string;
  readonly requestedAt: number;
}

export interface PersistedState {
  readonly attempts: readonly AttemptRecord[];
  readonly broadcasts: readonly BroadcastRecord[];
  readonly season: SeasonRecord;
  readonly pendingRelease: PendingReleaseRecord | null;
}

const emptySeason: SeasonRecord = {
  status: "open",
  winningAttemptId: null,
  payoutAddress: null,
  payoutAmountZat: null,
  payoutTxid: null
};

const emptyState: PersistedState = {
  attempts: [],
  broadcasts: [],
  season: emptySeason,
  pendingRelease: null
};

export class StateStore {
  private constructor(
    readonly path: string,
    private data: PersistedState
  ) {}

  static async load(path: string): Promise<StateStore> {
    try {
      const raw = await readFile(path, "utf8");
      const parsed = JSON.parse(raw) as PersistedState;
      return new StateStore(path, { ...parsed, pendingRelease: parsed.pendingRelease ?? null });
    } catch {
      return new StateStore(path, emptyState);
    }
  }

  get snapshot(): PersistedState {
    return this.data;
  }

  async save(data: PersistedState): Promise<void> {
    this.data = data;
    await mkdir(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.tmp`;
    await writeFile(temporary, JSON.stringify(data, null, 2), "utf8");
    await rename(temporary, this.path);
  }
}
