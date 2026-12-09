import { Data } from "effect";

export class WalletError extends Data.TaggedError("WalletError")<{
  readonly operation: string;
  readonly cause: unknown;
}> {}
