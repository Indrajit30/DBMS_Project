import type { ManagerApi } from "../types";
import { pct, State, useLoad } from "../ui";

const VERDICT = { investigate: ["critical", "Investigate"], normal: ["ok", "Normal"], low_sample: ["", "Too few units"], no_comparison: ["", "Nothing to compare"] } as const;
export function QualityList({ api }: { api: ManagerApi }) {
  const load = useLoad(() => api.lots());
  return (
    <>
      <div className="title"><div><h1>Lot quality</h1><p className="muted">A high rate is a reason to investigate. It is not proof of a defect.</p></div></div>
      <State loading={load.loading} error={load.error} retry={load.reload} empty={!load.data?.length && "No delivered lots in the dates checked."}>
        <section className="card scroll"><table><thead><tr><th>Lot</th><th>Product</th><th className="n">Defect returns</th><th className="n">Rate</th><th className="n">Other lots</th><th>Result</th><th>Lot status</th><th><span className="sr">Open</span></th></tr></thead><tbody>
          {load.data?.map((l) => <tr key={l.lot_id}><td><strong>{l.lot_code}</strong></td><td>{l.product_name}</td><td className="n">{l.defects} of {l.delivered}</td><td className="n"><strong>{pct(l.rate)}</strong></td><td className="n">{pct(l.other_rate)}<small>{l.other_defects} of {l.other_delivered}</small></td><td><span className={`pill ${VERDICT[l.verdict][0]}`}>{VERDICT[l.verdict][1]}</span></td><td>{l.lot_status}</td><td><a className="button" href={`#/quality/${l.lot_id}`}>Open</a></td></tr>)}
        </tbody></table></section>
      </State>
    </>
  );
}
