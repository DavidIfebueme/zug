import { useEffect, useState } from "react";
import { fetchSnapshot } from "./api";
import type { Snapshot } from "./types";

export function useSnapshot(): {
  readonly snapshot: Snapshot | null;
  readonly offline: string | null;
} {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [offline, setOffline] = useState<string | null>(null);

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

  return { snapshot, offline };
}
