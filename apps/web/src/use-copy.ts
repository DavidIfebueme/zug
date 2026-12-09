import { useState } from "react";

export function useCopy(): {
  readonly copied: boolean;
  readonly copy: (value: string) => Promise<void>;
} {
  const [copied, setCopied] = useState(false);

  const copy = async (value: string): Promise<void> => {
    await navigator.clipboard.writeText(value).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => {
      setCopied(false);
    }, 1200);
  };

  return { copied, copy };
}
