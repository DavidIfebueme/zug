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

export type ToastTone = "info" | "success" | "error" | "payout";

export interface Toast {
  readonly id: string;
  readonly tone: ToastTone;
  readonly title: string;
  readonly body?: string;
  readonly action?: { readonly label: string; readonly run: () => void };
  readonly dismiss?: () => void;
}

export function Toasts({
  items
}: {
  readonly items: readonly Toast[];
}): ReactElement | null {
  if (items.length === 0) return null;
  return (
    <div className="toasts" aria-live="polite">
      {items.map((toast) => (
        <div className={`toast ${toast.tone}`} key={toast.id} role="status">
          <div className="toast-head">
            <span>{toast.title}</span>
            {toast.dismiss !== undefined && (
              <button type="button" aria-label="Dismiss notification" onClick={toast.dismiss}>
                ×
              </button>
            )}
          </div>
          {toast.body !== undefined && <p>{toast.body}</p>}
          {toast.action !== undefined && (
            <button type="button" className="toast-action" onClick={toast.action.run}>
              {toast.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
