import { describe, expect, it } from "vitest";
import { validateAddress } from "./address.js";

const testnet =
  "utest1h2x7fckvr6nhkpueqhe6gxtkacrsxq286wgppa7q6k6g8yevxxr577tkxlaqrhrhra6p8nk2rmckeuex4w62x0ck97grvy5f0vkgz4yx";
const mainnet =
  "u1m3zg5dyayfvdv0zx3r4jp7gt0hjp5ytv9e95s0dx77hkn0ae7yymf9qw3jm0r89t4fz824t34hghawcyc0drx3twmyhfj7fzrgq7gw2a";

describe("address", () => {
  it("accepts a unified testnet address on testnet", () => {
    expect(validateAddress(testnet, "testnet")).toBeNull();
  });

  it("accepts a unified mainnet address on mainnet", () => {
    expect(validateAddress(mainnet, "mainnet")).toBeNull();
  });

  it("rejects a mainnet address on testnet and the reverse", () => {
    expect(validateAddress(mainnet, "testnet")).not.toBeNull();
    expect(validateAddress(testnet, "mainnet")).not.toBeNull();
  });

  it("rejects a tampered address", () => {
    expect(validateAddress(`${mainnet.slice(0, -1)}y`, "mainnet")).not.toBeNull();
  });

  it("rejects transparent addresses", () => {
    expect(validateAddress("tmVNYZhAQMp61GkauCYV5R4eVKpxzzMZBJF", "mainnet")).not.toBeNull();
    expect(validateAddress("tmVNYZhAQMp61GkauCYV5R4eVKpxzzMZBJF", "testnet")).not.toBeNull();
  });
});
