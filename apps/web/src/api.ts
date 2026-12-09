import type { Snapshot } from "./types";

const base = String(import.meta.env.VITE_AGENT_URL ?? "http://localhost:8787");

export async function fetchSnapshot(): Promise<Snapshot> {
  const response = await fetch(`${base}/api/snapshot`, { cache: "no-store" });
  if (!response.ok) throw new Error(`Agent returned ${String(response.status)}`);
  return (await response.json()) as Snapshot;
}
