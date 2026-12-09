import type { ReactElement } from "react";
import { formatZecTrimmed, parseZatoshis } from "@zug/core";

const BAR_WIDTHS = [16, 7, 21, 5, 12, 9] as const;

export function zec(value: string): string {
  return formatZecTrimmed(parseZatoshis(BigInt(value)));
}

export function short(value: string): string {
  return value.length <= 22 ? value : `${value.slice(0, 12)}…${value.slice(-6)}`;
}

export function Redaction(): ReactElement {
  return (
    <div className="redact">
      <span className="bars" aria-hidden="true">
        {BAR_WIDTHS.map((width) => (
          <i key={width} style={{ width }} />
        ))}
      </span>
      <span>IDENTITY SEALED</span>
    </div>
  );
}
