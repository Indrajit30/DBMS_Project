import type { WarehouseLocationsResponse } from "../../../../../backend/src/shared/operations";
// Existing staff workflow, shared by the standalone preview and unified app.
import React, { useState } from "react";
import "./warehouse-workspace.css";

export function WarehouseApp() {
  const [locations, setLocations] = useState<
    { warehouse_id: number; name: string; region: string }[]
  >([]);
  const [access, setAccess] = useState<WarehouseLocationsResponse | null>(null);
  const [tab, setTab] = useState("all"),
    [search, setSearch] = useState("");
  const [success, setSuccess] = useState("");
  const [queueLoading, setQueueLoading] = useState(false);
  const [token, login] = useState(""),
    [wh, warehouse] = useState(""),
    [orderFilter, filterOrder] = useState(
      new URLSearchParams(location.search).get("order") ?? "",
    ),
    [data, queue] = useState<Record<string, any[]> | null>(null),
    [error, message] = useState(""),
    [busy, loading] = useState(false);
  async function request(
    path: string,
    body?: unknown,
    key?: string,
    session = token,
  ) {
    const r = await fetch("/api/" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + session,
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = await r.json();
    if (!r.ok) throw Error(json.error?.message || "Request failed");
    return json;
  }
  async function run(fn: () => Promise<void>) {
    loading(true);
    message("");
    setSuccess("");
    try {
      await fn();
    } catch (e) {
      message(e instanceof Error ? e.message : String(e));
    } finally {
      loading(false);
    }
  }
  const base = "warehouse/" + wh;
  async function loadQueue(warehouseId: string, session = token) {
    setQueueLoading(true);
    try {
      const query = orderFilter
        ? "?order_id=" + encodeURIComponent(orderFilter)
        : "";
      queue(
        (
          await request(
            "warehouse/" + warehouseId + "/queue" + query,
            undefined,
            undefined,
            session,
          )
        ).data,
      );
    } finally {
      setQueueLoading(false);
    }
  }
  async function refresh() {
    await loadQueue(wh);
  }
  const keys = React.useRef(new Map<string, string>());
  function action(path: string, body: unknown = {}) {
    return run(async () => {
      const operation = path + JSON.stringify(body);
      if (!keys.current.has(operation))
        keys.current.set(operation, crypto.randomUUID());
      await request(path, body, keys.current.get(operation));
      await refresh();
      setSuccess(
        "Task completed. The queue now reflects the latest stock and shipment state.",
      );
      keys.current.delete(operation);
    });
  }
  return (
    <main className="warehouse-workspace">
      <div className="workspace-heading">
        <div>
          <div className="workspace-kicker">FIELDWORK / FULFILLMENT DESK</div>
          <h1>Warehouse operations</h1>
          <p>
            Pick, pack, dispatch and receive. Every task stays connected to its
            order.
          </p>
        </div>
        <span className="workspace-badge">Simulated carrier events</span>
      </div>
      {error && (
        <p className="workspace-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="workspace-success" role="status">
          {success}
        </p>
      )}
      {!token ? (
        <form
          className="warehouse-signin"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            run(async () => {
              const result = await request("auth/login", {
                email: f.get("email"),
                password: f.get("password"),
              });
              if (!["warehouse_employee", "manager"].includes(result.user.role))
                throw Error(
                  "Use a warehouse employee or manager account for this workspace.",
                );
              const assignment: WarehouseLocationsResponse = await request(
                "warehouse/locations",
                undefined,
                undefined,
                result.access_token,
              );
              const available = assignment.data;
              setAccess(assignment);
              setLocations(available);
              const desired = new URLSearchParams(location.search).get(
                "warehouse",
              );
              const first = String(
                available.find(
                  (w: { warehouse_id: number }) =>
                    String(w.warehouse_id) === desired,
                )?.warehouse_id ??
                  available[0]?.warehouse_id ??
                  "",
              );
              warehouse(first);
              login(result.access_token);
              if (first) await loadQueue(first, result.access_token);
            });
          }}
        >
          <label>
            Email <input name="email" type="email" required />
          </label>{" "}
          <label>
            Password <input name="password" type="password" required />
          </label>{" "}
          <button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          {busy && (
            <p className="workspace-signin-progress" role="status">
              Connecting to your warehouse workspace…
            </p>
          )}
        </form>
      ) : (
        <fieldset disabled={busy}>
          <aside className="workspace-scope" aria-label="Warehouse access">
            <div>
              <div className="workspace-kicker">WAREHOUSE NETWORK</div>
              <h2>
                {access?.network_warehouse_count !== undefined
                  ? `${access.network_warehouse_count} warehouses in the network`
                  : "Warehouse access"}
              </h2>
              <p id="warehouse-scope-detail">
                {access?.access_scope === "network"
                  ? `Manager access · You can view all ${locations.length} warehouses.`
                  : `Employee access · You are assigned to ${locations.length} warehouses. Your selector lists only those locations.`}
              </p>
            </div>
            {access?.access_scope === "network" ? (
              <a href="/manager/">Open network overview →</a>
            ) : (
              <span>Managers can view the full network.</span>
            )}
          </aside>
          <div className="workspace-controls">
            <label>
              {access?.access_scope === "network"
                ? "Network warehouses"
                : "Your assigned warehouses"}
              <select
                aria-label="Warehouse"
                aria-describedby="warehouse-scope-detail"
                value={wh}
                onChange={(e) => {
                  warehouse(e.target.value);
                  queue(null);
                  setSuccess("");
                }}
              >
                {locations.map((w) => (
                  <option key={w.warehouse_id} value={w.warehouse_id}>
                    {w.name} · {w.region}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Order ID (optional){" "}
              <input
                type="number"
                min="1"
                step="1"
                value={orderFilter}
                onChange={(e) => {
                  filterOrder(e.target.value);
                  queue(null);
                }}
              />
            </label>{" "}
            <button
              disabled={!wh}
              aria-busy={queueLoading}
              onClick={() => run(refresh)}
            >
              {queueLoading ? "Loading queue…" : "Load queue"}
            </button>{" "}
            <button
              onClick={() => {
                login("");
                queue(null);
                keys.current.clear();
              }}
            >
              Sign out
            </button>
          </div>
          {!wh && (
            <p>
              No active warehouses are assigned to this account. Contact your
              manager.
            </p>
          )}
          {queueLoading && (
            <WarehouseLoading
              name={
                locations.find((w) => String(w.warehouse_id) === wh)?.name ??
                "your warehouse"
              }
              refreshing={Boolean(data)}
              orderFilter={orderFilter}
            />
          )}
          {wh && !data && !queueLoading && (
            <div className="workspace-empty">
              <h2>
                {error
                  ? "Your queue could not be loaded"
                  : "Ready to load your warehouse"}
              </h2>
              <p>
                Enter an order ID to locate a specific customer order. Leave it
                empty to see the latest tasks.
              </p>
            </div>
          )}
          {data && !queueLoading && (
            <>
              <div className="workspace-metrics">
                {[
                  "orders",
                  "shipments",
                  "returns",
                  "transfers",
                  "purchases",
                ].map((key) => (
                  <button
                    key={key}
                    className={tab === key ? "selected" : ""}
                    onClick={() => setTab(key)}
                  >
                    <strong>{data[key]?.length ?? 0}</strong>
                    <span>
                      {key === "orders"
                        ? "Unshipped orders"
                        : key === "shipments"
                          ? "Active shipments"
                          : key === "returns"
                            ? "Return items"
                            : key === "transfers"
                              ? "Transfer lines"
                              : "Supplier orders"}
                    </span>
                  </button>
                ))}
              </div>
              <div className="workspace-tools">
                <div role="group" aria-label="Task views">
                  {[
                    "all",
                    "orders",
                    "shipments",
                    "returns",
                    "transfers",
                    "purchases",
                    "history",
                  ].map((key) => (
                    <button
                      aria-pressed={tab === key}
                      key={key}
                      onClick={() => setTab(key)}
                    >
                      {key === "all"
                        ? "All tasks"
                        : key[0].toUpperCase() + key.slice(1)}
                    </button>
                  ))}
                </div>
                <label>
                  Search loaded tasks
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Product, order or tracking code"
                  />
                </label>
              </div>
              <p className="workspace-hint">
                Showing up to 100 recent rows per task type and 50 stock events.
                Orders and shipments may overlap while an order is packed.{" "}
                {orderFilter &&
                  "Order filter applies to orders, shipments and returns."}
              </p>
            </>
          )}
          {data &&
            !queueLoading &&
            Object.entries(data)
              .filter(([section]) => tab === "all" || tab === section)
              .map(([section, rows]: [string, any[]]) => (
                <section key={section} className="workspace-section">
                  <p className="workspace-section-help">
                    {sectionHelp[section]}
                  </p>
                  <h2>{section[0].toUpperCase() + section.slice(1)}</h2>
                  {!rows.some((r) =>
                    JSON.stringify(r)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  ) ? (
                    <p className="workspace-empty">
                      No {section === "history" ? "stock events" : section} in
                      this view.{" "}
                      {section === "orders"
                        ? "New customer reservations appear here."
                        : "Use Load queue to refresh."}
                    </p>
                  ) : (
                    rows
                      .filter((r) =>
                        JSON.stringify(r)
                          .toLowerCase()
                          .includes(search.toLowerCase()),
                      )
                      .map((r, i) => (
                        <article
                          key={i}
                          style={{
                            padding: "0.65rem 0",
                            borderBottom: "1px solid #ccd6da",
                          }}
                        >
                          <TaskDetails section={section} row={r} />
                          {section === "purchases" && (
                            <div>
                              <h3>
                                PO #{r.purchase_order_id} · {r.supplier_name}
                              </h3>
                              <p>
                                {r.status.replaceAll("_", " ")}
                                {r.expected_on &&
                                  ` · Expected ${r.expected_on}`}
                              </p>
                              <p className="small">
                                Record only physically received units. Use the
                                same supplier batch for partial receipts on this
                                line.
                              </p>
                              {r.items
                                .filter(
                                  (i: any) =>
                                    i.received_quantity < i.ordered_quantity,
                                )
                                .map((i: any) => (
                                  <form
                                    key={i.po_item_id}
                                    className="purchase-receipt"
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      const f = new FormData(e.currentTarget);
                                      action(
                                        base +
                                          "/purchases/" +
                                          r.purchase_order_id +
                                          "/items/" +
                                          i.po_item_id +
                                          "/receive",
                                        {
                                          quantity: Number(f.get("quantity")),
                                          lot_code: String(f.get("lot")),
                                          ...(f.get("expiry")
                                            ? {
                                                expires_on: String(
                                                  f.get("expiry"),
                                                ),
                                              }
                                            : {}),
                                        },
                                      );
                                    }}
                                  >
                                    <strong>
                                      {i.product_name} · {i.received_quantity}/
                                      {i.ordered_quantity} received
                                    </strong>
                                    <label>
                                      Units received
                                      <input
                                        name="quantity"
                                        type="number"
                                        min={1}
                                        max={
                                          i.ordered_quantity -
                                          i.received_quantity
                                        }
                                        required
                                      />
                                    </label>
                                    <label>
                                      Supplier batch code
                                      <input
                                        name="lot"
                                        required
                                        maxLength={100}
                                        defaultValue={i.lot_code ?? ""}
                                        readOnly={Boolean(i.lot_code)}
                                      />
                                    </label>
                                    {!i.lot_code && (
                                      <label>
                                        Batch expiry (optional)
                                        <input name="expiry" type="date" />
                                      </label>
                                    )}
                                    <button>Record supplier receipt</button>
                                  </form>
                                ))}
                            </div>
                          )}
                          {section === "orders" && (
                            <button
                              onClick={() =>
                                action(base + "/orders/" + r.order_id + "/pack")
                              }
                            >
                              Pick and pack
                            </button>
                          )}
                          {section === "shipments" &&
                            ["pending", "packed"].includes(r.status) && (
                              <button
                                onClick={() =>
                                  action(
                                    base +
                                      "/shipments/" +
                                      r.shipment_id +
                                      "/dispatch",
                                  )
                                }
                              >
                                Dispatch shipment
                              </button>
                            )}
                          {section === "shipments" &&
                            r.status === "shipped" && (
                              <button
                                onClick={() =>
                                  action(
                                    base +
                                      "/shipments/" +
                                      r.shipment_id +
                                      "/events",
                                    { event_type: "in_transit" },
                                  )
                                }
                              >
                                Simulate in transit
                              </button>
                            )}
                          {section === "shipments" &&
                            ["shipped", "in_transit"].includes(r.status) && (
                              <button
                                onClick={() =>
                                  action(
                                    base +
                                      "/shipments/" +
                                      r.shipment_id +
                                      "/events",
                                    { event_type: "delivered" },
                                  )
                                }
                              >
                                Simulate delivery
                              </button>
                            )}
                          {section === "returns" &&
                            (r.received_quantity === 0 ? (
                              <button
                                onClick={() =>
                                  action(
                                    base +
                                      "/returns/" +
                                      r.return_item_id +
                                      "/receive",
                                  )
                                }
                              >
                                Receive return
                              </button>
                            ) : (
                              ["restockable", "damaged", "quarantine"].map(
                                (outcome) => (
                                  <button
                                    key={outcome}
                                    onClick={() =>
                                      action(
                                        base +
                                          "/returns/" +
                                          r.return_item_id +
                                          "/inspect",
                                        { outcome },
                                      )
                                    }
                                  >
                                    {outcome}
                                  </button>
                                ),
                              )
                            ))}
                          {section === "transfers" &&
                            String(r.source_warehouse_id) === wh &&
                            ["approved", "picking"].includes(r.status) && (
                              <button
                                onClick={() =>
                                  action(
                                    "transfers/" + r.transfer_id + "/dispatch",
                                  )
                                }
                              >
                                Dispatch transfer
                              </button>
                            )}
                          {section === "transfers" &&
                            String(r.destination_warehouse_id) === wh &&
                            ["in_transit", "partially_received"].includes(
                              r.status,
                            ) &&
                            r.remaining > 0 && (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const q = Number(
                                    new FormData(e.currentTarget).get(
                                      "quantity",
                                    ),
                                  );
                                  action(
                                    "transfers/" + r.transfer_id + "/receive",
                                    {
                                      items: [
                                        {
                                          transfer_item_id: Number(
                                            r.transfer_item_id,
                                          ),
                                          received_quantity: q,
                                        },
                                      ],
                                    },
                                  );
                                }}
                              >
                                <label>
                                  Received units{" "}
                                  <input
                                    name="quantity"
                                    type="number"
                                    min="1"
                                    max={r.remaining}
                                    required
                                  />
                                </label>{" "}
                                <button>Record receipt</button>
                              </form>
                            )}
                        </article>
                      ))
                  )}
                </section>
              ))}
        </fieldset>
      )}
    </main>
  );
}

