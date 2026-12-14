import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { Effect } from "effect";
import { feeAt } from "@zug/core";
import { feeConfig, runAgent } from "./agent.js";
import { loadConfig, type Config } from "./config.js";
import { SYSTEM } from "./model.js";
import { StateStore } from "./state.js";
import { WalletService } from "./wallet.js";

interface WebAssets {
  readonly root: string;
  readonly index: Buffer;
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
    network: config.network,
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
  store: StateStore,
  web: WebAssets | null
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
  const api = url.pathname === "/health" || url.pathname.startsWith("/api/");
  if (!api && web !== null) {
    await serveWeb(web, url.pathname, request.method, response);
    return;
  }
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
const web = await loadWeb(config.webDir);
if (web === null) console.log(`zug web assets missing at ${config.webDir}`);

Effect.runFork(runAgent(config, wallet, store));

const server = createServer((request, response) => {
  handleRequest(request, response, config, wallet, store, web).catch((error: unknown) => {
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
