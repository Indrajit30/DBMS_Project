import { useState } from "react";
import type { OperationsBriefing } from "../types";
import type { ManagerApi } from "../types";
import {
  date,
  Severity,
  StagePill,
  State,
  TYPE_LABEL,
  useAction,
  useLoad,
} from "../ui";

export function Overview({ api }: { api: ManagerApi }) {
  const load = useLoad(async () => ({
    overview: await api.overview(),
    alerts: await api.alerts({ active: true }),
    operations: await api.operations?.(),
  }));
  const action = useAction();
  const [briefing, setBriefing] = useState<OperationsBriefing | null>(null);
  const { overview, alerts, operations } = load.data ?? {};
  return (
    <>
      <div className="title">
        <div>
          <h1>What needs a decision</h1>
          {overview && (
            <p className="muted">
              Data as of {date(overview.as_of)}. Last risk check:{" "}
              {date(overview.last_scan_at)}.
            </p>
          )}
        </div>
        <button
          className="primary"
          disabled={action.busy}
          onClick={() =>
            action.run(async () => {
              await api.scan();
              await load.reload();
            })
          }
        >
          {action.busy ? "Checking…" : "Run risk check"}
        </button>
      </div>
      {action.error && (
        <p className="error" role="alert">
          {action.error}
        </p>
      )}
      <State
        loading={load.loading && !load.data}
        error={load.error}
        retry={load.reload}
      >
        {overview && alerts && (
          <>
            {operations && (
              <>
                <section
                  className="grid ops-metrics"
                  aria-label="Fulfillment pulse"
                >
                  {[
                    [operations.waiting_orders, "Orders awaiting shipment"],
                    [operations.delayed_orders, "Orders to review for delay"],
                    [operations.open_returns, "Returns to process"],
                    [operations.transfers_in_transit, "Transfers on the way"],
                  ].map(([count, label]) => (
                    <article className="card" key={label}>
                      <p className="big">{Number(count).toLocaleString()}</p>
                      <p>{label}</p>
                    </article>
                  ))}
                </section>
                <section className="card">
                  <div className="row">
                    <div>
                      <h2>Operations briefing</h2>
                      <p className="muted">
                        Orders and returns from the last{" "}
                        {operations.window_days} days; all transfers in transit.
                        Updated {date(operations.as_of)}.
                      </p>
                    </div>
                    <button
                      disabled={action.busy}
                      onClick={() =>
                        action.run(async () => {
                          const result = await api.briefing?.();
                          if (result) setBriefing(result);
                        })
                      }
                    >
                      Generate briefing
                    </button>
                  </div>
                  {briefing ? (
                    <>
                      <p className="briefing-text">{briefing.text}</p>
                      <small className="muted">
                        {briefing.note} Snapshot {date(briefing.snapshot_at)}.
                      </small>
                    </>
                  ) : (
                    <p className="muted">
                      Generate a short review of current workload. Gemini is
                      optional; a factual summary is always available.
                    </p>
                  )}
                </section>
                <section className="card">
                  <div className="row">
                    <h2>Fulfillment exceptions</h2>
                    <button
                      onClick={() => action.run(load.reload)}
                      disabled={action.busy}
                    >
                      Refresh operations
                    </button>
                  </div>
                  <p className="muted">
                    Review rule: unshipped reservations older than 48 hours or a
                    shipment past its recorded ETA. Showing up to 20 recent task
                    examples across warehouses.
                  </p>
                  {!operations.exceptions.length ? (
                    <p>No fulfillment exceptions need review.</p>
                  ) : (
                    <ul className="queue">
                      {operations.exceptions.map((e) => (
                        <li key={`${e.kind}-${e.id}-${e.warehouse_id}`}>
                          <span className="pill warning">
                            {e.kind} #{e.id}
                          </span>
                          <div>
                            <strong>{e.label}</strong>
                            <small>
                              {e.warehouse_name} · {e.detail}
                            </small>
                          </div>
                          <a
                            className="button"
                            href={
                              e.kind === "transfer"
                                ? "#/transfers"
                                : `/warehouse/?warehouse=${e.warehouse_id}${e.kind === "order" ? `&order=${e.id}` : ""}`
                            }
                          >
                            {e.kind === "transfer"
                              ? "Review transfer status"
                              : "Open warehouse tasks"}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
            <section className="grid three" aria-label="Warehouses">
              {overview.warehouses.map((w) => {
                const total = Math.max(1, w.on_hand);
                return (
                  <article className="card" key={w.warehouse_id}>
                    <div className="row">
                      <h2>{w.name}</h2>
                      <span
                        className={`pill ${w.active_alerts ? "warning" : "ok"}`}
                      >
                        {w.active_alerts} alert
                        {w.active_alerts === 1 ? "" : "s"}
                      </span>
                    </div>
                    <p className="big">
                      {w.available.toLocaleString()}{" "}
                      <small>units ready to sell</small>
                    </p>
                    <div
                      className="bar"
                      role="img"
                      aria-label={`${w.available} available, ${w.reserved} reserved, ${w.unavailable} unavailable`}
                    >
                      <i
                        className="a"
                        style={{ width: `${(100 * w.available) / total}%` }}
                      />
                      <i
                        className="r"
                        style={{ width: `${(100 * w.reserved) / total}%` }}
                      />
                      <i
                        className="u"
                        style={{ width: `${(100 * w.unavailable) / total}%` }}
                      />
                    </div>
                    <dl className="facts">
                      <div>
                        <dt>In building</dt>
                        <dd>{w.on_hand.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt>Reserved</dt>
                        <dd>{w.reserved.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt>On hold</dt>
                        <dd>{w.unavailable.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt>On the way</dt>
                        <dd>{w.inbound.toLocaleString()}</dd>
                      </div>
                    </dl>
                  </article>
                );
              })}
            </section>
            <section className="card">
              <div className="row">
                <h2>Decisions to make</h2>
                <a className="button" href="#/purchases">
                  Replenish from a supplier
                </a>
                <a href="#/alerts">See all alerts</a>
              </div>
              {!alerts.length ? (
                <p className="muted">
                  No active alerts. Run a risk check to look again.
                </p>
              ) : (
                <ul className="queue">
                  {alerts.slice(0, 6).map((a) => (
                    <li key={a.alert_id}>
                      <Severity value={a.severity} />
                      <div>
                        <strong>{a.headline}</strong>
                        <small>
                          {TYPE_LABEL[a.alert_type]} · {a.product_name} ·{" "}
                          {a.owner ? `Owner: ${a.owner}` : "No owner yet"}
                        </small>
                      </div>
                      <StagePill value={a.stage} />
                      <a className="button" href={`#/alerts/${a.alert_id}`}>
                        {a.alert_type === "warehouse_imbalance"
                          ? "Review transfer"
                          : a.alert_type === "lot_quality_review"
                            ? "Investigate"
                            : "Review"}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </State>
    </>
  );
}
