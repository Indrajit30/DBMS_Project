import type { ManagerApi } from "../types";
import { date, State, useLoad } from "../ui";

export function Transfers({ api }: { api: ManagerApi }) {
  const load = useLoad(() => api.transfers());
  return (
    <>
      <div className="title"><div><h1>Transfers</h1><p className="muted">Managers approve. Warehouse staff ship and receive. Units on the road count at neither warehouse.</p></div></div>
      <State loading={load.loading} error={load.error} retry={load.reload} empty={!load.data?.length && "No transfers yet."}>
        <section className="card scroll"><table><thead><tr><th>Transfer</th><th>Route</th><th className="n">Units</th><th className="n">Received</th><th>Status</th><th>Created</th></tr></thead><tbody>{load.data?.map((t) => <tr key={t.transfer_id}><td>#{t.transfer_id}</td><td>{t.route}</td><td className="n">{t.units}</td><td className="n">{t.received}</td><td><span className="pill stage">{t.status.replaceAll("_", " ")}</span></td><td>{date(t.created_at)}</td></tr>)}</tbody></table></section>
      </State>
    </>
  );
}
