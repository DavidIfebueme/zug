export const ZATOSHIS_PER_ZEC = 100_000_000n;
export const ZEC_DECIMALS = 8;

declare const ZatoshisBrand: unique symbol;

export type Zatoshis = bigint & { readonly [ZatoshisBrand]: true };

const ZEC_PATTERN = /^(\d+)(?:\.(\d{1,8}))?$/;

export function parseZatoshis(value: bigint): Zatoshis {
  if (value < 0n) throw new RangeError("Zatoshis cannot be negative");
  return value as Zatoshis;
}

export function parseZec(value: string): Zatoshis {
  const match = ZEC_PATTERN.exec(value);
  if (match === null) throw new RangeError("Invalid ZEC amount");
  const whole = BigInt(match[1] ?? "0");
  const fraction = (match[2] ?? "").padEnd(ZEC_DECIMALS, "0");
  return parseZatoshis(whole * ZATOSHIS_PER_ZEC + BigInt(fraction));
}

export function formatZec(value: Zatoshis): string {
  const whole = value / ZATOSHIS_PER_ZEC;
  const fraction = value % ZATOSHIS_PER_ZEC;
  return `${whole.toString()}.${fraction.toString().padStart(ZEC_DECIMALS, "0")}`;
}

export function formatZecTrimmed(value: Zatoshis): string {
  const formatted = formatZec(value);
  const trimmed = formatted.replace(/0+$/, "").replace(/\.$/, "");
  return trimmed.length === 0 ? "0" : trimmed;
}
