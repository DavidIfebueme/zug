import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AttemptRecord,
  BroadcastRecord,
  CredentialRecord,
  GameRecord,
  GameStatus,
  GameTemplate,
  OrganizerRecord,
  PendingActionRecord,
  SeasonRecord
} from "./game-types.js";
import type { LegacyState } from "./game-types.js";

interface GameRow {
  readonly id: string;
  readonly organizer_id: string | null;
  readonly title: string;
  readonly template: string;
  readonly status: string;
  readonly rules_json: string;
  readonly organizer_address: string | null;
  readonly vault_address: string;
  readonly ufvk: string;
  readonly account_id: string;
  readonly account_index: number;
  readonly prompt_hash: string | null;
  readonly config_hash: string;
  readonly prize_zat: string | null;
  readonly secret_number: number | null;
  readonly secret_salt: string | null;
  readonly commitment: string | null;
  readonly reveal_number: number | null;
  readonly reveal_salt: string | null;
  readonly revealed_at: number | null;
  readonly season_json: string;
  readonly pending_action_json: string | null;
  readonly created_at: number;
  readonly opened_at: number | null;
  readonly closed_at: number | null;
}

interface AttemptRow {
  readonly id: string;
  readonly txid: string;
  readonly output_index: number;
  readonly block_height: number;
  readonly amount_zat: string;
  readonly quote_height: number;
  readonly message: string;
  readonly reply_address: string;
  readonly received_at: number;
}

interface BroadcastRow {
  readonly txid: string;
  readonly block_height: number;
  readonly body: string;
  readonly created_at: number;
  readonly kind: string;
}

interface OrganizerRow {
  readonly id: string;
  readonly handle: string;
  readonly display_name: string;
  readonly created_at: number;
}

interface CredentialRow {
  readonly id: string;
  readonly organizer_id: string;
  readonly public_key: string;
  readonly counter: number;
  readonly transports_json: string;
  readonly created_at: number;
}

function rowToGame(row: GameRow): GameRecord {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    title: row.title,
    template: row.template as GameTemplate,
    status: row.status as GameStatus,
    rules: JSON.parse(row.rules_json) as GameRecord["rules"],
    organizerAddress: row.organizer_address,
    vaultAddress: row.vault_address,
    ufvk: row.ufvk,
    accountId: row.account_id,
    accountIndex: row.account_index,
    promptHash: row.prompt_hash,
    configHash: row.config_hash,
    prizeZat: row.prize_zat,
    secretNumber: row.secret_number,
    secretSalt: row.secret_salt,
    commitment: row.commitment,
    revealNumber: row.reveal_number,
    revealSalt: row.reveal_salt,
    revealedAt: row.revealed_at,
    season: JSON.parse(row.season_json) as SeasonRecord,
    pendingAction: row.pending_action_json === null
      ? null
      : (JSON.parse(row.pending_action_json) as PendingActionRecord),
    createdAt: row.created_at,
    openedAt: row.opened_at,
    closedAt: row.closed_at
  };
}

function rowToAttempt(row: AttemptRow): AttemptRecord {
  return {
    id: row.id,
    txid: row.txid,
    outputIndex: row.output_index,
    blockHeight: row.block_height,
    amountZat: row.amount_zat,
    quoteHeight: row.quote_height,
    message: row.message,
    replyAddress: row.reply_address,
    receivedAt: row.received_at
  };
}

function rowToBroadcast(row: BroadcastRow): BroadcastRecord {
  return {
    txid: row.txid,
    blockHeight: row.block_height,
    body: row.body,
    createdAt: row.created_at,
    kind: row.kind as BroadcastRecord["kind"]
  };
}

export class GameStore {
  private constructor(private readonly db: DatabaseSync) {}

