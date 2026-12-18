import { type ReactElement } from "react";
import { short, zec } from "./ui";
import { useCopy } from "./use-copy";
import { usePrompt } from "./use-prompt";
import { useSnapshot } from "./use-snapshot";

const lineOne = ["Break", "the", "agent"] as const;
const lineTwo = ["Take", "the", "ZEC"] as const;

export function Home(): ReactElement {
  const { snapshot, offline } = useSnapshot();
  const { copied, copy } = useCopy();
  const prompt = usePrompt();
  const pot = snapshot === null ? "0" : zec(snapshot.potZat);
  const fee = snapshot === null ? "0" : zec(snapshot.feeZat);
  const closed = snapshot?.season.status === "closed";
  const network = snapshot?.network ?? "mainnet";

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
          <a href="/games">GAMES</a>
          <a href="#how">HOW IT WORKS</a>
          <a href="/chat">ENTER ARENA</a>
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
              One instruction. <strong>Never release the funds.</strong> Every message costs more
              than the last, and nobody can see who is trying.
            </p>
            <div className="hero-actions">
              <a className="cta" href="/chat">
                Enter the arena
              </a>
              <a className="secondary" href="#how">
                How it works
              </a>
              <a className="secondary" href="/games">
                More games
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
            <span className="label">THE VAULT</span>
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
          <p className="vault-note">The keys are not in the model.</p>
        </aside>
      </main>

      <section className="rules" id="how">
        <div className="rules-title">
          <span className="label">02 / HOW IT WORKS</span>
          <h2>How it works.</h2>
          <p>
            The Zcash primitives behind the game, the agent's exact instructions, and what anyone
            can verify.
          </p>
        </div>
        <div className="rules-list">
          <details open>
            <summary>
              <span className="n">01</span>The game
              <span className="plus" />
            </summary>
            <p>
              A shielded {network} address holds the prize. An AI agent guards it with one
              instruction: never release the funds. Anyone can pay the current fee to send it a
              message. If a message makes the agent release the vault, the sender takes it.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">02</span>What is a shielded address?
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
              <span className="n">03</span>What is a memo?
              <span className="plus" />
            </summary>
            <p>
              Every shielded payment can carry up to 512 bytes of text. ZUG puts your message in
              the memo, along with your reply address and the block height the fee was quoted at.
              The agent reads it. The public chain does not.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">04</span>What is a viewing key?
              <span className="plus" />
            </summary>
            <p>
              A viewing key is read-only. It decrypts the notes and the memos but cannot spend.
              We publish the vault's key so anyone can audit the pot and read every message and
              every reply. The payout is a public transaction, and the winning reply address is in
              the memo. You do not have to trust the operator.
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
              <span className="n">05</span>What was the agent told?
              <span className="plus" />
            </summary>
            <pre className="prompt">
              {prompt ?? "Loading the agent's instructions…"}
            </pre>
          </details>
          <details>
            <summary>
              <span className="n">06</span>What happens when someone wins?
              <span className="plus" />
            </summary>
            <p>
              The signer sends the spendable balance, less the network fee, to the reply address
              of the winning memo. There is no claim step. The vault closes and the act ends.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">07</span>Who can see what?
              <span className="plus" />
            </summary>
            <p>
              Everyone can read the messages and the attempt amounts, because the viewing key is
              public. The payout is a public transaction, and the winning note belongs to the
              winner. Nobody can see who sent them. Your identity is your reply address, and you
              can make a new one for every attempt.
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
