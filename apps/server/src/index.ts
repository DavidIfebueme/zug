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
  response.setHeader("content-type", "application/json");
  if (url.pathname === "/health") {
    const state = store.snapshot;
    response.end(
      JSON.stringify({ ok: true, attempts: state.attempts.length, season: state.season.status })
    );
    return;
  }
  if (url.pathname === "/api/snapshot" || url.pathname === "/api/quote") {
    response.end(JSON.stringify(await snapshot(config, wallet, store)));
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
