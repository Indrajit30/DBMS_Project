import { useState } from "react";
import type { ManagerApi } from "../types";
import { State, date, useAction, useLoad } from "../ui";
type Product = { product_id: number; name: string; sku: string };
export function Purchases({ api }: { api: ManagerApi }) {
  const load = useLoad(async () => ({
    orders: (await api.purchases?.()) ?? [],
    overview: await api.overview(),
  }));
  const action = useAction();
  const [products, setProducts] = useState<Product[]>([]),
    [term, setTerm] = useState(""),
    [selected, setSelected] = useState(""),
    [notice, setNotice] = useState("");
  return (
    <>
      <div className="title">
        <div>
          <h1>Supplier replenishment</h1>
          <p className="muted">
            Order stock when a safe warehouse transfer cannot cover demand.
            Staff record physical receipts before units become available.
          </p>
        </div>
      </div>
      {action.error && (
        <p className="error" role="alert">
          {action.error}
        </p>
      )}
      {notice && (
        <p className="banner" role="status">
          {notice}
        </p>
      )}
      <State loading={load.loading} error={load.error} retry={load.reload}>
        <section className="card">
          <h2>Find a product to replenish</h2>
          <form
            className="purchase-search"
            onSubmit={(e) => {
              e.preventDefault();
              action.run(async () => {
                const r = await fetch(
                  "/api/products?" +
                    new URLSearchParams({ q: term, limit: "30" }),
                );
                if (!r.ok) throw Error("Product search failed");
                setProducts((await r.json()).data);
                setSelected("");
              });
            }}
          >
            <label>
              Product name or SKU
              <input
                required
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
            <button disabled={action.busy}>Search products</button>
          </form>
          <form
            className="purchase-form"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              action.run(async () => {
                if (!api.submitPurchase)
                  throw Error(
                    "Purchasing is available in the live application.",
                  );
                const r = await api.submitPurchase({
                  warehouse_id: Number(f.get("warehouse")),
                  supplier_name: String(f.get("supplier")),
                  expected_on: String(f.get("expected")) || undefined,
                  items: [
                    {
                      product_id: Number(selected),
                      quantity: Number(f.get("quantity")),
                    },
                  ],
                });
                setNotice(
                  `Purchase order #${r.purchase_order_id} submitted. The warehouse can now receive it.`,
                );
                await load.reload();
              });
            }}
          >
            <label>
              Product
              <select
                aria-label="Product to replenish"
                required
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                <option value="">Choose a search result</option>
                {products.map((p) => (
                  <option key={p.product_id} value={p.product_id}>
                    {p.name} · {p.sku}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Destination warehouse
              <select
                aria-label="Destination warehouse"
                name="warehouse"
                required
              >
                {load.data?.overview.warehouses.map((w) => (
                  <option key={w.warehouse_id} value={w.warehouse_id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Supplier name
              <input
                name="supplier"
                maxLength={160}
                required
                placeholder="Fictional supplier"
              />
            </label>
            <label>
              Units ordered
              <input
                name="quantity"
                type="number"
                min={1}
                max={1000000}
                required
              />
            </label>
            <label>
              Expected arrival (optional)
              <input name="expected" type="date" />
            </label>
            <button className="primary" disabled={action.busy || !selected}>
              Submit purchase order
            </button>
          </form>
          <p className="muted">
            No supplier message or payment is sent. One supplier batch per
            product line; use another purchase order for a different batch. The
            API also accepts multiple distinct product lines.
          </p>
        </section>
        <section className="card">
          <div className="row">
            <h2>Recent purchase orders</h2>
            <button
              disabled={action.busy}
              onClick={() => action.run(load.reload)}
            >
              Refresh purchase orders
            </button>
          </div>
          <p className="muted">
            Latest 100 orders. Partial receipts leave the remaining units
            outstanding.
          </p>
          {!load.data?.orders.length ? (
            <p>No supplier orders yet.</p>
          ) : (
            load.data.orders.map((po) => (
              <article className="purchase-row" key={po.purchase_order_id}>
                <div className="row">
                  <h3>
                    PO #{po.purchase_order_id} · {po.supplier_name}
                  </h3>
                  <span className="pill stage">
                    {po.status.replaceAll("_", " ")}
                  </span>
                </div>
                <p>
                  {po.warehouse_name} · Created {date(po.created_at)}
                  {po.expected_on && ` · Expected ${po.expected_on}`}
                </p>
                {po.items.map((i) => (
                  <p key={i.po_item_id}>
                    {i.product_name} · {i.received_quantity}/
                    {i.ordered_quantity} received
                    {i.lot_code && ` · Batch ${i.lot_code}`}
                  </p>
                ))}
              </article>
            ))
          )}
        </section>
      </State>
    </>
  );
}
