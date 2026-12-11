import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { AlertSummary, AuditEntry } from "./types";

export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await load());
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setLoading(false);
    }
  }, deps);
  useEffect(() => {
    void run();
  }, [run]);
  return { data, setData, error, loading, reload: run };
}
export function State({
  loading,
  error,
  empty,
  retry,
  children,
}: {
  loading: boolean;
  error: string;
  empty?: string | false;
  retry: () => void;
  children: ReactNode;
}) {
  if (loading)
    return (
      <p className="state" role="status">
        Loading…
      </p>
    );
  if (error)
    return (
      <div className="state error" role="alert">
        <p>{error}</p>
        <button onClick={retry}>Try again</button>
      </div>
    );
  if (empty) return <p className="state">{empty}</p>;
  return <>{children}</>;
}
/** Runs one action at a time and shows its error. */
export function useAction() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return {
    busy,
    error,
    async run(work: () => Promise<void>) {
      setBusy(true);
      setError("");
      try {
        await work();
      } catch (x) {
        setError((x as Error).message);
      } finally {
        setBusy(false);
      }
    },
  };
}
export const TYPE_LABEL: Record<string, string> = {
  low_stock_risk: "Low stock",
  slow_moving: "Slow stock",
  warehouse_imbalance: "Imbalance",
  lot_quality_review: "Possible bad lot",
};
export const date = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      }) + " UTC"
    : "—";
export const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
export const pct = (n: number | null) =>
  n === null ? "—" : `${(n * 100).toFixed(1).replace(/\.0$/, "")}%`;
export const days = (n: number | null) =>
  n === null ? "—" : `${n >= 10 ? Math.round(n) : Math.round(n * 10) / 10}`;
export const Severity = ({ value }: { value: AlertSummary["severity"] }) => (
  <span className={`pill ${value}`}>
    {value === "critical" ? "Urgent" : value === "warning" ? "Warning" : "Info"}
  </span>
);
export const StagePill = ({ value }: { value: string }) => (
  <span className="pill stage">{value}</span>
);

const ACTION: Record<string, string> = {
  purchase_submitted: "Supplier order submitted",
  purchase_received: "Supplier receipt recorded",
  alert_opened: "Alert opened by the risk check",
  alert_acknowledged: "Acknowledged",
  alert_assigned: "Owner assigned",
  alert_reassessed: "Reassessed",
  alert_resolved: "Resolved",
  alert_dismissed: "Dismissed",
  transfer_approval_started: "Transfer approval started",
  transfer_approved: "Transfer approved",
  transfer_approval_failed: "Transfer approval stopped",
  transfer_rejected: "Transfer rejected",
  lot_quarantined: "Lot quarantined",
  lot_released: "Lot released",
  lot_quarantine_swept: "Freed units moved into quarantine",
};
export function History({
  entries,
  showTarget = false,
}: {
  entries: AuditEntry[];
  showTarget?: boolean;
}) {
  if (!entries.length) return <p className="muted">No actions recorded yet.</p>;
  return (
    <ol className="history">
      {entries.map((h) => {
        const d = h.detail ?? {};
        const bits = [
          d.quantity && `${d.quantity} units`,
          (d.result as { received_quantity?: number } | undefined)
            ?.received_quantity &&
            `${(d.result as { received_quantity: number }).received_quantity} units received`,
          d.transfer_id && `transfer #${d.transfer_id}`,
          d.held_units !== undefined && `${d.held_units} units held`,
          d.reserved_units !== undefined &&
            `${d.reserved_units} still reserved`,
          d.reason ?? d.note,
        ].filter(Boolean);
        return (
          <li key={h.audit_id}>
            <strong>
              {ACTION[h.action] ?? h.action.replaceAll("_", " ")}
              {showTarget && (
                <>
                  {" "}
                  ·{" "}
                  <a
                    href={
                      h.entity_type === "lot"
                        ? `#/quality/${h.entity_id}`
                        : h.entity_type === "purchase_order"
                          ? "#/purchases"
                          : `#/alerts/${h.entity_id}`
                    }
                  >
                    {h.entity_type} {h.entity_id}
                  </a>
                </>
              )}
            </strong>
            <span>{bits.join(" · ")}</span>
            <small>
              {h.actor ?? "Risk check"} · {date(h.occurred_at)}
            </small>
          </li>
        );
      })}
    </ol>
  );
}
