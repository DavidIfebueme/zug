import { bech32, bech32m } from "@scure/base";

export function validateTestnetAddress(value: string): string | null {
  const address = value.trim();
  if (address.length === 0) return "Paste your shielded testnet address.";
  const lower = address.toLowerCase();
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
