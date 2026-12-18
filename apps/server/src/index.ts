import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { Effect } from "effect";
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON
} from "@simplewebauthn/server";
import { validateAddress } from "@zug/core";
import { runAgent } from "./agent.js";
import { AuthService, SESSION_MAX_AGE_SECONDS } from "./auth.js";
import { loadConfig, type Config } from "./config.js";
import {
  configHashFor,
  gameRulesRecord,
  newGameId,
  newSalt,
  numberCommitment,
  randomNumber,
  sha256Hex
} from "./game-rules.js";
import {
  EMPTY_SEASON,
  type GameRecord,
  type LegacyState,
  type OrganizerRecord
} from "./game-types.js";
import { chooseNumber, SYSTEM } from "./model.js";
import { buildSnapshot, resolveOrganizerHandle, type SnapshotResponse } from "./snapshot.js";
import { GameStore } from "./state.js";
import { WalletService } from "./wallet.js";

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

interface WebAssets {
  readonly root: string;
  readonly index: Buffer;
}

interface AppContext {
  readonly config: Config;
  readonly wallet: WalletService;
  readonly store: GameStore;
  readonly auth: AuthService;
  readonly web: WebAssets | null;
}

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2"
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
): void {
  response.statusCode = status;
  response.setHeader("content-type", "application/json; charset=utf-8");
  for (const [key, value] of Object.entries(headers)) response.setHeader(key, value);
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  await new Promise<void>((resolvePromise, rejectPromise) => {
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 65_536) {
        rejectPromise(new HttpError(413, "Request body is too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      resolvePromise();
    });
    request.on("error", (error: Error) => {
      rejectPromise(error);
    });
  });
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (text.length === 0) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, "Request body must be JSON");
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (header === undefined) return cookies;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key.length > 0) cookies[key] = value;
  }
  return cookies;
}

function sessionToken(request: IncomingMessage): string | null {
  return parseCookies(request.headers.cookie).zug_session ?? null;
}

function requireOrganizer(request: IncomingMessage, context: AppContext): OrganizerRecord {
  const organizer = context.auth.authenticate(sessionToken(request));
  if (organizer === null) throw new HttpError(401, "Organizer login required");
  return organizer;
}

function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== "string") throw new HttpError(400, `${key} is required`);
  return value;
}

function booleanField(body: Record<string, unknown>, key: string): boolean {
  const value = body[key];
  if (typeof value !== "boolean") throw new HttpError(400, `${key} must be true or false`);
  return value;
}

function integerField(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new HttpError(400, `${key} must be a whole number`);
  }
  return value;
}

function amountField(body: Record<string, unknown>, key: string): bigint {
  const value = body[key];
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new HttpError(400, `${key} must be a whole number of zats`);
  }
  return BigInt(value);
}

function rangeField(body: Record<string, unknown>): {
  readonly min: number;
  readonly max: number;
  readonly hints: boolean;
} {
  const value = body.range;
  if (!isRecord(value)) throw new HttpError(400, "range is required");
  return {
    min: integerField(value, "min"),
    max: integerField(value, "max"),
    hints: booleanField(value, "hints")
  };
}

async function loadWeb(dir: string): Promise<WebAssets | null> {
  try {
    return { root: resolve(dir), index: await readFile(resolve(dir, "index.html")) };
  } catch {
    return null;
  }
}

async function serveWeb(
  web: WebAssets,
  pathname: string,
  method: string | undefined,
  response: ServerResponse
): Promise<void> {
  if (method !== "GET" && method !== "HEAD") {
    response.statusCode = 404;
    response.end();
    return;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    response.statusCode = 400;
    response.end();
    return;
  }
  const target = resolve(web.root, `.${decoded}`);
  const inside = target === web.root || target.startsWith(web.root + sep);
  if (!inside) {
    response.statusCode = 404;
    response.end();
    return;
  }
  const asset = target !== web.root && extname(target).length > 0;
  let body = web.index;
  let served = "index.html";
  if (asset) {
    try {
      body = await readFile(target);
      served = target;
    } catch {
      response.statusCode = 404;
      response.end();
      return;
    }
  }
  response.statusCode = 200;
  response.setHeader("content-type", contentTypes[extname(served)] ?? "application/octet-stream");
  response.setHeader(
    "cache-control",
    served.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache"
  );
  response.end(method === "HEAD" ? undefined : body);
}

