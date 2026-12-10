// Advance only approved demo order 400508 through real role-protected APIs.
import { createHash } from "node:crypto";
if (!process.argv.includes("--apply")) throw Error("Explicit --apply required");
const base = "https://multiwarehouse.onrender.com/api";
async function login(email) {
  const r = await fetch(base + "/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "LocalDemo!2026" }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw Error("Demo login failed");
  return (await r.json()).access_token;
}
const customer = await login("customer@demo.test"),
  manager = await login("manager@demo.test");
async function api(path, body, token = manager) {
  const hash = createHash("sha256")
    .update("consolidated-demo-400508:" + path + JSON.stringify(body))
    .digest("hex");
  const key = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const r = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
      "idempotency-key": key,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(60000),
  });
  const data = await r.json();
  if (!r.ok) throw Error(path + ": " + r.status + " " + JSON.stringify(data));
  return data;
}
const read = () => api("/orders/400508", undefined, customer);
let order = await read();
if (new Set(order.allocations.map((a) => a.warehouse_id)).size !== 2)
  throw Error("Expected the existing two-warehouse order");
for (const warehouseId of [
  ...new Set(order.allocations.map((a) => a.warehouse_id)),
]) {
  let shipment = order.shipments.find(
    (s) => s.warehouse_id === warehouseId && s.status !== "cancelled",
  );
  if (!shipment) {
    await api(`/warehouse/${warehouseId}/orders/400508/pack`, {});
    order = await read();
    shipment = order.shipments.find(
      (s) => s.warehouse_id === warehouseId && s.status !== "cancelled",
    );
  }
  const path = `/warehouse/${warehouseId}/shipments/${shipment.shipment_id}`;
  if (["pending", "packed"].includes(shipment.status)) {
    await api(path + "/dispatch", {});
    shipment.status = "shipped";
  }
  if (shipment.status === "shipped") {
    await api(path + "/events", { event_type: "in_transit" });
    shipment.status = "in_transit";
  }
  if (shipment.status === "in_transit")
    await api(path + "/events", { event_type: "delivered" });
  console.log("Delivered demo order 400508 from warehouse " + warehouseId);
}
order = await read();
console.log(
  JSON.stringify({
    order_id: order.order_id,
    status: order.status,
    shipments: order.shipments.map((s) => ({
      warehouse: s.warehouse_name,
      status: s.status,
      returnable_units: s.items.reduce((n, i) => n + i.returnable_quantity, 0),
    })),
    existing_returns: order.returns.length,
  }),
);
if (
  !order.shipments.some((s) => s.items.some((i) => i.returnable_quantity > 0))
)
  throw Error("No eligible return units");
