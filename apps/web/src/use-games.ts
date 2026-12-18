import { useEffect, useState } from "react";
import { fetchGames } from "./api";
import type { GameSummary } from "./types";

export function useGames(): {
  readonly games: readonly GameSummary[] | null;
  readonly offline: string | null;
} {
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

  return { games, offline };
}
