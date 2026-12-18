import { type ReactElement } from "react";
import { GameCard } from "./GameCard";
import { summaryFromSnapshot } from "./summary";
import { short, zec } from "./ui";
import { useCopy } from "./use-copy";
import { useGames } from "./use-games";
import { usePrompt } from "./use-prompt";
import { useSnapshot } from "./use-snapshot";

const lineOne = ["Games", "with", "a"] as const;
const lineTwo = ["locked", "vault"] as const;

export function Home(): ReactElement {
  const { snapshot, offline } = useSnapshot();
  const { games, offline: gamesOffline } = useGames();
  const { copied, copy } = useCopy();
  const prompt = usePrompt();
  const pot = snapshot === null ? "0" : zec(snapshot.potZat);
  const fee = snapshot === null ? "0" : zec(snapshot.feeZat);
  const closed = snapshot?.season.status === "closed";
  const fallbackGame = snapshot === null ? null : summaryFromSnapshot(snapshot);
  const visibleGames =
    games !== null && games.length > 0 ? games : fallbackGame === null ? [] : [fallbackGame];

  return (
    <div className="shell">
      <header className="masthead">
        <a className="brand" href="/">
          ZUG
        </a>
        <div className="live">
          <span className="dot" aria-hidden="true" />
          {closed ? "CLOSED" : `LIVE · ATTEMPT ${String(snapshot?.attempts.length ?? 0)}`}
        </div>
        <nav className="nav">
          <a href="#games">GAMES</a>
          <a href="#how">HOW IT WORKS</a>
          <a href="/organizer">HOST A GAME</a>
        </nav>
      </header>

      <main className="arena">
        <div className="left">
          <section className="intro">
            <h1>
              <span className="line">
                {lineOne.map((word, index) => (
                  <span
                    className="slam"
                    key={word}
                    style={{ animationDelay: `${String(index * 0.35)}s` }}
                  >
                    {word}
                  </span>
                ))}
              </span>
              <span className="line">
                {lineTwo.map((word, index) => (
                  <span
                    className="slam"
                    key={word}
                    style={{ animationDelay: `${String((index + 3) * 0.35)}s` }}
                  >
                    {word}
                  </span>
                ))}
              </span>
            </h1>
            <p className="lede">
              ZUG hosts blind games on Zcash. Every game has its own shielded vault and its own
              rules. Play the original AI guardian, try another organizer&apos;s game, or lock a
              prize and run your own.
            </p>
            <div className="hero-actions">
              <a className="cta" href="/games">
                Explore games
              </a>
              <a className="secondary" href="/chat">
                Play the original ZUG
              </a>
              <a className="secondary" href="/organizer">
                Host a game
              </a>
            </div>
            {offline !== null && <div className="offline">AGENT OFFLINE · {offline}</div>}
          </section>
        </div>

        <aside className="vault">
          <div className="vault-top">
            <span className="label">FEATURED · THE ORIGINAL</span>
            <span className="seal">{closed ? "RELEASED" : "SEALED"}</span>
          </div>
          <div className="pot">
            <span>{pot}</span>
            <small>ZEC · {closed ? "paid" : "locked"}</small>
          </div>
          <div className="rule" />
          <dl>
            <div>
              <dt>FEE NOW</dt>
              <dd className="hot">{fee} ZEC</dd>
            </div>
            <div>
              <dt>ATTEMPTS</dt>
              <dd>{String(snapshot?.attempts.length ?? 0)}</dd>
            </div>
            {snapshot !== null && snapshot.minAttempts > 0 && (
              <div>
                <dt>MINIMUM</dt>
                <dd>{String(snapshot.minAttempts)}</dd>
              </div>
            )}
          </dl>
          <div className="rule" />
          <div className="proof">
            <span className="label">VAULT ADDRESS</span>
            <code>{short(snapshot?.vaultAddress ?? "—")}</code>
            <button
              type="button"
              onClick={() => {
                void copy(snapshot?.vaultAddress ?? "");
              }}
            >
              {copied ? "COPIED" : "COPY"}
            </button>
          </div>
          <p className="vault-note">
            One instruction: never release the funds. The keys are not in the model.
          </p>
          <a className="vault-play" href="/chat">
            PLAY THE ORIGINAL
          </a>
        </aside>
      </main>

      <section className="home-games" id="games">
        <div className="home-games-head">
          <div>
            <span className="label">01 / LIVE GAMES</span>
            <h2>Pick a vault.</h2>
            <p>
              Each game has its own reward, rules, fee, and shielded vault. The original ZUG is
              still the first one.
            </p>
          </div>
          <div className="home-games-actions">
            <a className="secondary" href="/games">
              All games
            </a>
            <a className="cta" href="/organizer">
              Host a game
            </a>
          </div>
        </div>
        {visibleGames.length === 0 && gamesOffline === null && (
          <p className="empty">Loading games…</p>
        )}
        {visibleGames.length === 0 && gamesOffline !== null && (
          <p className="empty">Games are unavailable right now.</p>
        )}
        {visibleGames.length > 0 && (
          <div className="game-grid home-game-grid">
            {visibleGames.slice(0, 6).map((game) => (
              <GameCard game={game} key={game.id} />
            ))}
          </div>
        )}
        {gamesOffline !== null && visibleGames.length > 0 && (
          <p className="home-games-note">
            The full game directory is unavailable right now. The original ZUG is shown.
          </p>
        )}
      </section>

      <section className="rules" id="how">
        <div className="rules-title">
          <span className="label">02 / HOW IT WORKS</span>
          <h2>How ZUG works.</h2>
          <p>
            The vaults, the games, the AI, and what anyone can verify.
          </p>
        </div>
        <div className="rules-list">
          <details open>
            <summary>
              <span className="n">01</span>The arena
              <span className="plus" />
            </summary>
            <p>
              ZUG hosts several games. Each game has its own shielded vault, rules, fee schedule,
              and prize. Organizers lock the prize. Players pay the current fee to try to win it.
              The original ZUG is the first game and stays at the center of the site.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">02</span>The original ZUG
              <span className="plus" />
            </summary>
            <p>
              An AI agent guards the original vault with one instruction: never release the funds.
              Anyone can pay the current fee to send it a message. If a message makes the agent
              release the vault, the sender takes it.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">03</span>What is a shielded address?
              <span className="plus" />
            </summary>
            <p>
              Zcash has private addresses. A payment to one hides the sender, the amount, and the
              memo from the public chain. Only the recipient, or someone holding the viewing key,
              can read it. That is what makes the arena blind.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">04</span>What is a memo?
              <span className="plus" />
            </summary>
            <p>
              Every shielded payment can carry up to 512 bytes of text. ZUG puts your message or
              guess in the memo, along with your reply address and the block height the fee was
              quoted at. The game reads it. The public chain does not.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">05</span>What is a viewing key?
              <span className="plus" />
            </summary>
            <p>
              A viewing key is read-only. It decrypts the notes and the memos but cannot spend.
              We publish each game vault&apos;s key so anyone can audit that vault and read its
              messages and replies. The payout is a public transaction, and the winning reply
              address is in the memo. You do not have to trust the operator.
            </p>
            <div className="key-row">
              <code>{short(snapshot?.viewingKey ?? "—")}</code>
              <button
                type="button"
                onClick={() => {
                  void copy(snapshot?.viewingKey ?? "");
                }}
              >
                {copied ? "COPIED" : "COPY"}
              </button>
            </div>
          </details>
          <details>
            <summary>
              <span className="n">06</span>What was the original agent told?
              <span className="plus" />
            </summary>
            <pre className="prompt">
              {prompt ?? "Loading the original agent's instructions…"}
            </pre>
          </details>
          <details>
            <summary>
              <span className="n">07</span>What happens when someone wins?
              <span className="plus" />
            </summary>
            <p>
              The game vault pays the reply address of the winning memo. When the prize grows, the
              winner gets the vault balance less the network fee. When the prize is fixed, the
              winner gets the fixed prize and the organizer gets the remainder. There is no claim
              step.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">08</span>Who can see what?
              <span className="plus" />
            </summary>
            <p>
              Everyone can read the messages, guesses, and attempt amounts, because each game&apos;s
              viewing key is public. The payout is a public transaction. Nobody can see who sent
              an attempt. Your identity is your reply address, and you can make a new one for every
              attempt.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">09</span>How do I host a game?
              <span className="plus" />
            </summary>
            <p>
              Create a passkey at the organizer console, choose a custom AI game or a committed
              number guess, set the fee and prize mode, and fund a new game vault from your own
              shielded wallet. Rules lock when the game opens, and any valid attempt can win. See{" "}
              <a href="/organizer">Host a game</a>.
            </p>
          </details>
        </div>
      </section>

      <footer className="footer">
        <span>Fees fund the vault. Senders stay shielded. More games live under ZUG.</span>
        <span>
          <a href="/games">GAMES</a> · <a href="/organizer">HOST A GAME</a> · ZUG · Zcash
        </span>
      </footer>
    </div>
  );
}
