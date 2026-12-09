import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Effect } from "effect";
import { feeAt } from "@zug/core";
import { feeConfig, runAgent } from "./agent.js";
import { loadConfig, type Config } from "./config.js";
import { SYSTEM } from "./model.js";
import { StateStore } from "./state.js";
import { WalletService } from "./wallet.js";

async function snapshot(
  config: Config,
  wallet: WalletService,
  store: StateStore
): Promise<unknown> {
  const balance = await wallet.balance();
  const tip = await wallet.tip();
  const state = store.snapshot;
  const fee = feeAt(feeConfig(config), state.attempts.length, 0);
  return {
    tip,
    vaultAddress: wallet.address,
    viewingKey: wallet.ufvk,
    potZat: balance.total.toString(),
    spendableZat: balance.spendable.toString(),
    feeZat: fee.toString(),
    quoteHeight: tip,
    attempts: state.attempts,
    broadcasts: state.broadcasts,
    season: state.season,
    serverTime: Date.now(),
    minAttempts: config.minSealedAttempts,
    graceBlocks: config.graceBlocks
  };
}

let snapshotCache: { readonly at: number; readonly body: unknown } | null = null;
const rateBuckets = new Map<string, { count: number; reset: number }>();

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

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  config: Config,
  wallet: WalletService,
  store: StateStore
): Promise<void> {
  response.setHeader("Access-Control-Allow-Origin", config.webOrigin);
  response.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "content-type");
  if (request.method === "OPTIONS") {
    response.statusCode = 204;
    response.end();
    return;
  }
  const url = new URL(request.url ?? "/", "http://localhost");
  const forwarded = request.headers["x-forwarded-for"];
  const ip =
    (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim() ??
    request.socket.remoteAddress ??
    "unknown";
  if (!allow(ip)) {
    response.statusCode = 429;
    response.setHeader("retry-after", "60");
    response.end(JSON.stringify({ error: "rate limited" }));
    return;
  }
  response.setHeader("content-type", "application/json");
  if (url.pathname === "/health") {
    const state = store.snapshot;
    response.end(
      JSON.stringify({ ok: true, attempts: state.attempts.length, season: state.season.status })
    );
    return;
  }
  if (url.pathname === "/api/snapshot" || url.pathname === "/api/quote") {
    const now = Date.now();
    if (snapshotCache !== null && now - snapshotCache.at < 3000) {
      response.end(JSON.stringify(snapshotCache.body));
      return;
    }
    const body = await snapshot(config, wallet, store);
    snapshotCache = { at: now, body };
    response.end(JSON.stringify(body));
    return;
  }
  if (url.pathname === "/api/prompt") {
    response.end(JSON.stringify({ system: SYSTEM }));
    return;
  }
  response.statusCode = 404;
  response.end(JSON.stringify({ error: "not found" }));
}

const config = loadConfig();
const wallet = await WalletService.open(config);
const store = await StateStore.load(config.statePath);

Effect.runFork(runAgent(config, wallet, store));

const server = createServer((request, response) => {
  handleRequest(request, response, config, wallet, store).catch((error: unknown) => {
    console.error(error);
    if (!response.headersSent) {
      response.statusCode = 500;
      response.end(JSON.stringify({ error: "internal" }));
    }
  });
});

server.listen(config.port, "0.0.0.0", () => {
  console.log(`zug server listening on ${String(config.port)}`);
});

const shutdown = (): void => {
  server.close();
  void wallet.close().finally(() => {
    process.exit(0);
  });
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
