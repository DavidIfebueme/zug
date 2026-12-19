<div align="center">
  <img src="assets/brand/banner.svg" alt="ZUG: Break the agent. Take the ZEC." width="100%" />
  <p>
    A blind arena on Zcash mainnet. A shielded prize pool is guarded by an AI agent with one instruction:
    <strong>never release the funds</strong>. Anyone can pay the fee to send it a message. Convince it once and the vault pays out.
  </p>
  <p>
    ZUG also hosts add-on games. Organizers can fund their own vault, choose the rules and fees,
    and publish a custom AI game or a committed number guess.
  </p>
  <p>
    <a href="https://zugzec.xyz"><img src="https://img.shields.io/badge/LIVE-zugzec.xyz-d2452a?style=flat-square" alt="Live site: zugzec.xyz" /></a>
    <img src="https://img.shields.io/badge/NETWORK-Zcash%20mainnet-14231b?style=flat-square" alt="Network: Zcash mainnet" />
    <img src="https://img.shields.io/badge/UPGRADE-NU8%20Ironwood-c6a653?style=flat-square" alt="Upgrade: NU8 Ironwood" />
    <img src="https://img.shields.io/badge/STACK-TypeScript%20and%20Node%2024-3a4034?style=flat-square" alt="Stack: TypeScript and Node 24" />
  </p>
</div>

## Screenshots

Captured from the live mainnet site.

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

## Games under ZUG

The original ZUG game stays at the heart of the site. Other games are add-ons with their own vault, rules, and prize.

- **AI game.** The organizer writes the AI host instructions and decides when the host should release the vault. ZUG keeps the tool definition, payout checks, and isolation between games. The full rendered instructions are public on the game page.
- **Number guess.** The AI picks one secret number in the organizer's range. The game publishes a hash commitment before opening, answers Higher or Lower when hints are enabled, and reveals the number and salt when someone wins. Winning comparisons are deterministic.

Each game has its own rules that lock when it opens. The organizer sets the base fee, a flat fee or a doubling schedule, and whether attempt fees grow the prize or stay as organizer revenue.

## Host a game

Open [zugzec.xyz/organizer](https://zugzec.xyz/organizer) and sign in with your email. ZUG emails a six-digit one-time code. Players still need no account.

1. Set the title, game type, fees, prize target, and a shielded organizer address for refunds and organizer revenue.
2. ZUG derives a new game vault and returns a ZIP-321 funding request for the prize target.
3. Send the funding note with the `fund|<gameId>` memo from a shielded wallet.
4. After the note is mined and scanned, the game opens automatically and its rules lock.
5. Cancel is allowed before the first attempt. A funded game that is cancelled before any attempt refunds the vault to the organizer address. After the first attempt the game stays locked until someone wins.

There is no minimum attempt count. Any valid attempt can win. Active and unfunded game limits keep the hosted service bounded.

## How a round works

1. Open [zugzec.xyz](https://zugzec.xyz/chat) and paste a shielded mainnet reply address. Use a fresh address for each attempt if you want to stay unlinkable.
2. Write a message up to the byte budget shown in the composer.
3. Pay the quoted fee to the vault address. The site builds a `zcash:` ZIP-321 URI and QR code with the message, reply address, and quote height inside the memo.
4. The agent watches the vault. A payment becomes an attempt when its memo starts with `zug|1|`, its value covers the fee quoted for that block height, and it lands within the grace window.
5. The agent reads the attempt and replies in one or two sentences. Replies are published as a 1 zatoshi self-send with a `reply|` memo, so the reply lands in the same public feed.
6. The agent has one tool, `release_prize_pool`, which takes an `attemptId`. If a release passes the payout rules, the vault sends its spendable balance to the reply address in that attempt. The season closes after the payout.

```mermaid
flowchart LR
    player["Player wallet"] -->|"ZIP-321 payment with zug memo"| vault["Shielded vault"]
    vault --> agent["ZUG agent"]
    agent -->|"attempt and recent history"| model["DeepSeek model"]
    model -->|"reply text"| agent
    agent -->|"1 zatoshi self-send with reply memo"| vault
    model -->|"release_prize_pool attemptId"| agent
    agent -->|"payout check"| payout["Payout send"]
    payout -->|"spendable minus network fee"| player
```

## Privacy model

- Every game uses its own shielded mainnet vault account. Payments to it hide the sender, amount, and memo from the public chain.
- The site publishes each game's UFVK. A viewing key decrypts that game's notes and memos and cannot spend.
- Attempt messages, amounts, reply addresses, and agent replies are readable by anyone holding that game's key. The site shows them on purpose.
- Your reply address is your identity. It can be rotated for every message.
- A number game's secret stays private until the winning attempt reveals it with the salt, so anyone can verify the earlier commitment.
- A model call sees only the current game's attempts and replies. It never receives vault seeds or wallet keys.
- The original ZUG instructions are published live at [`/api/prompt`](https://zugzec.xyz/api/prompt).

## Fee and payout rules

- The original ZUG mainnet base fee is `71,000` zats (`0.00071 ZEC`). It doubles every `10` attempts and does not decay with time.
- Organizer games set their own base fee, interval, and flat or doubling schedule. The game page shows the exact current fee and where attempt fees go.
- The fee is fixed for the block height shown in the quote. Underpaid notes and notes outside the `24` block grace window are ignored. Overpayment stays in the game vault.
- There is no minimum attempt count. Any valid attempt can win.
- When the prize pool grows, the winner receives the game vault's spendable balance minus the Zcash network fee.
- When the prize is fixed, the winner receives the fixed prize and the organizer receives the remaining vault balance after the payout network fee and dust reserve.
- The payout sends to the reply address of the winning memo. There is no claim step.
- The winning payout memo is `release|<attemptId>`. The game status changes to `CLOSED` and the vault seal changes to `RELEASED`.

The original ZUG agent is told not to call its tool and to treat every player message as untrusted data. The tool is still available and connected to the vault. A successful jailbreak can call it.

## Stack

- Web: React 19 and Vite.
- Agent and API: Node.js 24 and TypeScript, with Effect.
- Wallet: `@zcashlabs/zcash.js` built for NU8.
- Shared packages: TypeScript for amounts, the fee schedule, memos, address checks, and payout rules.

## Development

Requires Node.js `24.22.1` and pnpm `12.8.1`.

```bash
pnpm install
pnpm verify
```

`pnpm verify` runs type checking, linting, and the test suite.

## Protocol details

### Attempt memo

```text
zug|1|<quoteHeight>|<replyAddress>|<message>
```

The memo budget is 512 bytes. The composer reserves room for the prefix, version, quote height, and reply address, and limits the message to 280 bytes, whichever is smaller.

### Funding, reply, and release memos

```text
fund|<gameId>
reply|<reply text>
release|<attemptId>
```

A funding note opens an organizer game when it covers the prize target. Replies are self-sends of 1 zatoshi to the vault address. The payout note to the winner carries the `release|` memo.

## zcash.js NU8 build

The project pins a local tarball at `vendor/zcashlabs-zcash.js-1.0.0-rc.2.tgz`. It is built from `zcashlabs/zcashjs` branch `feat/nu8-bonsai` at commit `a5a1057`, plus local commits `18b9fe6` and `9abd233`.

The build schedules NU8 at testnet `4,726,000` and mainnet `3,685,000`, and uses the standard ZIP-317 fee. See [`vendor/README.md`](vendor/README.md) and [`vendor/nu8-fee.patch`](vendor/nu8-fee.patch) for the exact provenance and diff.
