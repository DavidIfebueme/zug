import type { ReactElement } from "react";
import { GameCard } from "./GameCard";
import { SiteNav } from "./SiteNav";
import { useGames } from "./use-games";

export function Games(): ReactElement {
  const { games, offline } = useGames();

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
        <SiteNav
          items={[
            { href: "/", label: "HOME" },
            { href: "/organizer", label: "HOST A GAME" }
          ]}
        />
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
              <GameCard game={game} key={game.id} />
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
