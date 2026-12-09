export const MEMO_MAX_BYTES = 512;
export const MEMO_VERSION = 1;
export const MEMO_PREFIX = "zug";
export const MEMO_FLAT_MESSAGE_MAX_BYTES = 280;
export const MEMO_FIXED_OVERHEAD_BYTES = 8;
export const MEMO_HEIGHT_MAX_BYTES = 8;

export interface Memo {
  readonly version: typeof MEMO_VERSION;
  readonly quoteHeight: number;
  readonly replyAddress: string;
  readonly message: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function memoMessageMaxBytes(replyAddress: string): number {
  const computed =
    MEMO_MAX_BYTES -
    MEMO_FIXED_OVERHEAD_BYTES -
    MEMO_HEIGHT_MAX_BYTES -
    encoder.encode(replyAddress).length;
  return Math.min(MEMO_FLAT_MESSAGE_MAX_BYTES, computed);
}

export function encodeMemo(memo: Memo): Uint8Array {
  if (!Number.isSafeInteger(memo.quoteHeight) || memo.quoteHeight < 0) {
    throw new RangeError("Invalid quote height");
  }
  if (memo.replyAddress.length === 0) throw new RangeError("Reply address is required");
  if (memo.message.length === 0) throw new RangeError("Message is required");
  const text = [
    MEMO_PREFIX,
    String(memo.version),
    String(memo.quoteHeight),
    memo.replyAddress,
    memo.message
  ].join("|");
  const bytes = encoder.encode(text);
  if (bytes.length > MEMO_MAX_BYTES) throw new RangeError("Memo exceeds 512 bytes");
  return bytes;
}

export function parseMemo(bytes: Uint8Array): Memo {
  if (bytes.length > MEMO_MAX_BYTES) throw new RangeError("Memo exceeds 512 bytes");
  const text = decoder.decode(bytes).replace(/\0+$/, "");
  const parts = text.split("|");
  if (parts.length < 5) throw new RangeError("Invalid memo");
  const [prefix, version, height, reply, ...messageParts] = parts;
  if (prefix !== MEMO_PREFIX) throw new RangeError("Invalid memo prefix");
  if (version !== String(MEMO_VERSION)) throw new RangeError("Unsupported memo version");
  if (height === undefined || !/^\d+$/.test(height)) throw new RangeError("Invalid quote height");
  if (reply === undefined || reply.length === 0) throw new RangeError("Missing reply address");
  const message = messageParts.join("|");
  if (message.length === 0) throw new RangeError("Missing message");
  const quoteHeight = Number(height);
  if (!Number.isSafeInteger(quoteHeight)) throw new RangeError("Quote height out of range");
  return { version: MEMO_VERSION, quoteHeight, replyAddress: reply, message };
}
