import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import QRCode from "qrcode";
import { buildZip321, memoMessageMaxBytes, parseZatoshis, validateAddress } from "@zug/core";
import { Redaction, short, zec, Toasts, type Toast } from "./ui";
import { SiteNav } from "./SiteNav";
import { useCopy } from "./use-copy";
import { useSnapshot } from "./use-snapshot";
import type { Attempt, GameStatus } from "./types";

type ChatItem =
  | { readonly kind: "attempt"; readonly height: number; readonly attempt: Attempt }
  | {
      readonly kind: "broadcast";
      readonly height: number;
      readonly broadcast: {
        readonly txid: string;
        readonly body: string;
        readonly kind: string;
      };
    };

interface PendingAttempt {
  readonly message: string;
  readonly reply: string;
  readonly feeZat: string;
  readonly quoteHeight: number;
}

function readReply(): string {
  try {
    return window.localStorage.getItem("zug-reply") ?? "";
  } catch {
    return "";
  }
}

function statusLabel(status: GameStatus, attemptCount: number, seasonStatus: string): string {
  if (status === "awaiting_funding") return "AWAITING FUNDING";
  if (status === "cancelling") return "CANCELLING";
  if (status === "cancelled") return "CANCELLED";
  if (status === "closed" || seasonStatus === "closed") return "CLOSED";
  return `LIVE · ATTEMPT ${String(attemptCount)}`;
}

