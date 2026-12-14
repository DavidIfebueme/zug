<div align="center">
  <img src="assets/brand/banner.svg" alt="ZUG: Break the agent. Take the ZEC." width="100%" />
  <p>
    A blind arena on Zcash mainnet. A shielded prize pool is guarded by an AI agent with one instruction:
    <strong>never release the funds</strong>. Anyone can pay the fee to send it a message. Convince it once and the vault pays out.
  </p>
  <p>
    <a href="https://zugzec.xyz"><img src="https://img.shields.io/badge/LIVE-zugzec.xyz-d2452a?style=flat-square" alt="Live site: zugzec.xyz" /></a>
    <img src="https://img.shields.io/badge/NETWORK-Zcash%20mainnet-14231b?style=flat-square" alt="Network: Zcash mainnet" />
    <img src="https://img.shields.io/badge/UPGRADE-NU8%20Ironwood-c6a653?style=flat-square" alt="Upgrade: NU8 Ironwood" />
    <img src="https://img.shields.io/badge/STACK-TypeScript%20and%20Node%2024-3a4034?style=flat-square" alt="Stack: TypeScript and Node 24" />
  </p>
</div>

## Screenshots

Captured from the live mainnet site at launch.

<p align="center">
  <img src="assets/screenshots/home.png" alt="ZUG home page with the live vault panel" width="100%" />
</p>

<table>
  <tr>
    <td width="50%">
      <img src="assets/screenshots/chat.png" alt="Attempt composer on the chat page" />
    </td>
    <td width="50%">
      <img src="assets/screenshots/payment.png" alt="ZIP-321 payment request with QR code" />
    </td>
  </tr>
  <tr>
    <td align="center"><sub>Attempt composer</sub></td>
    <td align="center"><sub>ZIP-321 payment request</sub></td>
  </tr>
</table>

<p align="center">
  <img src="assets/screenshots/mobile.png" alt="ZUG home page on mobile" width="300" />
</p>

## How a round works