const sectionHelp: Record<string, string> = {
  purchases:
    "Supplier orders submitted by a manager. Partial receipts increase physical stock; expired or held batches stay unavailable.",
  orders:
    "Reserved customer orders. Pick and pack creates a shipment; dispatch records stock leaving the building.",
  shipments:
    "Dispatch packed shipments, then record simulated transit and delivery updates for the customer.",
  returns:
    "Receive physical items first. Inspect them before releasing any restockable units for sale.",
  transfers:
    "Dispatch at the source warehouse; record physical receipt at the destination.",
  history:
    "Stock activity: positive numbers add units, negative numbers remove units. Reserved units belong to customer orders or transfers.",
};
function TaskDetails({
  section,
  row: r,
}: {
  section: string;
  row: Record<string, any>;
}) {
  const date = (value: string) => new Date(value).toLocaleString();
  return (
    <div className="task-details">
      {r.order_id && (
        <span>
          order id <strong>{r.order_id}</strong>
        </span>
      )}
      {section === "orders" && (
        <>
          <h3>{r.products}</h3>
          <p>
            {r.reserved_units} units reserved here · Placed {date(r.placed_at)}
          </p>
        </>
      )}
      {section === "shipments" && (
        <>
          <h3>Shipment #{r.shipment_id}</h3>
          <span className="task-status">{r.status.replaceAll("_", " ")}</span>
          {r.tracking_code && <p>{r.tracking_code}</p>}
          {r.eta && <p>Estimated arrival {date(r.eta)}</p>}
        </>
      )}
      {section === "returns" && (
        <>
          <h3>{r.product_name}</h3>
          <p>
            {r.rma_code} · {r.requested_quantity} requested ·{" "}
            {r.received_quantity} received
          </p>
          <span className="task-status">
            {r.received_quantity
              ? "Ready for inspection"
              : "Awaiting physical receipt"}
          </span>
        </>
      )}
      {section === "transfers" && (
        <>
          <h3>Transfer #{r.transfer_id}</h3>
          <p>
            {r.source_name} → {r.destination_name} · {r.remaining} units
            outstanding
          </p>
          <span className="task-status">{r.status.replaceAll("_", " ")}</span>
        </>
      )}
      {section === "history" && (
        <>
          <h3>{r.event_type.replaceAll("_", " ")}</h3>
          <p>
            Lot #{r.lot_id} · {date(r.occurred_at)}
          </p>
          <p>
            Physical stock {r.on_hand_delta > 0 ? "+" : ""}
            {r.on_hand_delta} · Reserved {r.reserved_delta > 0 ? "+" : ""}
            {r.reserved_delta} · On hold {r.unavailable_delta > 0 ? "+" : ""}
            {r.unavailable_delta}
          </p>
        </>
      )}
    </div>
  );
}

