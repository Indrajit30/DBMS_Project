import { useEffect, useState } from "react";
import type { AlertDetail, ManagerApi } from "../types";
import { date, day, days, History, pct, Severity, StagePill, State, TYPE_LABEL, useAction, useLoad } from "../ui";

const STEPS = ["open", "acknowledged", "actioned", "reassessed", "resolved"];

export function AlertView({ api, id }: { api: ManagerApi; id: number }) {
  const load = useLoad(() => api.alert(id), [id]);
  const managers = useLoad(() => api.managers());
  const action = useAction();
  const [reason, setReason] = useState("");
  const a = load.data;
  const done = a?.stage === "resolved" || a?.stage === "dismissed";
  const act = (name: Parameters<ManagerApi["act"]>[1], body: Record<string, unknown> = {}) => action.run(async () => { load.setData(await api.act(id, name, body)); setReason(""); });
  return (
    <State loading={load.loading && !a} error={load.error} retry={load.reload}>
      {a && <>
        <p className="crumbs"><a href="#/alerts">Action queue</a> / Alert {a.alert_id}</p>
        <div className="title"><div><h1>{a.headline}</h1><p className="tags"><Severity value={a.severity} /><span className="pill">{TYPE_LABEL[a.alert_type]}</span><span>{a.product_name} · {a.sku}</span></p></div></div>
        <ol className="steps" aria-label="Alert stage">{STEPS.map((s) => <li key={s} aria-current={a.stage === s ? "step" : undefined} className={STEPS.indexOf(a.stage) >= STEPS.indexOf(s) ? "on" : ""}>{s}</li>)}{a.stage === "dismissed" && <li className="on" aria-current="step">dismissed</li>}</ol>
        {action.error && <p className="error" role="alert">{action.error}</p>}
        <div className="grid split">
          <div>
            <section className="card"><h2>Why this was flagged</h2>
              <p>{a.evidence.reason}</p>
              <dl className="facts wide"><div><dt>Rule</dt><dd>{a.evidence.threshold}</dd></div><div><dt>Dates checked</dt><dd>{day(a.evidence.window.from)} – {day(a.evidence.window.to)}</dd></div><div><dt>Sample</dt><dd>{a.evidence.sample_size.toLocaleString()} {a.evidence.sample_label}</dd></div><div><dt>Next check</dt><dd>{date(a.next_evaluation_at)}</dd></div></dl>
              {!a.condition_active && <p className="note">The latest check no longer finds this problem. Reassess, then resolve it.</p>}
            </section>
            {a.evidence.cover && <section className="card"><h2>Stock against demand, by delivery region</h2>
              <div className="scroll"><table><thead><tr><th>Warehouse</th><th className="n">Available</th><th className="n">Demand per day</th><th className="n">Days of stock</th><th>Level</th></tr></thead><tbody>
                {a.evidence.cover.map((c) => <tr key={c.warehouse_id}><td><strong>{c.warehouse_name}</strong><small>{c.region} deliveries</small></td><td className="n">{c.available}</td><td className="n">{c.daily_demand === null ? "—" : Math.round(c.daily_demand * 10) / 10}</td><td className="n"><strong>{days(c.days_cover)}</strong></td>
                  <td>{c.state === "insufficient_history" ? <span className="pill">Not enough data</span> : c.state === "no_recent_demand" ? <span className="pill">No recent demand</span> : <span className="meter"><i className={(c.days_cover ?? 0) < 8 ? "low" : ""} style={{ width: `${Math.min(100, ((c.days_cover ?? 0) / 60) * 100)}%` }} /></span>}</td></tr>)}
              </tbody></table></div><p className="muted">Days of stock = available ÷ daily demand. It is a planning guide, not a prediction. Past stockouts can hide real demand.</p></section>}
            {a.evidence.proposal && <TransferBox api={api} alert={a} onChange={load.setData} locked={done || a.stage === "actioned"} />}
            {a.evidence.quality && <section className="card"><h2>Defect-related returns</h2>
              <div className="grid two"><div className="stat bad"><span>Lot {a.evidence.quality.lot_code}</span><b>{pct(a.evidence.quality.rate)}</b><small>{a.evidence.quality.defects} of {a.evidence.quality.delivered} delivered units</small></div><div className="stat"><span>Other lots of this product</span><b>{pct(a.evidence.quality.other_rate)}</b><small>{a.evidence.quality.other_defects} of {a.evidence.quality.other_delivered} delivered units</small></div></div>
              <a className="button primary" href={`#/quality/${a.evidence.quality.lot_id}`}>Open lot investigation</a></section>}
          </div>
          <aside>
            <section className="card"><h2>Owner and stage</h2>
              <p>Owner: <strong>{a.owner ?? "No one yet"}</strong> <StagePill value={a.stage} /></p>
              {!done && <>
                <label>Assign to<select value="" disabled={action.busy} onChange={(e) => e.target.value && act("assign", { user_id: e.target.value })}><option value="">Choose a manager</option>{managers.data?.map((m) => <option key={m.user_id} value={m.user_id}>{m.email}</option>)}</select></label>
                <div className="buttons">{a.stage === "open" && <button className="primary" disabled={action.busy} onClick={() => act("acknowledge")}>Acknowledge</button>}<button disabled={action.busy} onClick={() => act("reassess")}>Reassess now</button></div>
                <label>Reason or note<textarea value={reason} maxLength={500} rows={2} onChange={(e) => setReason(e.target.value)} /></label>
                <div className="buttons"><button disabled={action.busy || !reason.trim()} onClick={() => act("resolve", { note: reason, accept_mitigation: a.condition_active })}>{a.condition_active ? "Resolve: fix accepted" : "Resolve"}</button><button disabled={action.busy || !reason.trim()} onClick={() => act("dismiss", { reason })}>Dismiss</button></div>
                <p className="muted">Acknowledging does not fix the problem. Resolving and dismissing need a reason.</p>
              </>}
            </section>
            <section className="card"><h2>Audit history</h2><History entries={a.history} /></section>
          </aside>
        </div>
      </>}
    </State>
  );
}

