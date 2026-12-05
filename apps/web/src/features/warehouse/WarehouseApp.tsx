// Existing staff workflow, shared by the standalone preview and unified app.
import React, { useState } from "react";

export function WarehouseApp() {
  const [token, login] = useState(""),
    [wh, warehouse] = useState(""),
    [orderFilter, filterOrder] = useState(""),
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
    try {
      await fn();
    } catch (e) {
      message(e instanceof Error ? e.message : String(e));
    } finally {
      loading(false);
    }
  }
  const base = "warehouse/" + wh;
  async function refresh() {
    const query = orderFilter
      ? "?order_id=" + encodeURIComponent(orderFilter)
      : "";
    queue((await request(base + "/queue" + query)).data);
  }
  const keys = React.useRef(new Map<string, string>());
  function action(path: string, body: unknown = {}) {
    return run(async () => {
      const operation = path + JSON.stringify(body);
      if (!keys.current.has(operation))
        keys.current.set(operation, crypto.randomUUID());
      await request(path, body, keys.current.get(operation));
      await refresh();
      keys.current.delete(operation);
    });
  }
  return (
    <main>
      <h1>Warehouse operations</h1>
      <p role="alert">{error}</p>
      {busy && <p role="status">Loading…</p>}
      {!token ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            run(async () => {
              const result = await request("auth/login", {
                email: f.get("email"),
                password: f.get("password"),
              });
              login(result.access_token);
              warehouse(String(result.user.warehouse_ids[0] || ""));
            });
          }}
        >
          <label>
            Email <input name="email" type="email" required />
          </label>{" "}
          <label>
            Password <input name="password" type="password" required />
          </label>{" "}
          <button disabled={busy}>Sign in</button>
        </form>
      ) : (
        <fieldset disabled={busy}>
          <label>
            Warehouse ID{" "}
            <input
              type="number"
              min="1"
              value={wh}
              onChange={(e) => {
                warehouse(e.target.value);
                queue(null);
              }}
            />
          </label>{" "}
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
          <button onClick={() => run(refresh)}>Load queue</button>{" "}
          <button
            onClick={() => {
              login("");
              queue(null);
              keys.current.clear();
            }}
          >
            Sign out
          </button>
          {data &&
            Object.entries(data).map(([section, rows]: [string, any[]]) => (
              <section key={section}>
                <h2>{section[0].toUpperCase() + section.slice(1)}</h2>
                {!rows.length ? (
                  <p>No entries.</p>
                ) : (
                  rows.map((r, i) => (
                    <article
                      key={i}
                      style={{
                        padding: "0.65rem 0",
                        borderBottom: "1px solid #ccd6da",
                      }}
                    >
                      {Object.entries(r).map(([k, v]) => (
                        <span key={k} style={{ marginRight: "1rem" }}>
                          {k.replaceAll("_", " ")}{" "}
                          <strong>{String(v ?? "—")}</strong>
                        </span>
                      ))}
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
                      {section === "shipments" && r.status === "shipped" && (
                        <button
                          onClick={() =>
                            action(
                              base + "/shipments/" + r.shipment_id + "/events",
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
                              action("transfers/" + r.transfer_id + "/dispatch")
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
                                new FormData(e.currentTarget).get("quantity"),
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
