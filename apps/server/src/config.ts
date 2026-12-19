export interface Config {
  readonly port: number;
  readonly network: "mainnet" | "testnet";
  readonly endpoint: string;
  readonly walletPath: string;
  readonly walletKey: Uint8Array;
  readonly mnemonic: Uint8Array;
  readonly deepseekKey: string;
  readonly model: string;
  readonly webOrigin: string;
  readonly baseFeeZat: bigint;
  readonly feeInterval: number;
  readonly graceBlocks: number;
  readonly minSealedAttempts: number;
  readonly releaseDelayMs: number;
  readonly statePath: string;
  readonly dbPath: string;
  readonly webDir: string;
  readonly birthdayHeight: number;
  readonly addressIndex: number;
  readonly publicOrigin: string;
  readonly rpId: string;
  readonly brevoApiKey: string;
  readonly brevoSenderEmail: string;
  readonly brevoSenderName: string;
  readonly maxActiveGames: number;
  readonly maxAwaitingGames: number;
  readonly maxGamesPerOrganizer: number;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value.length === 0) throw new Error(`Missing ${name}`);
  return value;
}

function numberEnv(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = env[name];
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`Invalid ${name}`);
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const walletKeyHex = env.ZUG_WALLET_KEY ?? "09".repeat(32);
  if (!/^[0-9a-fA-F]{64}$/.test(walletKeyHex)) {
    throw new Error("ZUG_WALLET_KEY must be 32 bytes in hex");
  }
  const network = env.ZUG_NETWORK === "testnet" ? "testnet" : "mainnet";
  const webOrigin = env.WEB_ORIGIN ?? "*";
  const publicOrigin =
    env.ZUG_PUBLIC_ORIGIN ?? (webOrigin === "*" ? "http://localhost:5173" : webOrigin);
  const publicUrl = new URL(publicOrigin);
  return {
    port: numberEnv(env, "PORT", 8787),
    network,
    endpoint:
      env.ZUG_ENDPOINT ??
      (network === "mainnet"
        ? "https://lwd.zfnd.org:443"
        : "https://testnet.lwd.zfnd.org:443"),
    walletPath: env.ZUG_WALLET_PATH ?? "/data/agent-wallet",
    walletKey: Uint8Array.from(Buffer.from(walletKeyHex, "hex")),
    mnemonic: new TextEncoder().encode(required(env, "ZUG_MNEMONIC")),
    deepseekKey: required(env, "DEEPSEEK_API_KEY"),
    model: env.ZUG_MODEL ?? "deepseek-flash",
    webOrigin,
    baseFeeZat: BigInt(env.ZUG_BASE_FEE_ZAT ?? "71000"),
    feeInterval: numberEnv(env, "ZUG_FEE_INTERVAL", 10),
    graceBlocks: numberEnv(env, "ZUG_GRACE_BLOCKS", 24),
    minSealedAttempts: numberEnv(env, "ZUG_MIN_ATTEMPTS", 0),
    releaseDelayMs: numberEnv(env, "ZUG_RELEASE_DELAY_MS", 0),
    statePath: env.ZUG_STATE_PATH ?? "/data/state.json",
    dbPath: env.ZUG_DB_PATH ?? "/data/zug.sqlite",
    webDir: env.ZUG_WEB_DIR ?? "/app/apps/web/dist",
    birthdayHeight: numberEnv(env, "ZUG_BIRTHDAY_HEIGHT", 0),
    addressIndex: numberEnv(env, "ZUG_ADDRESS_INDEX", 0),
    publicOrigin: publicUrl.origin,
    rpId: publicUrl.hostname,
    brevoApiKey: env.BREVO_API_KEY ?? "",
    brevoSenderEmail: env.BREVO_SENDER_EMAIL ?? "",
    brevoSenderName: env.BREVO_SENDER_NAME ?? "zugzec",
    maxActiveGames: numberEnv(env, "ZUG_MAX_ACTIVE_GAMES", 20),
    maxAwaitingGames: numberEnv(env, "ZUG_MAX_AWAITING_GAMES", 50),
    maxGamesPerOrganizer: numberEnv(env, "ZUG_MAX_GAMES_PER_ORGANIZER", 5)
  };
}