function TransferBox({ api, alert, onChange, locked }: { api: ManagerApi; alert: AlertDetail; onChange: (a: AlertDetail) => void; locked: boolean }) {
  const p = alert.evidence.proposal!;
  const limit = Math.min(p.destination_need, p.source_surplus);
  const [quantity, setQuantity] = useState(p.quantity), [note, setNote] = useState(""), [checked, setChecked] = useState(false);
  useEffect(() => setQuantity(p.quantity), [p.quantity]);
  const action = useAction();
  const approval = alert.evidence.approval;
  return (
    <section className="card accent"><h2>Proposed transfer: {p.source_name} → {p.destination_name}</h2>
      <dl className="facts wide"><div><dt>{p.destination_name} needs up to</dt><dd>{p.destination_need} units</dd></div><div><dt>{p.source_name} can spare</dt><dd>{p.source_surplus} units</dd></div><div><dt>Kept safe at {p.source_name}</dt><dd>{p.source_protection} units</dd></div><div><dt>Already on the way</dt><dd>{p.destination_inbound} units</dd></div><div><dt>Transit time</dt><dd>{p.transit_days} days</dd></div><div><dt>From lots</dt><dd>{p.lots.map((l) => `${l.lot_code} (${l.quantity})`).join(", ")}</dd></div></dl>
      <p className="note">{p.note}</p>
      {approval?.state === "done" ? <p className="success" role="status">Approved: {approval.quantity} units, transfer #{approval.transfer_id}. Warehouse staff can now ship it. <a href="#/transfers">See transfers</a></p> : !locked && <>
        <label>Units to move (up to {limit})<input type="number" min={1} max={limit} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} /></label>
        <label>Note or rejection reason<textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> I reviewed the evidence. Stock will be checked again before anything is reserved.</label>
        {action.error && <p className="error" role="alert">{action.error}</p>}
        <div className="buttons"><button className="primary" disabled={action.busy || !checked || !(quantity >= 1 && quantity <= limit)} onClick={() => action.run(async () => onChange(await api.approve(alert.alert_id, quantity, note)))}>{action.busy ? "Checking stock…" : `Approve ${quantity || 0} units`}</button>
          <button disabled={action.busy || !note.trim()} onClick={() => action.run(async () => onChange(await api.reject(alert.alert_id, note)))}>Reject with reason</button></div>
      </>}
    </section>
  );
}
