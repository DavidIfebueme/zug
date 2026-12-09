import { describe, expect, it } from "vitest";
import { validateTestnetAddress } from "./address.js";

const valid =
  "utest1h2x7fckvr6nhkpueqhe6gxtkacrsxq286wgppa7q6k6g8yevxxr577tkxlaqrhrhra6p8nk2rmckeuex4w62x0ck97grvy5f0vkgz4yx";

describe("address", () => {
  it("accepts a unified testnet address", () => {
    expect(validateTestnetAddress(valid)).toBeNull();
  });

  it("rejects a tampered address", () => {
    expect(validateTestnetAddress(`${valid.slice(0, -1)}y`)).not.toBeNull();
  });

  it("rejects mainnet and transparent addresses", () => {
    expect(validateTestnetAddress("u1abc")).not.toBeNull();
    expect(validateTestnetAddress("tmVNYZhAQMp61GkauCYV5R4eVKpxzzMZBJF")).not.toBeNull();
  });
});
