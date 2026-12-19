import type { GameSummary, Snapshot } from "./types";

export function summaryFromSnapshot(snapshot: Snapshot): GameSummary {
  const game = (snapshot as { readonly game?: Snapshot["game"] }).game;
  if (game === undefined) {
    return {
      id: "zug",
      title: "ZUG",
      template: "guardian",
      status: snapshot.season.status === "closed" ? "closed" : "open",
      organizerHandle: null,
      vaultAddress: snapshot.vaultAddress,
      potZat: snapshot.potZat,
      prizeZat: snapshot.potZat,
      feeZat: snapshot.feeZat,
      attempts: snapshot.attempts.length,
      poolGrows: true,
      feeMode: "doubling",
      range: null,
      commitment: null,
      reveal: null,
      createdAt: 0,
      openedAt: 0,
      closedAt: null
    };
  }
  return {
    id: game.id,
    title: game.title,
    template: game.template,
    status: game.status,
    organizerHandle: game.organizerHandle,
    vaultAddress: snapshot.vaultAddress,
    potZat: snapshot.potZat,
    prizeZat: game.prizeZat,
    feeZat: snapshot.feeZat,
    attempts: snapshot.attempts.length,
    poolGrows: game.poolGrows,
    feeMode: game.feeMode,
    range: game.range,
    commitment: game.commitment,
    reveal: game.reveal,
    createdAt: game.createdAt,
    openedAt: game.openedAt,
    closedAt: game.closedAt
  };
}
