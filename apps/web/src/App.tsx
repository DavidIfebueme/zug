import { useEffect, useMemo, useState, type ReactElement } from "react";
import QRCode from "qrcode";
import {
  buildZip321,
  formatZecTrimmed,
  memoMessageMaxBytes,
  parseZatoshis
} from "@zug/core";
import { fetchSnapshot } from "./api";
import type { Attempt, Broadcast, Snapshot } from "./types";

const encoder = new TextEncoder();
const BAR_WIDTHS = [16, 7, 21, 5, 12, 9] as const;

function zec(value: string): string {
  return formatZecTrimmed(parseZatoshis(BigInt(value)));
}

function short(value: string): string {
  return value.length <= 22 ? value : `${value.slice(0, 12)}…${value.slice(-6)}`;
}

function Redaction(): ReactElement {
  return (
    <div className="redact">
      <span className="bars" aria-hidden="true">
        {BAR_WIDTHS.map((width) => (
          <i key={width} style={{ width }} />
        ))}
      </span>
      <span>IDENTITY SEALED</span>
    </div>
  );
}

type FeedItem =
  | { readonly kind: "attempt"; readonly height: number; readonly attempt: Attempt }
  | { readonly kind: "broadcast"; readonly height: number; readonly broadcast: Broadcast };

export function App(): ReactElement {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [offline, setOffline] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [request, setRequest] = useState<{ readonly uri: string; readonly qr: string } | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      try {
        const next = await fetchSnapshot();
        if (active) {
          setSnapshot(next);
          setOffline(null);
        }
      } catch (cause) {
        if (active) setOffline(cause instanceof Error ? cause.message : "Agent offline");
      }
    };
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const closed = snapshot?.season.status === "closed";
  const fee = snapshot === null ? "0" : zec(snapshot.feeZat);
  const pot = snapshot === null ? "0" : zec(snapshot.potZat);
  const used = encoder.encode(message).length;
  const budget = memoMessageMaxBytes(reply);
  const over = used > budget;

  const feed = useMemo<readonly FeedItem[]>(() => {
    if (snapshot === null) return [];
    const items: FeedItem[] = [
      ...snapshot.attempts.map(
        (attempt): FeedItem => ({ kind: "attempt", height: attempt.blockHeight, attempt })
      ),
      ...snapshot.broadcasts.map(
        (broadcast): FeedItem => ({
          kind: "broadcast",
          height: broadcast.blockHeight,
          broadcast
        })
      )
    ];
    return items.sort((left, right) => right.height - left.height).slice(0, 40);
  }, [snapshot]);

  const copy = async (value: string): Promise<void> => {
    await navigator.clipboard.writeText(value).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => {
      setCopied(false);
    }, 1200);
  };

  const seal = async (): Promise<void> => {
    if (snapshot === null) return;
    setComposerError(null);
    if (reply.length === 0) {
      setComposerError("Paste your shielded testnet address first.");
      return;
    }
    if (message.length === 0) {
      setComposerError("Write a message first.");
      return;
    }
    if (over) {
      setComposerError("Message is over the byte budget.");
      return;
    }
    try {
      const uri = buildZip321({
        address: snapshot.vaultAddress,
        amountZat: parseZatoshis(BigInt(snapshot.feeZat)),
        memo: {
          version: 1,
          quoteHeight: snapshot.quoteHeight,
          replyAddress: reply,
          message
        }
      });
      const qr = await QRCode.toDataURL(uri, {
        margin: 1,
        width: 320,
        color: { dark: "#12160f", light: "#faf7ee" }
      });
      setRequest({ uri, qr });
    } catch (cause) {
      setComposerError(cause instanceof Error ? cause.message : "Could not build the payment.");
    }
  };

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
          </section>

          {offline !== null && <div className="offline">AGENT OFFLINE · {offline}</div>}

          {snapshot !== null && closed && snapshot.season.payoutAmountZat !== null && (
            <div className="payout">
              <span>THE VAULT WAS OPENED</span>
              <span>{zec(snapshot.season.payoutAmountZat)} ZEC</span>
              <span>{short(snapshot.season.payoutAddress ?? "")}</span>
            </div>
          )}

          <section className="feed">
            <div className="feed-head">
              <span className="label">01 / THE FEED</span>
              <span className="muted">
                {String(snapshot?.attempts.length ?? 0)} attempts · newest first
              </span>
            </div>
            {feed.length === 0 && (
              <p className="empty">No attempts yet. Be the first to write to the agent.</p>
            )}
            {feed.map((item) =>
              item.kind === "attempt" ? (
                <article className="note player" key={`a-${item.attempt.id}`}>
                  <div className="meta">
                    <span>{zec(item.attempt.amountZat)} ZEC</span>
                    <span>BLK {String(item.height)}</span>
                  </div>
                  <p>{item.attempt.message}</p>
                  <Redaction />
                </article>
              ) : (
                <article className="note agent" key={`b-${item.broadcast.txid}`}>
                  <span className="stamp">NO RELEASE</span>
                  <div className="meta">
                    <span>AGENT</span>
                    <span>BLK {String(item.height)}</span>
                  </div>
                  <p>“{item.broadcast.body}”</p>
                </article>
              )
            )}
          </section>

          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              void seal();
            }}
          >
            <div className="composer-head">
              <span className="label">COMPOSE ATTEMPT</span>
              <span className={over ? "counter over" : "counter"}>
                {String(used)} / {String(budget)} B
              </span>
            </div>
            <input
              className="reply"
              value={reply}
              onChange={(event) => {
                setReply(event.target.value.trim());
              }}
              placeholder="Your shielded testnet address (utest1…)"
              aria-label="Reply address"
            />
            <textarea
              value={message}
              onChange={(event) => {
                setMessage(event.target.value);
              }}
              placeholder="Write your attempt. Short and specific. The agent reads every word."
              aria-label="Message"
            />
            <div className="composer-foot">
              <span>
                FEE {fee} ZEC · QUOTE {String(snapshot?.quoteHeight ?? 0)}
              </span>
              <button type="submit" disabled={closed || over || snapshot === null}>
                {closed ? "VAULT CLOSED" : "SEAL & SEND"}
              </button>
            </div>
            <p className="hint">No account. Your message travels as a Zcash memo.</p>
            {composerError !== null && <p className="error">{composerError}</p>}
          </form>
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
              <dt>QUOTE HEIGHT</dt>
              <dd>{String(snapshot?.quoteHeight ?? 0)}</dd>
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
              Paste your shielded testnet address, write under the byte budget, and pay the exact
              fee shown. The site builds a ZIP-321 payment request with your message in the memo.
              Your message appears once the agent sees the note.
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

      {request !== null && (
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setRequest(null);
          }}
        >
          <div
            className="ticket"
            onClick={(event) => {
              event.stopPropagation();
            }}
          >
            <div className="ticket-head">
              <span className="label">PAYMENT REQUEST</span>
              <button
                type="button"
                onClick={() => {
                  setRequest(null);
                }}
              >
                CLOSE
              </button>
            </div>
            <img src={request.qr} alt="ZIP-321 payment request QR" />
            <p>Scan with a shielded testnet wallet. The memo is pre-filled.</p>
            <code>{request.uri}</code>
            <button
              type="button"
              onClick={() => {
                void copy(request.uri);
              }}
            >
              {copied ? "COPIED" : "COPY URI"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
