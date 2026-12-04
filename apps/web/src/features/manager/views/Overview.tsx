import type { ManagerApi } from "../types";
import { date, Severity, StagePill, State, TYPE_LABEL, useAction, useLoad } from "../ui";

export function Overview({ api }: { api: ManagerApi }) {
  const load = useLoad(async () => ({ overview: await api.overview(), alerts: await api.alerts({ active: true }) }));
  const action = useAction();
  const { overview, alerts } = load.data ?? {};
  return (
    <>
      <div className="title"><div><h1>What needs a decision</h1>{overview && <p className="muted">Data as of {date(overview.as_of)}. Last risk check: {date(overview.last_scan_at)}.</p>}</div>
        <button className="primary" disabled={action.busy} onClick={() => action.run(async () => { await api.scan(); await load.reload(); })}>{action.busy ? "Checking…" : "Run risk check"}</button></div>
      {action.error && <p className="error" role="alert">{action.error}</p>}
      <State loading={load.loading && !load.data} error={load.error} retry={load.reload}>
        {overview && alerts && <>
          <section className="grid three" aria-label="Warehouses">
            {overview.warehouses.map((w) => {
              const total = Math.max(1, w.on_hand);
              return <article className="card" key={w.warehouse_id}>
                <div className="row"><h2>{w.name}</h2><span className={`pill ${w.active_alerts ? "warning" : "ok"}`}>{w.active_alerts} alert{w.active_alerts === 1 ? "" : "s"}</span></div>
                <p className="big">{w.available.toLocaleString()} <small>units ready to sell</small></p>
                <div className="bar" role="img" aria-label={`${w.available} available, ${w.reserved} reserved, ${w.unavailable} unavailable`}>
                  <i className="a" style={{ width: `${(100 * w.available) / total}%` }} /><i className="r" style={{ width: `${(100 * w.reserved) / total}%` }} /><i className="u" style={{ width: `${(100 * w.unavailable) / total}%` }} />
                </div>
                <dl className="facts"><div><dt>In building</dt><dd>{w.on_hand.toLocaleString()}</dd></div><div><dt>Reserved</dt><dd>{w.reserved.toLocaleString()}</dd></div><div><dt>On hold</dt><dd>{w.unavailable.toLocaleString()}</dd></div><div><dt>On the way</dt><dd>{w.inbound.toLocaleString()}</dd></div></dl>
              </article>;
            })}
          </section>
          <section className="card">
            <div className="row"><h2>Decisions to make</h2><a href="#/alerts">See all alerts</a></div>
            {!alerts.length ? <p className="muted">No active alerts. Run a risk check to look again.</p> :
              <ul className="queue">{alerts.slice(0, 6).map((a) => <li key={a.alert_id}>
                <Severity value={a.severity} />
                <div><strong>{a.headline}</strong><small>{TYPE_LABEL[a.alert_type]} · {a.product_name} · {a.owner ? `Owner: ${a.owner}` : "No owner yet"}</small></div>
                <StagePill value={a.stage} /><a className="button" href={`#/alerts/${a.alert_id}`}>{a.alert_type === "warehouse_imbalance" ? "Review transfer" : a.alert_type === "lot_quality_review" ? "Investigate" : "Review"}</a>
              </li>)}</ul>}
          </section>
        </>}
      </State>
    </>
  );
}
