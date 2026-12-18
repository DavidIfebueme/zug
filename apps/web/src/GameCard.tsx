import type { ReactElement } from "react";
import { short, zec } from "./ui";
import type { GameSummary } from "./types";

function statusText(status: GameSummary["status"]): string {
  if (status === "open") return "LIVE";
  if (status === "closed") return "CLOSED";
  if (status === "cancelling") return "CANCELLING";
  if (status === "cancelled") return "CANCELLED";
  return "AWAITING FUNDING";
}

export function GameCard({ game }: { readonly game: GameSummary }): ReactElement {
  return (
    <article className={game.id === "zug" ? "game-card game-card-zug" : "game-card"}>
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
        <a href={game.id === "zug" ? "/chat" : `/games/${encodeURIComponent(game.id)}`}>
          OPEN GAME
        </a>
      </div>
    </article>
  );
}