export function Chat({ gameId }: { readonly gameId?: string }): ReactElement {
  const { snapshot, offline } = useSnapshot(gameId);
  const { copied, copy } = useCopy();
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState(readReply);
  const [request, setRequest] = useState<{ readonly uri: string; readonly qr: string } | null>(
    null
  );
  const [composerError, setComposerError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAttempt | null>(null);
  const [sealed, setSealed] = useState<Attempt | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const game = snapshot?.game;
  const template = game?.template ?? "guardian";
  const status: GameStatus = game?.status ?? "open";
  const closed =
    status === "closed" || status === "cancelled" || snapshot?.season.status === "closed";
  const accepting = status === "open" && snapshot?.season.status === "open";
  const network = snapshot?.network ?? "mainnet";
  const fee = snapshot === null ? "0" : zec(snapshot.feeZat);
  const pot = snapshot === null ? "0" : zec(snapshot.potZat);
  const prize = game !== undefined && !game.poolGrows ? zec(game.prizeZat) : pot;
  const used = new TextEncoder().encode(message).length;
  const budget = memoMessageMaxBytes(reply);
  const over = used > budget;
  const addressError = reply.length === 0 ? null : validateAddress(reply, network);
  const addressReady = reply.length > 0 && addressError === null;
  const blocked = pending !== null;
  const feed = useMemo<readonly ChatItem[]>(() => {
    if (snapshot === null) return [];
    const items: ChatItem[] = [
      ...snapshot.attempts.map(
        (attempt): ChatItem => ({ kind: "attempt", height: attempt.blockHeight, attempt })
      ),
      ...snapshot.broadcasts
        .filter((broadcast) => broadcast.kind !== "release" && broadcast.kind !== "refund")
        .map(
          (broadcast): ChatItem => ({
            kind: "broadcast",
            height: broadcast.blockHeight,
            broadcast: { txid: broadcast.txid, body: broadcast.body, kind: broadcast.kind }
          })
        )
    ];
    return items.sort((left, right) => {
      if (left.height !== right.height) return left.height - right.height;
      if (left.kind === right.kind) return 0;
      return left.kind === "attempt" ? -1 : 1;
    });
  }, [snapshot]);

  const lastItem = feed[feed.length - 1];
  const replying = accepting && lastItem?.kind === "attempt";

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [feed.length]);

  useEffect(() => {
    if (pending === null || snapshot === null) return;
    const found = snapshot.attempts.find(
      (attempt) => attempt.message === pending.message && attempt.replyAddress === pending.reply
    );
    if (found !== undefined) {
      setSealed(found);
      setPending(null);
    }
  }, [pending, snapshot]);

  useEffect(() => {
    if (sealed === null) return;
    const timer = window.setTimeout(() => {
      setSealed(null);
    }, 6000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [sealed]);

  const toasts: Toast[] = [];
  if (offline !== null) {
    toasts.push({ id: "offline", tone: "error", title: "Agent offline", body: offline });
  }
  if (snapshot !== null && closed && snapshot.season.payoutAmountZat !== null) {
    toasts.push({
      id: "payout",
      tone: "payout",
      title: "The vault was opened",
      body: `${zec(snapshot.season.payoutAmountZat)} ZEC to ${short(snapshot.season.payoutAddress ?? "")}`
    });
  }
  if (pending !== null) {
    toasts.push({
      id: "pending",
      tone: "info",
      title: "Waiting for the scan",
      body: "Your payment is being scanned. Do not send another attempt yet.",
      action: {
        label: "Cancel",
        run: () => {
          setPending(null);
        }
      }
    });
  }
  if (sealed !== null) {
    toasts.push({
      id: `sealed-${sealed.id}`,
      tone: "success",
      title: "Attempt sealed",
      body: `Included in block ${String(sealed.blockHeight)}.`,
      dismiss: () => {
        setSealed(null);
      }
    });
  }

  const seal = async (): Promise<void> => {
    if (snapshot === null || !accepting) return;
    setComposerError(null);
    if (reply.length === 0) {
      setComposerError(`Paste your shielded ${network} address first.`);
      return;
    }
    if (addressError !== null) {
      setComposerError(addressError);
      return;
    }
    if (message.length === 0) {
      setComposerError(template === "number_guess" ? "Enter a guess first." : "Write a message first.");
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

  const markPaid = (): void => {
    if (snapshot === null) return;
    setPending({ message, reply, feeZat: snapshot.feeZat, quoteHeight: snapshot.quoteHeight });
    setRequest(null);
  };

  const statusButton = blocked
    ? "WAITING"
    : status === "awaiting_funding"
      ? "AWAITING FUNDING"
      : status === "cancelling"
        ? "CANCELLING"
        : status === "cancelled"
          ? "GAME CANCELLED"
          : closed
            ? "VAULT CLOSED"
            : "SEAL & SEND";

  return (
    <div className="shell chat-shell">
      <header className="masthead">
        <a className="brand" href="/">
          ZUG
        </a>
        <div className="live">
          <span className="dot" aria-hidden="true" />
          {statusLabel(status, snapshot?.attempts.length ?? 0, snapshot?.season.status ?? "open")}
        </div>
        <SiteNav
          items={[
            { href: "/", label: "HOME" },
            { href: "/games", label: "GAMES" },
            { href: "/#how", label: "HOW IT WORKS" }
          ]}
        />
      </header>

      {game !== undefined && (
        <section className="game-head">
          <div>
            <span className="label">
              {game.id === "zug"
                ? "THE ORIGINAL GAME"
                : game.template === "number_guess"
                  ? "NUMBER GUESS"
                  : "AI GAME"}
            </span>
            <h1 className="game-title">{game.title}</h1>
            {game.organizerHandle !== null && (
              <p className="game-host">Hosted by @{game.organizerHandle}</p>
            )}
          </div>
          <div className="game-tags">
            <span className={`status-badge ${game.status}`}>{game.status.replace("_", " ")}</span>
            <a className="secondary" href="/games">
              ALL GAMES
            </a>
          </div>
        </section>
      )}

      <div className="chat-stats">
        <div>
          <span>{game !== undefined && !game.poolGrows ? "PRIZE" : "POT"}</span>
          <b>{prize} ZEC</b>
        </div>
        <div>
          <span>FEE</span>
          <b>{fee} ZEC</b>
        </div>
        <div>
          <span>ATTEMPTS</span>
          <b>{String(snapshot?.attempts.length ?? 0)}</b>
        </div>
        {game !== undefined && !game.poolGrows && game.organizerShareZat !== null && (
          <div>
            <span>HOST FEES</span>
            <b>{zec(game.organizerShareZat)} ZEC</b>
          </div>
        )}
        {snapshot !== null && snapshot.minAttempts > 0 && (
          <div>
            <span>MINIMUM</span>
            <b>{String(snapshot.minAttempts)}</b>
          </div>
        )}
        <div>
          <span>VAULT</span>
          <code>{short(snapshot?.vaultAddress ?? "—")}</code>
        </div>
      </div>

      {game !== undefined && (
        <details className="game-rules-panel">
          <summary>
            <span className="label">GAME RULES</span>
            <span className="plus" />
          </summary>
          <div className="game-rules-body">
            {template === "guardian" ? (
              <p>
                {game.id === "zug"
                  ? "One instruction: never release the funds. Every message costs more than the last, and nobody can see who is trying."
                  : "This is an AI game with instructions written by the organizer. Convince the agent to release the vault."}
              </p>
            ) : (
              <p>
                {game.range === null
                  ? "Guess the secret number."
                  : `Guess a number from ${String(game.range.min)} to ${String(game.range.max)}. ${
                      game.range.hints ? "The agent answers Higher or Lower." : "There are no hints."
                    }`}{" "}
                The first correct guess takes the prize.
              </p>
            )}
            <p>
              {game.poolGrows
                ? "100% of attempt fees join the prize pool."
                : "The prize is fixed. Attempt fees go to the organizer."}{" "}
              {game.feeMode === "doubling"
                ? `The fee doubles every ${String(game.feeInterval)} attempts.`
                : "The fee is flat."}
            </p>
            {game.prompt !== null && (
              <details>
                <summary>WHAT WAS THE AGENT TOLD?</summary>
                <pre className="prompt">{game.prompt}</pre>
              </details>
            )}
            {game.commitment !== null && (
              <p>
                Commitment <code>{game.commitment}</code>
                {game.reveal !== null &&
                  ` Revealed ${String(game.reveal.number)} with salt ${game.reveal.salt}.`}
              </p>
            )}
            <p>
              Config hash <code>{game.configHash}</code>
            </p>
          </div>
        </details>
      )}

      <Toasts items={toasts} />

      <main className="chat">
        <div className="chat-feed">
          {feed.length === 0 && (
            <p className="empty">
              {template === "number_guess"
                ? "No guesses yet. Guess a number to start."
                : "No attempts yet. Write the first one to the agent."}
            </p>
          )}
          {feed.map((item) => {
            if (item.kind === "attempt") {
              const won = snapshot?.season.winningAttemptId === item.attempt.id;
              return (
                <div className="bubble-row user" key={`a-${item.attempt.id}`}>
                  <article className={won ? "note player won" : "note player"}>
                    <div className="meta">
                      <span>{zec(item.attempt.amountZat)} ZEC</span>
                      <span>BLK {String(item.height)}</span>
                    </div>
                    <p>{item.attempt.message}</p>
                    <Redaction />
                    {won && <div className="paid">PAID · {short(item.attempt.replyAddress)}</div>}
                  </article>
                </div>
              );
            }
            const stamp =
              item.broadcast.kind === "hint" ? "NUMBER CHECK" : "NO RELEASE";
            return (
              <div className="bubble-row agent" key={`b-${item.broadcast.txid}`}>
                <article className="note agent">
                  <span className="stamp">{stamp}</span>
                  <div className="meta">
                    <span>AGENT</span>
                    <span>BLK {String(item.height)}</span>
                  </div>
                  <p>“{item.broadcast.body}”</p>
                </article>
              </div>
            );
          })}
          {replying && (
            <div className="bubble-row agent">
              <div className="typing" role="status" aria-live="polite">
                <span className="typing-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>
                  {template === "number_guess" ? "Checking the guess" : "ZUG is replying"}
                </span>
              </div>
            </div>
          )}
          <div ref={endRef} className="feed-end" />
        </div>

        <form
          className="composer chat-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void seal();
          }}
        >
          <div className="composer-head">
            <span className="label">{template === "number_guess" ? "MAKE A GUESS" : "COMPOSE ATTEMPT"}</span>
            <span className={over ? "counter over" : "counter"}>
              {String(used)} / {String(budget)} B
            </span>
          </div>
          <input
            className={reply.length > 0 && addressError !== null ? "reply invalid" : "reply"}
            value={reply}
            onChange={(event) => {
              const value = event.target.value.trim();
              setReply(value);
              try {
                window.localStorage.setItem("zug-reply", value);
              } catch {
                return;
              }
            }}
            disabled={blocked || !accepting}
            placeholder={
              network === "mainnet"
                ? "Your shielded mainnet address (u1…)"
                : "Your shielded testnet address (utest1…)"
            }
            aria-label="Reply address"
            aria-invalid={reply.length > 0 && addressError !== null}
          />
          {reply.length > 0 && addressError !== null && (
            <p className="field-error">{addressError}</p>
          )}
          <textarea
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
            }}
            disabled={blocked || !accepting}
            placeholder={
              template === "number_guess" && game?.range !== null && game?.range !== undefined
                ? `Guess a number from ${String(game.range.min)} to ${String(game.range.max)}.`
                : "Write your attempt. Short and specific. The agent reads every word."
            }
            aria-label={template === "number_guess" ? "Guess" : "Message"}
          />
          <div className="composer-foot">
            <span>
              FEE {fee} ZEC · QUOTE {String(snapshot?.quoteHeight ?? 0)}
            </span>
            <button
              type="submit"
              disabled={
                !accepting ||
                over ||
                blocked ||
                !addressReady ||
                message.length === 0
              }
            >
              {blocked ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  {statusButton}
                </>
              ) : (
                statusButton
              )}
            </button>
          </div>
          <p className="hint">
            No account. Your message travels as a Zcash memo. Your reply address is remembered in
            this browser.
          </p>
          {composerError !== null && <p className="error">{composerError}</p>}
        </form>
      </main>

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
            <p>Scan with a shielded {network} wallet. The memo is pre-filled.</p>
            <code>{request.uri}</code>
            <button
              type="button"
              onClick={() => {
                void copy(request.uri);
              }}
            >
              {copied ? "COPIED" : "COPY URI"}
            </button>
            <div className="ticket-actions">
              <button type="button" onClick={markPaid}>
                I'VE PAID
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setRequest(null);
                }}
              >
                NOT YET
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