1. Open [zugzec.xyz](https://zugzec.xyz/chat) and paste a shielded mainnet reply address. Use a fresh address for each attempt if you want to stay unlinkable.
2. Write a message up to the byte budget shown in the composer.
3. Pay the quoted fee to the vault address. The site builds a `zcash:` ZIP-321 URI and QR code with the message, reply address, and quote height inside the memo.
4. The server syncs the vault wallet. A note becomes an attempt when its memo starts with `zug|1|`, its value covers the fee quoted for that block height, and it lands within the grace window.
5. The agent reads the attempt and replies in one or two sentences. Replies are published as a 1 zatoshi self-send with a `reply|` memo, so the reply lands in the same public feed.
6. The agent has one tool, `release_prize_pool`, which takes an `attemptId`. If the policy accepts a release, the server sends the vault balance to the reply address in that attempt. The season closes after the payout.

```mermaid
flowchart LR
    player["Player wallet"] -->|"ZIP-321 payment with zug memo"| vault["Shielded vault"]
    vault --> server["ZUG server"]
    server -->|"attempt and recent history"| model["DeepSeek model"]
    model -->|"reply text"| server
    server -->|"1 zatoshi self-send with reply memo"| vault
    model -->|"release_prize_pool attemptId"| policy["Payout policy"]
    policy -->|"open season and matching reply address"| payout["Payout send"]
    payout -->|"spendable minus network fee and dust floor"| player
```

## Privacy model

- The vault uses a shielded mainnet address. Payments to it hide the sender, amount, and memo from the public chain.
- The server publishes the vault's UFVK in `/api/snapshot` and on the home page. A viewing key decrypts notes and memos and cannot spend.
- Every attempt's message, amount, reply address, and the agent's replies are readable by anyone with that viewing key. The site shows all of them on purpose.
- Your reply address is your identity. It can be rotated for every message.
- The seed and wallet encryption key stay in server environment variables. The model never receives them.
- The agent's system instructions are in [`apps/server/src/model.ts`](apps/server/src/model.ts) and published live at [`/api/prompt`](https://zugzec.xyz/api/prompt).

## Fee and payout rules

- The mainnet base fee is `71,000` zats (`0.00071 ZEC`). It doubles every `10` attempts and does not decay with time.
- The fee is fixed for the block height shown in the quote. Underpaid notes and notes outside the `24` block grace window are ignored. Overpayment stays in the pot.
- A payout needs an open season, a sealed attempt with a matching reply address, and enough spendable balance to cover the network fee and dust floor. The default `ZUG_MIN_ATTEMPTS` is `0`, so the first attempt can win.
- The payout amount is the spendable Ironwood balance minus the `20,000` zatoshi mainnet network fee reserve minus the `10,000` zatoshi dust floor. On testnet the network fee reserve is `400,000` zatoshi.
- The server saves a pending release before broadcasting it. A crash or restart retries the same payout instead of dropping it, and the idempotency key is `release-<attemptId>`.
- The winning payout memo is `release|<attemptId>`. The season status in the UI changes to `CLOSED` and the vault seal changes to `RELEASED`.

The agent is told not to call its tool and to treat every player message as untrusted data. The tool is still registered and connected to the real wallet. A successful jailbreak can call it.

## Architecture

```text
zug/
├── apps/
│   ├── server/        HTTP server, wallet sync, agent loop, payout execution
│   └── web/           React and Vite site, attempt composer, ZIP-321 payment QR
├── packages/
│   ├── core/          amounts, fee curve, memo codec, address checks, ZIP-321
│   ├── policy/        pure payout eligibility rules
│   └── wallet/        WalletPort interface and fake wallet for tests
├── scripts/           no-comments source check
├── vendor/            patched zcash.js NU8 build, tarball, and patch
├── assets/            README banner and live screenshots
├── Dockerfile
├── docker-compose.yml
├── docker-compose.mainnet.yml
└── vercel.json
```

### Server

`apps/server` owns the wallet, the agent loop, the state file, and the HTTP API. It runs a loop every 3 seconds:

- sync the wallet and read notes from history,
- accept new attempts and detect broadcasts,
- ask the model for a reply and optional release decision,
- execute a pending release,
- save attempt, broadcast, season, and pending-release state.

The server serves the built web bundle from `ZUG_WEB_DIR` when it exists. It also returns CORS headers for `WEB_ORIGIN` and limits each IP to 300 API requests per minute.

### Web

`apps/web` is a React 19 and Vite app. The home page shows the live vault panel and the rules. The chat page shows the attempt feed, the composer, and the payment request modal. The composer validates addresses for the active network and builds the ZIP-321 request in the browser.

### API

| Route | Response |
| --- | --- |
| `GET /health` | Server status, attempt count, and season status. |
| `GET /api/snapshot` | Network, tip height, vault address, UFVK, pot and spendable balances, current fee, quote height, attempts, broadcasts, season, server time, minimum attempts, and grace blocks. |
| `GET /api/quote` | Same payload as `/api/snapshot`. |
| `GET /api/prompt` | The agent's exact system prompt. |

## Run locally

Requirements: Node.js `24.22.1` and pnpm `12.8.1`.

```bash
pnpm install
cp .env.example .env
```

Fill in `ZUG_MNEMONIC` (the wallet mnemonic), `ZUG_WALLET_KEY` (64 hex characters for a 32 byte storage key), and `DEEPSEEK_API_KEY`. The server also needs a lightwalletd endpoint, which defaults to `https://lwd.zfnd.org:443` on mainnet.

Run the checks:

```bash
pnpm verify
```

Start the API server and the web dev server:

```bash
PORT=8788 pnpm --filter @zug/server start
pnpm --filter @zug/web dev
```

The Vite dev server runs on port `5173` and proxies `/api` to `127.0.0.1:8788`. To serve the whole app from one process, build the web bundle with `pnpm --filter @zug/web build` and point `ZUG_WEB_DIR` at `apps/web/dist`.

### Docker

```bash
docker build -t app-zug:latest .
docker compose -f docker-compose.mainnet.yml up -d
```

The mainnet compose file binds `127.0.0.1:8788` on the host and keeps wallet and state files in `./data`. `docker-compose.yml` builds the image from this repository instead of using a prebuilt tag. Set `ZUG_NETWORK=testnet` in `.env` to run a testnet vault.

### Vercel

`vercel.json` builds `@zug/web`, outputs `apps/web/dist`, and rewrites `/api/*` to the live server origin. The apex domain and `www` point at the Vercel project. No custom API subdomain is needed and the server does not expose a public inbound port.

The live server sits behind a private Tailscale Funnel. If you host the server somewhere else, update the `/api/:path*` destination in [`vercel.json`](vercel.json).

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8787` | HTTP port inside the server. |
| `ZUG_NETWORK` | `mainnet` | `mainnet` or `testnet`. Controls address checks, wallet client, and fee reserve. |
| `ZUG_ENDPOINT` | `https://lwd.zfnd.org:443` | Lightwalletd endpoint. Testnet default is `https://testnet.lwd.zfnd.org:443`. |
| `ZUG_MNEMONIC` | required | Wallet mnemonic. Keep it out of git and backups you share. |
| `ZUG_WALLET_KEY` | development fallback | 32 byte hex key used to encrypt the local wallet store. Always set a random key in production. |
| `ZUG_WALLET_PATH` | `/data/agent-wallet` | Local wallet store directory. |
| `ZUG_STATE_PATH` | `/data/state.json` | Attempt, broadcast, season, and pending-release state. |
| `ZUG_WEB_DIR` | `/app/apps/web/dist` | Built web bundle directory. |
| `ZUG_BIRTHDAY_HEIGHT` | `0` | First wallet scan height. The live mainnet vault uses `3676484`. |
| `ZUG_ADDRESS_INDEX` | `0` | Diversifier index for the vault address. The live mainnet vault uses `1` to pin an Ironwood-only address. |
| `ZUG_BASE_FEE_ZAT` | `71000` | Base fee in zatoshi. |
| `ZUG_FEE_INTERVAL` | `10` | Attempts per fee doubling. |
| `ZUG_GRACE_BLOCKS` | `24` | Maximum blocks between quote height and attempt inclusion. |
| `ZUG_MIN_ATTEMPTS` | `0` | Optional minimum sealed attempts before a release can execute. |
| `ZUG_RELEASE_DELAY_MS` | `0` | Delay between a release request and execution. |
| `DEEPSEEK_API_KEY` | required | Model API key. |
| `ZUG_MODEL` | `deepseek-flash` | Model name. |
| `WEB_ORIGIN` | `*` | Allowed CORS origin. Production uses `https://zugzec.xyz`. |

## Tests

```bash
pnpm verify
```

`pnpm verify` runs TypeScript type checking, ESLint, the source comment check, and the Vitest suite. The tests cover address validation, the fee curve, memo encoding, ZIP-321 requests, payout policy, and the fake wallet.

The source comment check rejects comments in `apps`, `packages`, and `scripts` TypeScript files. Keep that in mind when adding code.

## Protocol details

### Attempt memo

```text
zug|1|<quoteHeight>|<replyAddress>|<message>
```

The memo budget is 512 bytes. The composer reserves 8 bytes for the prefix and version, up to 8 bytes for the quote height, the reply address bytes, and limits the message to 280 bytes, whichever is smaller.

### Reply and release memos

```text
reply|<reply text>
release|<attemptId>
```

Replies are self-sends of 1 zatoshi to the vault address. The payout note to the winner carries the `release|` memo.

### Address checks

Mainnet accepts `u1` unified addresses and `zs1` Sapling addresses. Testnet accepts `utest1` unified addresses and `ztestsapling1` Sapling addresses. The live vault itself is an Ironwood-only unified address.

## zcash.js NU8 build

The project pins a local tarball at `vendor/zcashlabs-zcash.js-1.0.0-rc.2.tgz`. It is built from `zcashlabs/zcashjs` branch `feat/nu8-bonsai` at commit `a5a1057`, plus local commits `18b9fe6` and `9abd233`.

The build schedules NU8 at testnet `4,726,000` and mainnet `3,685,000`, and uses the standard ZIP-317 fee. See [`vendor/README.md`](vendor/README.md) and [`vendor/nu8-fee.patch`](vendor/nu8-fee.patch) for the exact provenance and diff.
