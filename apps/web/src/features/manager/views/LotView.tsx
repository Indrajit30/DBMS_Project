import { useState } from "react";
import type { ManagerApi } from "../types";
import { date, day, History, pct, State, useAction, useLoad } from "../ui";

export function LotView({ api, id }: { api: ManagerApi; id: number }) {
  const load = useLoad(() => api.lot(id), [id]);
  const action = useAction();
  const [reason, setReason] = useState(""),
    [checked, setChecked] = useState(false);
  const d = load.data;
  const held = d?.signal.lot_status === "quarantined";
  const free = d?.balances.reduce((n, b) => n + b.available, 0) ?? 0,
    reserved = d?.balances.reduce((n, b) => n + b.reserved, 0) ?? 0;
  return (
    <State loading={load.loading && !d} error={load.error} retry={load.reload}>
      {d && (
        <>
          <p className="crumbs">
            <a href="#/quality">Lot quality</a> / {d.signal.lot_code}
          </p>
          <div className="title">
            <div>
              <h1>
                Lot {d.signal.lot_code} · {d.signal.product_name}
              </h1>
              <p className="tags">
                <span className={`pill ${held ? "critical" : ""}`}>
                  {held ? "Quarantined" : `Lot ${d.signal.lot_status}`}
                </span>
                {d.case && (
                  <span>
                    Case {d.case.case_code}: {d.case.status}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="grid split">
            <div>
              <section className="card">
                <h2>Evidence</h2>
                <p>{d.signal.reason}</p>
                <div className="grid two">
                  <div
                    className={`stat ${d.signal.verdict === "investigate" ? "bad" : ""}`}
                  >
                    <span>This lot</span>
                    <b>{pct(d.signal.rate)}</b>
                    <small>
                      {d.signal.defects} of {d.signal.delivered} delivered units
                    </small>
                  </div>
                  <div className="stat">
                    <span>Other lots, same dates</span>
                    <b>{pct(d.signal.other_rate)}</b>
                    <small>
                      {d.signal.other_defects} of {d.signal.other_delivered}{" "}
                      delivered units
                    </small>
                  </div>
                </div>
                <p className="muted">
                  Deliveries {day(d.window.from)} – {day(d.window.to)}, each
                  given the same time to be returned.
                </p>
                {d.returns.length > 0 && (
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Return reason</th>
                          <th>Inspection result</th>
                          <th className="n">Units</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.returns.map((r, i) => (
                          <tr key={i}>
                            <td>{r.reason.replaceAll("_", " ")}</td>
                            <td>{r.outcome ?? "Not inspected"}</td>
                            <td className="n">{r.units}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
              <section className="card">
                <h2>Where the units are</h2>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Warehouse</th>
                        <th className="n">In building</th>
                        <th className="n">Reserved</th>
                        <th className="n">On hold</th>
                        <th className="n">Can be sold</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.balances.map((b) => (
                        <tr key={b.warehouse_id}>
                          <td>
                            <strong>{b.warehouse_name}</strong>
                          </td>
                          <td className="n">{b.on_hand}</td>
                          <td className="n">{b.reserved}</td>
                          <td className="n">{b.unavailable}</td>
                          <td className="n">
                            <strong>{held ? 0 : b.available}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <section className="card">
                <h2>Unshipped orders holding this lot</h2>
                {!d.open_allocations.length ? (
                  <p className="muted">None.</p>
                ) : (
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Order</th>
                          <th>Customer</th>
                          <th>Warehouse</th>
                          <th className="n">Units</th>
                          <th>What happens</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.open_allocations.map((a, i) => (
                          <tr key={i}>
                            <td>#{a.order_id}</td>
                            <td>{a.customer}</td>
                            <td>{a.warehouse_name}</td>
                            <td className="n">{a.units}</td>
                            <td>
                              {held ? (
                                <span className="pill warning">
                                  Shipping blocked, needs other stock
                                </span>
                              ) : (
                                "Will be blocked if quarantined"
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {d.open_transfers.length > 0 && (
                  <>
                    <h3>Transfers</h3>
                    <ul>
                      {d.open_transfers.map((t) => (
                        <li key={t.transfer_id}>
                          #{t.transfer_id} {t.route}: {t.units} units,{" "}
                          {t.status}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
              <section className="card">
                <h2>Already shipped to customers</h2>
                <p className="muted">
                  {d.shipped_total} shipment{d.shipped_total === 1 ? "" : "s"}{" "}
                  in total. Showing the latest {d.shipped.length}.
                </p>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Shipment</th>
                        <th>Order</th>
                        <th>Customer</th>
                        <th className="n">Units</th>
                        <th>Delivered</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.shipped.map((s) => (
                        <tr key={`${s.shipment_id}-${s.order_id}`}>
                          <td>#{s.shipment_id}</td>
                          <td>#{s.order_id}</td>
                          <td>{s.customer}</td>
                          <td className="n">{s.units}</td>
                          <td>{date(s.delivered_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
            <aside>
              <section className={`card ${held ? "" : "accent"}`}>
                <h2>{held ? "Lot is quarantined" : "Quarantine this lot"}</h2>
                {held ? (
                  <ul className="plain">
                    <li>
                      <b>New orders:</b> blocked
                    </li>
                    <li>
                      <b>Shipping:</b> blocked
                    </li>
                    <li>
                      <b>Reserved units:</b> {reserved} stay with their orders
                    </li>
                  </ul>
                ) : (
                  <ul className="plain">
                    <li>
                      <b>{free} free units</b> move to hold
                    </li>
                    <li>
                      <b>New orders and shipping</b> are blocked
                    </li>
                    <li>
                      <b>{reserved} reserved units</b> stay with their orders
                      until replaced or canceled
                    </li>
                  </ul>
                )}
                <label>
                  Reason
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                {!held && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setChecked(e.target.checked)}
                    />{" "}
                    I reviewed the evidence
                  </label>
                )}
                {action.error && (
                  <p className="error" role="alert">
                    {action.error}
                  </p>
                )}
                {held ? (
                  <button
                    disabled={action.busy || !reason.trim()}
                    onClick={() =>
                      action.run(async () => {
                        load.setData(await api.release(id, reason));
                        setReason("");
                      })
                    }
                  >
                    Release lot
                  </button>
                ) : (
                  <button
                    className="danger"
                    disabled={
                      action.busy ||
                      !reason.trim() ||
                      !checked ||
                      d.signal.lot_status !== "active"
                    }
                    onClick={() =>
                      action.run(async () => {
                        load.setData(await api.quarantine(id, reason));
                        setReason("");
                        setChecked(false);
                      })
                    }
                  >
                    {action.busy ? "Working…" : "Quarantine lot"}
                  </button>
                )}
              </section>
              {held && d.open_allocations.length > 0 && (
                <section className="card">
                  <h2>Replace quarantined reservations</h2>
                  <p>
                    Move unshipped customer obligations to eligible stock in one
                    transaction. If any order cannot be fully covered, nothing
                    changes.
                  </p>
                  <button
                    disabled={action.busy || !reason.trim()}
                    onClick={() =>
                      action.run(async () => {
                        load.setData(await api.reallocate(id, reason));
                        setReason("");
                      })
                    }
                  >
                    Reallocate unshipped orders
                  </button>
                </section>
              )}
              <section className="card">
                <h2>Audit history</h2>
                <History entries={d.history} />
              </section>
            </aside>
          </div>
        </>
      )}
    </State>
  );
}
