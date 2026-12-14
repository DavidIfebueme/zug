import { bech32, bech32m } from "@scure/base";

export type AddressNetwork = "mainnet" | "testnet";

export function validateAddress(value: string, network: AddressNetwork): string | null {
  const address = value.trim();
  if (address.length === 0) {
    return network === "mainnet"
      ? "Paste your shielded mainnet address."
      : "Paste your shielded testnet address.";
  }
  const lower = address.toLowerCase();
  if (network === "mainnet") {
    if (lower.startsWith("u1")) {
      try {
        const decoded = bech32m.decode(lower, 1023);
        return decoded.prefix === "u" ? null : "Use a shielded mainnet address.";
      } catch {
        return "That unified mainnet address is not valid.";
      }
    }
    if (lower.startsWith("zs1")) {
      try {
        const decoded = bech32.decode(lower, 1023);
        return decoded.prefix === "zs" ? null : "Use a shielded mainnet address.";
      } catch {
        return "That Sapling mainnet address is not valid.";
      }
    }
    return "Use a shielded mainnet address (u1… or zs1…).";
  }
  if (lower.startsWith("utest1")) {
    try {
      const decoded = bech32m.decode(lower, 1023);
      return decoded.prefix === "utest" ? null : "Use a testnet address.";
    } catch {
      return "That unified testnet address is not valid.";
    }
  }
  if (lower.startsWith("ztestsapling1")) {
    try {
      const decoded = bech32.decode(lower, 1023);
      return decoded.prefix === "ztestsapling" ? null : "Use a testnet address.";
    } catch {
      return "That Sapling testnet address is not valid.";
    }
  }
  return "Use a shielded testnet address (utest1… or ztestsapling1…).";
}