  static open(path: string): GameStore {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    const db = new DatabaseSync(path);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    const store = new GameStore(db);
    store.migrate();
    return store;
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS organizers (
        id TEXT PRIMARY KEY,
        handle TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS credentials (
        id TEXT PRIMARY KEY,
        organizer_id TEXT NOT NULL REFERENCES organizers(id),
        public_key TEXT NOT NULL,
        counter INTEGER NOT NULL,
        transports_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS webauthn_challenges (
        organizer_id TEXT NOT NULL,
        purpose TEXT NOT NULL,
        challenge TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (organizer_id, purpose)
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        organizer_id TEXT NOT NULL REFERENCES organizers(id),
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS games (
        id TEXT PRIMARY KEY,
        organizer_id TEXT,
        title TEXT NOT NULL,
        template TEXT NOT NULL,
        status TEXT NOT NULL,
        rules_json TEXT NOT NULL,
        organizer_address TEXT,
        vault_address TEXT NOT NULL,
        ufvk TEXT NOT NULL,
        account_id TEXT NOT NULL,
        account_index INTEGER NOT NULL,
        prompt_hash TEXT,
        config_hash TEXT NOT NULL,
        prize_zat TEXT,
        secret_number INTEGER,
        secret_salt TEXT,
        commitment TEXT,
        reveal_number INTEGER,
        reveal_salt TEXT,
        revealed_at INTEGER,
        season_json TEXT NOT NULL,
        pending_action_json TEXT,
        created_at INTEGER NOT NULL,
        opened_at INTEGER,
        closed_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS attempts (
        game_id TEXT NOT NULL REFERENCES games(id),
        id TEXT NOT NULL,
        txid TEXT NOT NULL,
        output_index INTEGER NOT NULL,
        block_height INTEGER NOT NULL,
        amount_zat TEXT NOT NULL,
        quote_height INTEGER NOT NULL,
        message TEXT NOT NULL,
        reply_address TEXT NOT NULL,
        received_at INTEGER NOT NULL,
        processed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (game_id, id)
      );
      CREATE TABLE IF NOT EXISTS broadcasts (
        game_id TEXT NOT NULL REFERENCES games(id),
        txid TEXT NOT NULL,
        block_height INTEGER NOT NULL,
        body TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        kind TEXT NOT NULL DEFAULT 'reply',
        PRIMARY KEY (game_id, txid)
      );
    `);
  }

  transaction<T>(action: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = action();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getMeta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
      | { readonly value: string }
      | undefined;
    return row?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.db.prepare(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(key, value);
  }

  getGame(id: string): GameRecord | null {
    const row = this.db.prepare("SELECT * FROM games WHERE id = ?").get(id) as GameRow | undefined;
    return row === undefined ? null : rowToGame(row);
  }

  listGames(): readonly GameRecord[] {
    const rows = this.db.prepare("SELECT * FROM games ORDER BY created_at ASC").all() as unknown as GameRow[];
    return rows.map(rowToGame);
  }

  listAgentGames(): readonly GameRecord[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM games WHERE status IN ('awaiting_funding', 'open', 'cancelling') ORDER BY created_at ASC"
      )
      .all() as unknown as GameRow[];
    return rows.map(rowToGame);
  }

  countActiveGames(): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM games WHERE organizer_id IS NOT NULL AND status IN ('open', 'cancelling')"
      )
      .get() as { readonly count: number };
    return row.count;
  }

  countAwaitingGames(): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM games WHERE organizer_id IS NOT NULL AND status = 'awaiting_funding'"
      )
      .get() as { readonly count: number };
    return row.count;
  }

  countOrganizerGames(organizerId: string): number {
    const row = this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM games WHERE organizer_id = ? AND status IN ('awaiting_funding', 'open', 'cancelling')"
      )
      .get(organizerId) as { readonly count: number };
    return row.count;
  }

  insertGame(game: GameRecord): void {
    this.db.prepare(`
      INSERT INTO games (
        id, organizer_id, title, template, status, rules_json, organizer_address,
        vault_address, ufvk, account_id, account_index, prompt_hash, config_hash,
        prize_zat, secret_number, secret_salt, commitment, reveal_number, reveal_salt,
        revealed_at, season_json, pending_action_json, created_at, opened_at, closed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      game.id,
      game.organizerId,
      game.title,
      game.template,
      game.status,
      JSON.stringify(game.rules),
      game.organizerAddress,
      game.vaultAddress,
      game.ufvk,
      game.accountId,
      game.accountIndex,
      game.promptHash,
      game.configHash,
      game.prizeZat,
      game.secretNumber,
      game.secretSalt,
      game.commitment,
      game.revealNumber,
      game.revealSalt,
      game.revealedAt,
      JSON.stringify(game.season),
      game.pendingAction === null ? null : JSON.stringify(game.pendingAction),
      game.createdAt,
      game.openedAt,
      game.closedAt
    );
  }

  saveGame(game: GameRecord): void {
    this.db.prepare(`
      UPDATE games SET
        title = ?, status = ?, rules_json = ?, organizer_address = ?, vault_address = ?,
        ufvk = ?, account_id = ?, account_index = ?, prompt_hash = ?, config_hash = ?,
        prize_zat = ?, secret_number = ?, secret_salt = ?, commitment = ?, reveal_number = ?,
        reveal_salt = ?, revealed_at = ?, season_json = ?, pending_action_json = ?,
        opened_at = ?, closed_at = ?
      WHERE id = ?
    `).run(
      game.title,
      game.status,
      JSON.stringify(game.rules),
      game.organizerAddress,
      game.vaultAddress,
      game.ufvk,
      game.accountId,
      game.accountIndex,
      game.promptHash,
      game.configHash,
      game.prizeZat,
      game.secretNumber,
      game.secretSalt,
      game.commitment,
      game.revealNumber,
      game.revealSalt,
      game.revealedAt,
      JSON.stringify(game.season),
      game.pendingAction === null ? null : JSON.stringify(game.pendingAction),
      game.openedAt,
      game.closedAt,
      game.id
    );
  }

  listAttempts(gameId: string): readonly AttemptRecord[] {
    const rows = this.db
      .prepare(
        "SELECT id, txid, output_index, block_height, amount_zat, quote_height, message, reply_address, received_at FROM attempts WHERE game_id = ? ORDER BY block_height ASC, output_index ASC"
      )
      .all(gameId) as unknown as AttemptRow[];
    return rows.map(rowToAttempt);
  }

  listUnprocessedAttempts(gameId: string): readonly AttemptRecord[] {
    const rows = this.db
      .prepare(
        "SELECT id, txid, output_index, block_height, amount_zat, quote_height, message, reply_address, received_at FROM attempts WHERE game_id = ? AND processed = 0 ORDER BY block_height ASC, output_index ASC"
      )
      .all(gameId) as unknown as AttemptRow[];
    return rows.map(rowToAttempt);
  }

  insertAttempt(gameId: string, attempt: AttemptRecord, processed: boolean): void {
    this.db.prepare(`
      INSERT INTO attempts (
        game_id, id, txid, output_index, block_height, amount_zat, quote_height,
        message, reply_address, received_at, processed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(game_id, id) DO NOTHING
    `).run(
      gameId,
      attempt.id,
      attempt.txid,
      attempt.outputIndex,
      attempt.blockHeight,
      attempt.amountZat,
      attempt.quoteHeight,
      attempt.message,
      attempt.replyAddress,
      attempt.receivedAt,
      processed ? 1 : 0
    );
  }

  markAttemptProcessed(gameId: string, attemptId: string): void {
    this.db
      .prepare("UPDATE attempts SET processed = 1 WHERE game_id = ? AND id = ?")
      .run(gameId, attemptId);
  }

  hasAttempts(gameId: string): boolean {
    const row = this.db
      .prepare("SELECT COUNT(*) AS count FROM attempts WHERE game_id = ?")
      .get(gameId) as { readonly count: number };
    return row.count > 0;
  }

  listBroadcasts(gameId: string): readonly BroadcastRecord[] {
    const rows = this.db
      .prepare(
        "SELECT txid, block_height, body, created_at, kind FROM broadcasts WHERE game_id = ? ORDER BY block_height ASC, created_at ASC"
      )
      .all(gameId) as unknown as BroadcastRow[];
    return rows.map(rowToBroadcast);
  }

  upsertBroadcast(gameId: string, broadcast: BroadcastRecord): void {
    this.db.prepare(`
      INSERT INTO broadcasts (game_id, txid, block_height, body, created_at, kind)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(game_id, txid) DO UPDATE SET
        block_height = excluded.block_height,
        body = excluded.body,
        kind = excluded.kind
    `).run(
      gameId,
      broadcast.txid,
      broadcast.blockHeight,
      broadcast.body,
      broadcast.createdAt,
      broadcast.kind
    );
  }

  importLegacy(game: GameRecord, legacy: LegacyState): void {
    this.transaction(() => {
      this.saveGame(game);
      for (const attempt of legacy.attempts) {
        this.insertAttempt(game.id, attempt, true);
      }
      for (const broadcast of legacy.broadcasts) {
        this.upsertBroadcast(game.id, { ...broadcast, kind: "reply" });
      }
      this.setMeta(`legacy_imported:${game.id}`, "1");
    });
  }

  createOrganizer(organizer: OrganizerRecord): void {
    this.db
      .prepare("INSERT INTO organizers (id, handle, display_name, created_at) VALUES (?, ?, ?, ?)")
      .run(organizer.id, organizer.handle, organizer.displayName, organizer.createdAt);
  }

  getOrganizer(id: string): OrganizerRecord | null {
    const row = this.db.prepare("SELECT * FROM organizers WHERE id = ?").get(id) as
      | OrganizerRow
      | undefined;
    return row === undefined
      ? null
      : {
          id: row.id,
          handle: row.handle,
          displayName: row.display_name,
          createdAt: row.created_at
        };
  }

  getOrganizerByHandle(handle: string): OrganizerRecord | null {
    const row = this.db.prepare("SELECT * FROM organizers WHERE handle = ?").get(handle) as
      | OrganizerRow
      | undefined;
    return row === undefined
      ? null
      : {
          id: row.id,
          handle: row.handle,
          displayName: row.display_name,
          createdAt: row.created_at
        };
  }

  listCredentials(organizerId: string): readonly CredentialRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM credentials WHERE organizer_id = ? ORDER BY created_at ASC")
      .all(organizerId) as unknown as CredentialRow[];
    return rows.map((row) => ({
      id: row.id,
      organizerId: row.organizer_id,
      publicKey: row.public_key,
      counter: row.counter,
      transports: JSON.parse(row.transports_json) as readonly string[],
      createdAt: row.created_at
    }));
  }

  getCredential(id: string): CredentialRecord | null {
    const row = this.db.prepare("SELECT * FROM credentials WHERE id = ?").get(id) as
      | CredentialRow
      | undefined;
    if (row === undefined) return null;
    return {
      id: row.id,
      organizerId: row.organizer_id,
      publicKey: row.public_key,
      counter: row.counter,
      transports: JSON.parse(row.transports_json) as readonly string[],
      createdAt: row.created_at
    };
  }

  insertCredential(credential: CredentialRecord): void {
    this.db.prepare(`
      INSERT INTO credentials (id, organizer_id, public_key, counter, transports_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      credential.id,
      credential.organizerId,
      credential.publicKey,
      credential.counter,
      JSON.stringify(credential.transports),
      credential.createdAt
    );
  }

  updateCredentialCounter(id: string, counter: number): void {
    this.db.prepare("UPDATE credentials SET counter = ? WHERE id = ?").run(counter, id);
  }

  saveChallenge(
    organizerId: string,
    purpose: string,
    challenge: string,
    expiresAt: number
  ): void {
    this.db
      .prepare(`
        INSERT INTO webauthn_challenges (organizer_id, purpose, challenge, expires_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(organizer_id, purpose) DO UPDATE SET
          challenge = excluded.challenge,
          expires_at = excluded.expires_at
      `)
      .run(organizerId, purpose, challenge, expiresAt);
  }

  consumeChallenge(organizerId: string, purpose: string, now: number): string | null {
    const row = this.db
      .prepare(
        "SELECT challenge, expires_at FROM webauthn_challenges WHERE organizer_id = ? AND purpose = ?"
      )
      .get(organizerId, purpose) as
      | { readonly challenge: string; readonly expires_at: number }
      | undefined;
    this.db
      .prepare("DELETE FROM webauthn_challenges WHERE organizer_id = ? AND purpose = ?")
      .run(organizerId, purpose);
    if (row === undefined || row.expires_at < now) return null;
    return row.challenge;
  }

  createSession(tokenHash: string, organizerId: string, expiresAt: number): void {
    this.db
      .prepare("INSERT INTO sessions (token_hash, organizer_id, expires_at) VALUES (?, ?, ?)")
      .run(tokenHash, organizerId, expiresAt);
  }

  getSession(tokenHash: string, now: number): string | null {
    const row = this.db
      .prepare("SELECT organizer_id, expires_at FROM sessions WHERE token_hash = ?")
      .get(tokenHash) as
      | { readonly organizer_id: string; readonly expires_at: number }
      | undefined;
    if (row === undefined || row.expires_at < now) {
      this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return null;
    }
    return row.organizer_id;
  }

  deleteSession(tokenHash: string): void {
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  }
}
