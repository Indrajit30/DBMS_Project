import type { ManagerApi } from "../types";
import { History, State, useLoad } from "../ui";

export function Audit({ api }: { api: ManagerApi }) {
  const load = useLoad(() => api.audit());
  return (
    <>
      <div className="title">
        <div>
          <h1>Audit trail</h1>
          <p className="muted">
            Manager decisions and supplier receipts, newest first.
          </p>
        </div>
      </div>
      <State loading={load.loading} error={load.error} retry={load.reload}>
        <section className="card">
          <History entries={load.data ?? []} showTarget />
        </section>
      </State>
    </>
  );
}