function defaultRules(config: Config): GameRecord["rules"] {
  return {
    feeMode: "doubling",
    baseFeeZat: config.baseFeeZat.toString(),
    feeInterval: config.feeInterval,
    poolGrows: true,
    minAttempts: config.minSealedAttempts,
    graceBlocks: config.graceBlocks,
    releaseDelayMs: config.releaseDelayMs,
    prompt: SYSTEM,
    range: null,
    fundingTargetZat: "0"
  };
}

function ensureDefaultGame(config: Config, wallet: WalletService, store: GameStore): GameRecord {
  const account = wallet.defaultAccount;
  const rules = defaultRules(config);
  const promptHash = sha256Hex(SYSTEM);
  const configHash = configHashFor("ZUG", "guardian", rules, null);
  const existing = store.getGame("zug");
  if (existing === null) {
    const game: GameRecord = {
      id: "zug",
      organizerId: null,
      title: "ZUG",
      template: "guardian",
      status: "open",
      rules,
      organizerAddress: null,
      vaultAddress: account.address,
      ufvk: account.ufvk,
      accountId: account.accountId,
      accountIndex: account.accountIndex,
      promptHash,
      configHash,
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
    store.insertGame(game);
    return game;
  }
  const updated: GameRecord = {
    ...existing,
    rules,
    vaultAddress: account.address,
    ufvk: account.ufvk,
    accountId: account.accountId,
    accountIndex: account.accountIndex,
    promptHash,
    configHash,
    prizeZat: existing.prizeZat ?? "0"
  };
  store.saveGame(updated);
  return updated;
}

async function importLegacyGame(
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

function gameSummary(snapshot: SnapshotResponse): Record<string, unknown> {
  const game = snapshot.game;
  return {
    id: game.id,
    title: game.title,
    template: game.template,
    status: game.status,
    organizerHandle: game.organizerHandle,
    vaultAddress: snapshot.vaultAddress,
    potZat: snapshot.potZat,
    prizeZat: game.prizeZat,
    feeZat: snapshot.feeZat,
    attempts: snapshot.attempts.length,
    poolGrows: game.poolGrows,
    feeMode: game.feeMode,
    range: game.range,
    commitment: game.commitment,
    reveal: game.reveal,
    createdAt: game.createdAt,
    openedAt: game.openedAt,
    closedAt: game.closedAt
  };
}

function publicOrganizer(organizer: OrganizerRecord): Record<string, string> {
  return { id: organizer.id, handle: organizer.handle, displayName: organizer.displayName };
}

async function createGame(
  request: IncomingMessage,
  context: AppContext,
  organizer: OrganizerRecord
): Promise<Record<string, unknown>> {
  if (context.store.countActiveGames() >= context.config.maxActiveGames) {
    throw new HttpError(429, "Active game limit reached");
  }
  if (context.store.countAwaitingGames() >= context.config.maxAwaitingGames) {
    throw new HttpError(429, "Awaiting-funding game limit reached");
  }
  if (context.store.countOrganizerGames(organizer.id) >= context.config.maxGamesPerOrganizer) {
    throw new HttpError(429, "Organizer game limit reached");
  }
  const raw = await readJson(request);
  if (!isRecord(raw)) throw new HttpError(400, "Invalid request");
  const title = stringField(raw, "title").trim();
  if (title.length === 0 || title.length > 80) {
    throw new HttpError(400, "Title must be 1 to 80 characters");
  }
  const template = stringField(raw, "template");
  if (template !== "guardian" && template !== "number_guess") {
    throw new HttpError(400, "Unknown game type");
  }
  const feeMode = stringField(raw, "feeMode");
  if (feeMode !== "flat" && feeMode !== "doubling") {
    throw new HttpError(400, "Fee mode must be flat or doubling");
  }
  const poolGrows = booleanField(raw, "poolGrows");
  const feeInterval = integerField(raw, "feeInterval");
  const baseFeeZat = amountField(raw, "baseFeeZat");
  const fundingTargetZat = amountField(raw, "fundingTargetZat");
  const prompt = template === "guardian" ? stringField(raw, "prompt") : null;
  const range = template === "number_guess" ? rangeField(raw) : null;
  const organizerAddress = stringField(raw, "organizerAddress").trim();
  const addressError = validateAddress(organizerAddress, context.config.network);
  if (addressError !== null) throw new HttpError(400, addressError);
  let rules: GameRecord["rules"];
  try {
    rules = gameRulesRecord(
      {
        template,
        feeMode,
        baseFeeZat,
        feeInterval,
        poolGrows,
        prompt,
        range,
        fundingTargetZat
      },
      context.config.network
    );
  } catch (error) {
    if (error instanceof RangeError) throw new HttpError(400, error.message);
    throw error;
  }
  let gameId = newGameId();
  while (context.store.getGame(gameId) !== null) gameId = newGameId();
  const account = await context.wallet.createAccount(gameId);
  let commitment: string | null = null;
  let secretNumber: number | null = null;
  let secretSalt: string | null = null;
  if (rules.range !== null) {
    secretSalt = newSalt();
    try {
      secretNumber = await chooseNumber(context.config, rules.range);
    } catch {
      secretNumber = randomNumber(rules.range);
    }
    commitment = numberCommitment(rules.range, secretNumber, secretSalt);
  }
  const promptHash = rules.prompt.length > 0 ? sha256Hex(rules.prompt) : null;
  const configHash = configHashFor(title, template, rules, commitment);
  const game: GameRecord = {
    id: gameId,
    organizerId: organizer.id,
    title,
    template,
    status: "awaiting_funding",
    rules,
    organizerAddress,
    vaultAddress: account.address,
    ufvk: account.ufvk,
    accountId: account.accountId,
    accountIndex: account.accountIndex,
    promptHash,
    configHash,
    prizeZat: null,
    secretNumber,
    secretSalt,
    commitment,
    revealNumber: null,
    revealSalt: null,
    revealedAt: null,
    season: EMPTY_SEASON,
    pendingAction: null,
    createdAt: Date.now(),
    openedAt: null,
    closedAt: null
  };
  context.store.insertGame(game);
  const tip = await context.wallet.tip();
  const snapshot = await buildSnapshot(
    context.config,
    context.wallet,
    context.store,
    game,
    tip,
    organizer.handle
  );
  snapshotCache.set(game.id, { at: Date.now(), body: snapshot });
  return { game: snapshot };
}

let snapshotCache = new Map<string, { readonly at: number; readonly body: SnapshotResponse }>();
const rateBuckets = new Map<string, { count: number; reset: number }>();

async function snapshotForGame(
  context: AppContext,
  id: string,
  useCache = true
): Promise<SnapshotResponse | null> {
  const game = context.store.getGame(id);
  if (game === null) return null;
  const now = Date.now();
  if (useCache) {
    const cached = snapshotCache.get(id);
    if (cached !== undefined && now - cached.at < 3000) return cached.body;
  }
  const tip = await context.wallet.tip();
  const organizerHandle = resolveOrganizerHandle(context.store, game);
  const body = await buildSnapshot(
    context.config,
    context.wallet,
    context.store,
    game,
    tip,
    organizerHandle
  );
  if (snapshotCache.size > 500) snapshotCache = new Map();
  snapshotCache.set(id, { at: now, body });
  return body;
}

function allow(ip: string): boolean {
  const now = Date.now();
  if (rateBuckets.size > 10_000) {
    for (const [key, bucket] of rateBuckets) {
      if (now >= bucket.reset) rateBuckets.delete(key);
    }
  }
  const bucket = rateBuckets.get(ip);
  if (bucket === undefined || now >= bucket.reset) {
    rateBuckets.set(ip, { count: 1, reset: now + 60_000 });
    return true;
  }
  if (bucket.count >= 300) return false;
  bucket.count += 1;
  return true;
}

function methodNotAllowed(_response: ServerResponse): never {
  throw new HttpError(405, "Method not allowed");
}

async function handleApi(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: AppContext
): Promise<void> {
  const pathname = url.pathname;
  const method = request.method ?? "GET";
  if (pathname === "/health") {
    if (method !== "GET" && method !== "HEAD") methodNotAllowed(response);
    const game = context.store.getGame("zug");
    sendJson(response, 200, {
      ok: true,
      attempts: game === null ? 0 : context.store.listAttempts(game.id).length,
      season: game?.season.status ?? "closed",
      games: context.store.listGames().length
    });
    return;
  }
  if (pathname === "/api/snapshot" || pathname === "/api/quote") {
    if (method !== "GET") methodNotAllowed(response);
    const snapshot = await snapshotForGame(context, "zug");
    if (snapshot === null) throw new HttpError(404, "Game not found");
    sendJson(response, 200, snapshot);
    return;
  }
  if (pathname === "/api/prompt") {
    if (method !== "GET") methodNotAllowed(response);
    sendJson(response, 200, { system: SYSTEM });
    return;
  }
  if (pathname === "/api/games") {
    if (method !== "GET") methodNotAllowed(response);
    const entries: Record<string, unknown>[] = [];
    for (const game of context.store.listGames()) {
      if (
        game.id !== "zug" &&
        game.status !== "open" &&
        game.status !== "closed" &&
        game.status !== "cancelling"
      ) {
        continue;
      }
      const snapshot = await snapshotForGame(context, game.id);
      if (snapshot !== null) entries.push(gameSummary(snapshot));
    }
    sendJson(response, 200, { games: entries });
    return;
  }
  if (pathname.startsWith("/api/games/")) {
    if (method !== "GET") methodNotAllowed(response);
    const rawId = pathname.slice("/api/games/".length);
    let id: string;
    try {
      id = decodeURIComponent(rawId);
    } catch {
      throw new HttpError(400, "Invalid game id");
    }
    if (!/^[a-z0-9_-]{1,32}$/.test(id)) throw new HttpError(404, "Game not found");
    const snapshot = await snapshotForGame(context, id);
    if (snapshot === null) throw new HttpError(404, "Game not found");
    sendJson(response, 200, snapshot);
    return;
  }
  if (pathname === "/api/organizers/register/options") {
    if (method !== "POST") methodNotAllowed(response);
    const body = await readJson(request);
    if (!isRecord(body)) throw new HttpError(400, "Invalid request");
    try {
      const result = await context.auth.registerOptions(
        stringField(body, "handle"),
        typeof body.displayName === "string" ? body.displayName : ""
      );
      sendJson(response, 200, {
        organizer: publicOrganizer(result.organizer),
        options: result.options
      });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof Error) throw new HttpError(409, error.message);
      throw error;
    }
    return;
  }
  if (pathname === "/api/organizers/register/verify") {
    if (method !== "POST") methodNotAllowed(response);
    const body = await readJson(request);
    if (!isRecord(body) || !isRecord(body.response)) {
      throw new HttpError(400, "Registration response is required");
    }
    try {
      const result = await context.auth.registerVerify(
        stringField(body, "handle"),
        body.response as unknown as RegistrationResponseJSON
      );
      sendJson(
        response,
        200,
        { organizer: publicOrganizer(result.organizer) },
        { "set-cookie": context.auth.sessionCookie(result.token, SESSION_MAX_AGE_SECONDS) }
      );
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof Error) throw new HttpError(400, error.message);
      throw error;
    }
    return;
  }
  if (pathname === "/api/organizers/login/options") {
    if (method !== "POST") methodNotAllowed(response);
    const body = await readJson(request);
    if (!isRecord(body)) throw new HttpError(400, "Invalid request");
    try {
      const result = await context.auth.loginOptions(stringField(body, "handle"));
      sendJson(response, 200, {
        organizer: publicOrganizer(result.organizer),
        options: result.options
      });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof Error) throw new HttpError(404, error.message);
      throw error;
    }
    return;
  }
  if (pathname === "/api/organizers/login/verify") {
    if (method !== "POST") methodNotAllowed(response);
    const body = await readJson(request);
    if (!isRecord(body) || !isRecord(body.response)) {
      throw new HttpError(400, "Login response is required");
    }
    try {
      const result = await context.auth.loginVerify(
        stringField(body, "handle"),
        body.response as unknown as AuthenticationResponseJSON
      );
      sendJson(
        response,
        200,
        { organizer: publicOrganizer(result.organizer) },
        { "set-cookie": context.auth.sessionCookie(result.token, SESSION_MAX_AGE_SECONDS) }
      );
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof Error) throw new HttpError(401, error.message);
      throw error;
    }
    return;
  }
  if (pathname === "/api/organizers/logout") {
    if (method !== "POST") methodNotAllowed(response);
    context.auth.logout(sessionToken(request));
    sendJson(response, 200, { ok: true }, { "set-cookie": context.auth.clearCookie() });
    return;
  }
  if (pathname === "/api/organizer") {
    if (method !== "GET") methodNotAllowed(response);
    const organizer = requireOrganizer(request, context);
    const games: SnapshotResponse[] = [];
    for (const game of context.store.listGames()) {
      if (game.organizerId !== organizer.id) continue;
      const snapshot = await snapshotForGame(context, game.id, false);
      if (snapshot !== null) games.push(snapshot);
    }
    sendJson(response, 200, { organizer: publicOrganizer(organizer), games });
    return;
  }
  if (pathname === "/api/organizer/games") {
    if (method !== "POST") methodNotAllowed(response);
    const organizer = requireOrganizer(request, context);
    const created = await createGame(request, context, organizer);
    sendJson(response, 201, created);
    return;
  }
  const cancelMatch = /^\/api\/organizer\/games\/([^/]+)\/cancel$/.exec(pathname);
  if (cancelMatch !== null) {
    if (method !== "POST") methodNotAllowed(response);
    const organizer = requireOrganizer(request, context);
    const rawId = cancelMatch[1] ?? "";
    let id: string;
    try {
      id = decodeURIComponent(rawId);
    } catch {
      throw new HttpError(400, "Invalid game id");
    }
    const game = context.store.getGame(id);
    if (game?.organizerId !== organizer.id) {
      throw new HttpError(404, "Game not found");
    }
    if (game.status === "awaiting_funding") {
      const cancelled: GameRecord = {
        ...game,
        status: "cancelled",
        closedAt: Date.now(),
        pendingAction: null
      };
      context.store.saveGame(cancelled);
    } else if (
      game.status === "open" &&
      context.store.listAttempts(game.id).length === 0 &&
      game.pendingAction === null
    ) {
      if (game.organizerAddress === null) throw new HttpError(400, "Missing organizer address");
      const cancelling: GameRecord = {
        ...game,
        status: "cancelling",
        pendingAction: {
          kind: "refund",
          address: game.organizerAddress,
          requestedAt: Date.now()
        }
      };
      context.store.saveGame(cancelling);
    } else {
      throw new HttpError(409, "Game can only be cancelled before the first attempt");
    }
    const snapshot = await snapshotForGame(context, id, false);
    if (snapshot === null) throw new HttpError(404, "Game not found");
    sendJson(response, 200, { game: snapshot });
    return;
  }
  throw new HttpError(404, "not found");
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  context: AppContext
): Promise<void> {
  const config = context.config;
  response.setHeader("Access-Control-Allow-Origin", config.webOrigin);
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "content-type");
  if (config.webOrigin !== "*") response.setHeader("Access-Control-Allow-Credentials", "true");
  if (request.method === "OPTIONS") {
    response.statusCode = 204;
    response.end();
    return;
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  const api = url.pathname === "/health" || url.pathname.startsWith("/api/");
  if (!api && context.web !== null) {
    await serveWeb(context.web, url.pathname, request.method, response);
    return;
  }
  const forwarded = request.headers["x-forwarded-for"];
  const ip =
    (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim() ??
    request.socket.remoteAddress ??
    "unknown";
  if (!allow(ip)) {
    response.setHeader("retry-after", "60");
    sendJson(response, 429, { error: "rate limited" });
    return;
  }
  try {
    if (!api) throw new HttpError(404, "not found");
    await handleApi(request, response, url, context);
  } catch (error) {
    if (response.headersSent) {
      response.end();
      return;
    }
    if (error instanceof HttpError) {
      sendJson(response, error.status, { error: error.message });
      return;
    }
    console.error(error);
    sendJson(response, 500, { error: "internal" });
  }
}

const config = loadConfig();
const wallet = await WalletService.open(config);
const store = GameStore.open(config.dbPath);
const defaultGame = ensureDefaultGame(config, wallet, store);
await importLegacyGame(config, store, defaultGame);
const auth = new AuthService(store, config);
const web = await loadWeb(config.webDir);
if (web === null) console.log(`zug web assets missing at ${config.webDir}`);

const context: AppContext = { config, wallet, store, auth, web };

Effect.runFork(runAgent(config, wallet, store));

const server = createServer((request, response) => {
  handleRequest(request, response, context).catch((error: unknown) => {
    console.error(error);
    if (!response.headersSent) {
      response.statusCode = 500;
      response.end(JSON.stringify({ error: "internal" }));
    } else {
      response.end();
    }
  });
});

server.listen(config.port, "0.0.0.0", () => {
  console.log(`zug server listening on ${String(config.port)}`);
});

const shutdown = (): void => {
  server.close();
  void wallet.close().finally(() => {
    store.close();
    process.exit(0);
  });
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
