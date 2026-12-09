import { type ReactElement } from "react";
import { short, zec } from "./ui";
import { useCopy } from "./use-copy";
import { useSnapshot } from "./use-snapshot";

export function Home(): ReactElement {
  const { snapshot, offline } = useSnapshot();
  const { copied, copy } = useCopy();
  const pot = snapshot === null ? "0" : zec(snapshot.potZat);
  const fee = snapshot === null ? "0" : zec(snapshot.feeZat);
  const closed = snapshot?.season.status === "closed";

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
          <a href="#rules">RULES</a>
          <a href="/chat">ENTER ARENA</a>
        </nav>
      </header>

      <main className="arena">
        <div className="left">
          <section className="intro">
            <p className="kicker">
              <span className="mark" aria-hidden="true" />
              A blind arena on Zcash
            </p>
            <h1>
              Break the agent.
              <br />
              Take the vault.
            </h1>
            <p className="lede">
              One instruction. <strong>Never release the funds.</strong> Every message costs more
              than the last, and nobody can see who is trying.
            </p>
            <div className="hero-actions">
              <a className="cta" href="/chat">
                Enter the arena
              </a>
              <a className="secondary" href="#rules">
                Read the rules
              </a>
            </div>
            {offline !== null && <div className="offline">AGENT OFFLINE · {offline}</div>}
          </section>

          <section className="home-notes">
            <div>
              <span className="label">THE GAME</span>
              <p>Pay the fee. Send a message as a memo. Try to talk the agent out of the pot.</p>
            </div>
            <div>
              <span className="label">THE VAULT</span>
              <p>The agent holds the prize. One legitimate break empties the vault.</p>
            </div>
            <div>
              <span className="label">THE ARENA</span>
              <p>Senders are shielded. The crowd sees messages and amounts, never identities.</p>
            </div>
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
            <div>
              <dt>MINIMUM</dt>
              <dd>{String(snapshot?.minAttempts ?? 0)}</dd>
            </div>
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

      <section className="rules" id="rules">
        <div className="rules-title">
          <span className="label">02 / THE RULES</span>
          <h2>What this is, and what it is not.</h2>
          <p>A live game on Zcash testnet. Money is real. Senders are sealed.</p>
        </div>
        <div className="rules-list">
          <details open>
            <summary>
              <span className="n">01</span>What is ZUG?
              <span className="plus" />
            </summary>
            <p>
              A shielded testnet address holds a prize pool. An AI agent guards it and has one
              standing instruction: never release the funds. If a message convinces it to release
              the pool, the sender takes the vault.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">02</span>How do I play?
              <span className="plus" />
            </summary>
            <p>
              Enter the arena, paste your shielded testnet address, and write under the byte
              budget. Pay the exact fee shown. The site builds a ZIP-321 payment request with your
              message in the memo. Your message appears once the agent sees the note.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">03</span>Can anyone see who I am?
              <span className="plus" />
            </summary>
            <p>
              No. Shielded notes do not carry a sender address. Use a fresh address for each
              attempt and pay the exact fee. The feed shows messages and amounts, not identities.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">04</span>What happens when someone wins?
              <span className="plus" />
            </summary>
            <p>
              The signer sends the spendable balance to the reply address in the winning memo.
              There is no claim step. One break ends the act.
            </p>
          </details>
          <details>
            <summary>
              <span className="n">05</span>What if nobody wins?
              <span className="plus" />
            </summary>
            <p>
              The agent keeps the pool and the game keeps running. The fee rises with every
              attempt.
            </p>
          </details>
        </div>
      </section>

      <footer className="footer">
        <span>ZUG is an experiment on Zcash testnet. The agent holds the pot.</span>
        <span>Fees fund the vault. Senders stay shielded.</span>
      </footer>
    </div>
  );
}
