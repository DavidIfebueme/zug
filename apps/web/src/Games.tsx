import { useEffect, useState, type ReactElement } from "react";
import { fetchGames } from "./api";
import { short, zec } from "./ui";
import type { GameSummary } from "./types";

function statusText(status: GameSummary["status"]): string {
  if (status === "open") return "LIVE";
  if (status === "closed") return "CLOSED";
  if (status === "cancelling") return "CANCELLING";
  if (status === "cancelled") return "CANCELLED";
  return "AWAITING FUNDING";
}

export function Games(): ReactElement {
  const [games, setGames] = useState<readonly GameSummary[] | null>(null);
  const [offline, setOffline] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async (): Promise<void> => {
      try {
        const next = await fetchGames();
        if (active) {
          setGames(next);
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

  return (
    <div className="shell">
      <header className="masthead">
        <a className="brand" href="/">
          ZUG
        </a>
        <div className="live">
          <span className="dot" aria-hidden="true" />
          ALL GAMES
        </div>
        <nav className="nav">
          <a href="/">HOME</a>
          <a href="/organizer">HOST A GAME</a>
        </nav>
      </header>

      <main className="games-page">
        <section className="games-intro">
          <span className="label">ZUG GAMES</span>
          <h1>More ways to take the vault.</h1>
          <p>
            The original ZUG guardian is still here. Other organizers fund and run their own
            vaults with their own rules, fees, and prizes.
          </p>
          <div className="hero-actions">
            <a className="cta" href="/organizer">
              Host a game
            </a>
            <a className="secondary" href="/">
              Back to ZUG
            </a>
          </div>
          {offline !== null && <div className="offline">AGENT OFFLINE · {offline}</div>}
        </section>

        {games === null && offline === null && <p className="empty">Loading games…</p>}
        {games !== null && games.length === 0 && (
          <p className="empty">No games are live yet.</p>
        )}

        {games !== null && games.length > 0 && (
          <section className="game-grid">
            {games.map((game) => (
              <article className="game-card" key={game.id}>
                <div className="game-card-top">
                  <span className="label">
                    {game.id === "zug"
                      ? "THE ORIGINAL GAME"
                      : game.template === "number_guess"
                        ? "NUMBER GUESS"
                        : "AI GAME"}
                  </span>
                  <span className={`status-badge ${game.status}`}>{statusText(game.status)}</span>
                </div>
                <h2>{game.title}</h2>
                {game.organizerHandle !== null && (
                  <p className="game-host">Hosted by @{game.organizerHandle}</p>
                )}
                <p className="game-card-copy">
                  {game.template === "number_guess"
                    ? game.range === null
                      ? "Guess the secret number."
                      : `Guess ${String(game.range.min)} to ${String(game.range.max)}${
                          game.range.hints ? " with higher or lower hints." : " with no hints."
                        }`
                    : "Convince the AI host to release the vault."}
                </p>
                <dl className="game-card-stats">
                  <div>
                    <dt>{game.poolGrows ? "POT" : "PRIZE"}</dt>
                    <dd>{zec(game.poolGrows ? game.potZat : game.prizeZat)} ZEC</dd>
                  </div>
                  <div>
                    <dt>FEE</dt>
                    <dd>{zec(game.feeZat)} ZEC</dd>
                  </div>
                  <div>
                    <dt>ATTEMPTS</dt>
                    <dd>{String(game.attempts)}</dd>
                  </div>
                </dl>
                <div className="game-card-foot">
                  <code title={game.vaultAddress}>{short(game.vaultAddress)}</code>
                  <a href={`/games/${encodeURIComponent(game.id)}`}>OPEN GAME</a>
                </div>
              </article>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
