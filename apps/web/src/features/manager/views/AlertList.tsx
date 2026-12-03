import { useState } from "react";
import type { AlertSummary, ManagerApi } from "../types";
import { date, Severity, StagePill, State, TYPE_LABEL, useLoad } from "../ui";

export function AlertList({ api }: { api: ManagerApi }) {
  const [type, setType] = useState(""), [active, setActive] = useState(true);
  const load = useLoad(() => api.alerts({ ...(type ? { type } : {}), active }), [type, active]);
  // One group per product, so related alerts are read together.
  const groups = new Map<string, AlertSummary[]>();
  for (const a of load.data ?? []) groups.set(a.product_name ?? "Other", [...(groups.get(a.product_name ?? "Other") ?? []), a]);
  return (
    <>
      <div className="title"><div><h1>Action queue</h1><p className="muted">One alert per product, place and risk. Repeat checks update the same alert.</p></div></div>
      <form className="filters" onSubmit={(e) => e.preventDefault()}>
        <label>Risk<select value={type} onChange={(e) => setType(e.target.value)}><option value="">All risks</option>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active only</label>
      </form>
      <State loading={load.loading} error={load.error} retry={load.reload} empty={groups.size === 0 && "No alerts match."}>
        {[...groups].map(([product, items]) => <section className="card" key={product}>
          <div className="row"><h2>{product}</h2><span className="muted">{items.length} alert{items.length === 1 ? "" : "s"}</span></div>
          <div className="scroll"><table><thead><tr><th>Level</th><th>What was found</th><th>Risk</th><th>Owner</th><th>Stage</th><th>Next check</th><th><span className="sr">Open</span></th></tr></thead>
            <tbody>{items.map((a) => <tr key={a.alert_id}><td><Severity value={a.severity} /></td><td><strong>{a.headline}</strong>{!a.condition_active && <small>No longer detected</small>}</td><td>{TYPE_LABEL[a.alert_type]}</td><td>{a.owner ?? "—"}</td><td><StagePill value={a.stage} /></td><td>{date(a.next_evaluation_at)}</td><td><a className="button" href={`#/alerts/${a.alert_id}`}>Open</a></td></tr>)}</tbody></table></div>
        </section>)}
      </State>
    </>
  );
}