function WarehouseLoading({
  name,
  refreshing,
  orderFilter,
}: {
  name: string;
  refreshing: boolean;
  orderFilter: string;
}) {
  return (
    <div className="workspace-loading">
      <div
        className="workspace-loading-banner"
        role="status"
        aria-live="polite"
      >
        <span className="workspace-loading-mark" aria-hidden="true" />
        <div>
          <div className="workspace-kicker">FULFILLMENT DESK</div>
          <h2>
            {refreshing ? "Refreshing" : "Loading"} {name}
          </h2>
          <p>
            {orderFilter
              ? `Finding activity for order #${orderFilter}. `
              : "Gathering your latest warehouse activity. "}
            Orders, shipments, returns and incoming stock will appear here.
          </p>
        </div>
        <span className="workspace-loading-caption">
          This can take a few moments
        </span>
      </div>
      <div className="workspace-loading-preview" aria-hidden="true">
        <div className="workspace-metrics workspace-loading-metrics">
          {[
            "Unshipped orders",
            "Active shipments",
            "Return items",
            "Transfer lines",
            "Supplier orders",
          ].map((label) => (
            <div className="workspace-metric-placeholder" key={label}>
              <span className="workspace-skeleton skeleton-number" />
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="workspace-loading-toolbar">
          <span className="workspace-skeleton" />
          <span className="workspace-skeleton" />
        </div>
        {[0, 1].map((index) => (
          <div className="workspace-loading-card" key={index}>
            <span className="workspace-skeleton skeleton-title" />
            <span className="workspace-skeleton skeleton-copy" />
            <div className="workspace-loading-row">
              <span className="workspace-skeleton skeleton-copy" />
              <span className="workspace-skeleton skeleton-action" />
            </div>
            <div className="workspace-loading-row">
              <span className="workspace-skeleton skeleton-copy" />
              <span className="workspace-skeleton skeleton-action" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
