import { formatZec, type Zatoshis } from "./money.js";
import { encodeMemo, type Memo } from "./memo.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function char(index: number): string {
  const value = ALPHABET[index];
  if (value === undefined) throw new RangeError("base64 index out of range");
  return value;
}

export function base64url(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    out += char(first >> 2);
    out += char(((first & 0x03) << 4) | ((second ?? 0) >> 4));
    if (second !== undefined) out += char(((second & 0x0f) << 2) | ((third ?? 0) >> 6));
    if (third !== undefined) out += char(third & 0x3f);
  }
  return out;
}

export interface Zip321Request {
  readonly address: string;
  readonly amountZat: Zatoshis;
  readonly memo: Memo;
}

export interface Zip321TextRequest {
  readonly address: string;
  readonly amountZat: Zatoshis;
  readonly memoText: string;
  readonly label?: string;
}

const encoder = new TextEncoder();

export function buildZip321(request: Zip321Request): string {
  if (request.address.length === 0) throw new RangeError("Address is required");
  const memo = base64url(encodeMemo(request.memo));
  const amount = formatZec(request.amountZat);
  const message = encodeURIComponent("ZUG attempt");
  return `zcash:${request.address}?amount=${amount}&memo=${memo}&message=${message}`;
}

export function buildZip321Text(request: Zip321TextRequest): string {
  if (request.address.length === 0) throw new RangeError("Address is required");
  const bytes = encoder.encode(request.memoText);
  if (bytes.length === 0) throw new RangeError("Memo is required");
  if (bytes.length > 512) throw new RangeError("Memo exceeds 512 bytes");
  const memo = base64url(bytes);
  const amount = formatZec(request.amountZat);
  const message = encodeURIComponent(request.label ?? "ZUG game funding");
  return `zcash:${request.address}?amount=${amount}&memo=${memo}&message=${message}`;
}
