// Append an active presentation workload through the real services and HTTP routes.
// Never reload the generator, rewrite historical dates, or reset existing stock.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const testMode = process.argv.includes("--test");
if (!testMode && !process.argv.includes("--apply"))
  throw Error(
    "Use --apply for Azure or --test with the isolated presentation_refresh_test database.",
  );
const require = createRequire(
  new URL("../backend/package.json", import.meta.url),
);
if (!testMode)
  Object.assign(
    process.env,
    require("dotenv").parse(
      readFileSync(new URL("../.env.azure", import.meta.url)),
    ),
  );
const target = new URL(process.env.DATABASE_URL);
if (
  testMode
    ? target.pathname !== "/presentation_refresh_test"
    : target.hostname !==
        "multiwarehouse-indrajit.postgres.database.azure.com" ||
      target.pathname !== "/multiwarehouse"
)
  throw Error("Unexpected demo database target");
process.env.GEMINI_API_KEY = "";
const { pool } = await import("../backend/dist/db/pool.js");
const { app } = await import("../backend/dist/app.js");
const { issueAccessToken } = await import("../backend/dist/auth/token.js");
const { createOrder, createReturn, cancelOrder } = await import(
  "../backend/dist/modules/orders/service.js"
);
const { readOrder } = await import("../backend/dist/modules/orders/read.js");
const { transaction } = await import(
  "../backend/dist/modules/orders/transaction.js"
);
const { submitPurchase, receivePurchase, listPurchases } = await import(
  "../backend/dist/modules/replenishment/service.js"
);
const day = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const key = (label) => {
  const h = createHash("sha256")
    .update(`active-presentation-v1:${day}:${label}`)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const report = {
  day,
  time_zone: "America/New_York",
  started_at: new Date().toISOString(),
  orders: [],
  purchases: [],
  transfers: [],
};
let server;
async function summary() {
  return (
    await pool.query(
      "SELECT min(placed_at) earliest,max(placed_at) latest,count(*)::int orders,count(*) FILTER(WHERE placed_at>now())::int future_orders FROM orders",
    )
  ).rows[0];
}
try {
  report.before = await summary();
  const people = (
    await pool.query(
      `SELECT u.user_id,u.email,u.role,u.auth_version,c.customer_id::float8 AS customer_id,COALESCE((SELECT array_agg(warehouse_id::int) FROM warehouse_memberships WHERE user_id=u.user_id),'{}') AS warehouse_ids FROM users u LEFT JOIN customers c USING(user_id) WHERE u.email IN ('customer@demo.test','staff@demo.test','manager@demo.test') AND u.status='active'`,
    )
  ).rows;
  const actor = (email) => {
    const p = people.find((p) => p.email === email + "@demo.test");
    if (!p) throw Error("Missing demo account " + email);
    return {
      userId: p.user_id,
      role: p.role,
      customerId: p.customer_id,
      warehouseIds: p.warehouse_ids,
    };
  };
  const customer = actor("customer"),
    manager = actor("manager"),
    staff = actor("staff");
  const warehouses = (
    await pool.query(
      "SELECT warehouse_id::int AS id,name,region FROM warehouses WHERE is_active ORDER BY warehouse_id",
    )
  ).rows;
  if (warehouses.length !== 3)
    throw Error("Expected exactly three active warehouses");
  const wh = (region) => {
    const w = warehouses.find((w) => w.region.toLowerCase() === region);
    if (!w) throw Error("Missing region " + region);
    return w.id;
  };
  const products = (
    await pool.query(
      "SELECT product_id::float8 AS id,sku FROM products WHERE is_active AND sku IN ('DEMO-MOUSE','DEMO-CHARGER','DEMO-CABLE','DEMO-LIGHT','DEMO-SPLIT-MOUSE')",
    )
  ).rows;
  const product = (sku) => {
    const p = products.find((p) => p.sku === "DEMO-" + sku);
    if (!p) throw Error("Missing demo product " + sku);
    return p.id;
  };
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  async function api(path, body, label, role = "manager") {
    const person = people.find((p) => p.email === role + "@demo.test");
    const r = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization:
          "Bearer " + issueAccessToken(person.user_id, person.auth_version),
        "Content-Type": "application/json",
        "Idempotency-Key": key(label),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(120000),
    });
    const value = await r.json();
    if (!r.ok)
      throw Error(`${path}: ${r.status} ${value.error?.message ?? "failed"}`);
    return value;
  }
  async function purchase(label, region, sku, quantity, received = 0) {
    const input = {
      warehouse_id: wh(region),
      supplier_name: `Presentation demo ${day} · ${label}`,
      expected_on: day,
      items: [{ product_id: product(sku), quantity }],
    };
    const po = await submitPurchase(manager, input, key("po:" + label));
    if (received) {
      const line = (await listPurchases(wh(region))).find(
        (p) => p.purchase_order_id === po.purchase_order_id,
      )?.items[0];
      if (!line) throw Error("Purchase line unavailable");
      await receivePurchase(
        staff.warehouseIds.includes(wh(region)) ? staff : manager,
        wh(region),
        po.purchase_order_id,
        line.po_item_id,
        {
          quantity: received,
          lot_code: `DEMO-${day}-${label.replaceAll(" ", "-").toUpperCase()}`,
        },
        key("receipt:" + label),
      );
    }
    report.purchases.push({
      label,
      purchase_order_id: po.purchase_order_id,
      warehouse: region,
      ordered: quantity,
      prepared_receipt: received,
    });
    return po;
  }
  // New stock is received through purchasing with a matching ledger, never injected.
  await purchase("split stock east", "east", "SPLIT-MOUSE", 12, 12);
  await purchase("split stock central", "central", "SPLIT-MOUSE", 8, 8);
  async function order(label, items, region = "east") {
    const prior = (
      await pool.query(
        "SELECT order_id FROM orders WHERE customer_id=$1 AND request_id=$2",
        [customer.customerId, key("order:" + label)],
      )
    ).rows[0];
    if (prior)
      items = (
        await pool.query(
          "SELECT product_id::float8 AS product_id,quantity FROM order_items WHERE order_id=$1 ORDER BY product_id",
          [prior.order_id],
        )
      ).rows;
    const result = await createOrder(
      customer,
      {
        service_level: "standard",
        destination: {
          name: `Presentation demo ${day} · ${label}`,
          line1: "10 Demo Avenue",
          city:
            region === "east"
              ? "Newark"
              : region === "central"
                ? "Chicago"
                : "Seattle",
          region,
          postal_code:
            region === "east"
              ? "07102"
              : region === "central"
                ? "60601"
                : "98101",
          country_code: "US",
        },
        items,
      },
      key("order:" + label),
    );
    report.orders.push({
      label,
      order_id: result.order.order_id,
      placed_at: result.order.placed_at,
      replayed: result.replayed,
    });
    console.log(
      `${label}: order #${result.order.order_id}${result.replayed ? " (existing)" : ""}`,
    );
    return result.order;
  }
  const line = (sku, quantity) => [{ product_id: product(sku), quantity }];
  const stock = (
    await pool.query(
      `SELECT b.warehouse_id,sum(b.available)::int quantity FROM inventory_balances b JOIN lots l USING(lot_id) JOIN warehouses w USING(warehouse_id) WHERE l.product_id=$1 AND l.status='active' AND (l.expires_on IS NULL OR l.expires_on>=CURRENT_DATE) AND w.is_active GROUP BY b.warehouse_id`,
      [product("SPLIT-MOUSE")],
    )
  ).rows;
  const split = await order(
    "split office order",
    line("SPLIT-MOUSE", Math.max(...stock.map((s) => s.quantity)) + 1),
  );
  if (
    new Set(
      split.allocations
        .filter((a) => a.allocated_quantity > a.released_quantity)
        .map((a) => a.warehouse_id),
    ).size < 2
  )
    throw Error("Split scenario did not span warehouses");
  await order("east mouse picking", line("MOUSE", 2));
  await order("east charger picking", line("CHARGER", 1));
  await order("central mouse picking", line("MOUSE", 2), "central");
  await order("west desk setup", line("LIGHT", 2), "west");
  async function stage(label, sku, quantity, region, desired) {
    let o = await order(label, line(sku, quantity), region);
    for (const warehouseId of [
      ...new Set(o.allocations.map((a) => a.warehouse_id)),
    ]) {
      let shipment = o.shipments.find(
        (s) => s.warehouse_id === warehouseId && s.status !== "cancelled",
      );
      if (!shipment) {
        await api(
          `warehouse/${warehouseId}/orders/${o.order_id}/pack`,
          {},
          "pack:" + label + ":" + warehouseId,
        );
        o = await transaction((db) =>
          readOrder(db, customer.customerId, o.order_id),
        );
        shipment = o.shipments.find(
          (s) => s.warehouse_id === warehouseId && s.status !== "cancelled",
        );
      }
      const path = `warehouse/${warehouseId}/shipments/${shipment.shipment_id}`;
      if (
        desired !== "packed" &&
        ["pending", "packed"].includes(shipment.status)
      ) {
        await api(
          path + "/dispatch",
          {},
          "dispatch:" + label + ":" + warehouseId,
        );
        shipment.status = "shipped";
      }
      if (
        ["in_transit", "delivered"].includes(desired) &&
        shipment.status === "shipped"
      ) {
        await api(
          path + "/events",
          { event_type: "in_transit" },
          "transit:" + label + ":" + warehouseId,
        );
        shipment.status = "in_transit";
      }
      if (desired === "delivered" && shipment.status === "in_transit")
        await api(
          path + "/events",
          { event_type: "delivered" },
          "delivery:" + label + ":" + warehouseId,
        );
    }
    return transaction((db) => readOrder(db, customer.customerId, o.order_id));
  }
  await stage("east packed mouse", "MOUSE", 2, "east", "packed");
  await stage("east packed cable", "CABLE", 2, "east", "packed");
  await stage("central packed mouse", "MOUSE", 2, "central", "packed");
  await stage("east parcel in transit", "CHARGER", 1, "east", "in_transit");
  await stage("central parcel in transit", "MOUSE", 1, "central", "in_transit");
  await stage("completed charger delivery", "CHARGER", 1, "east", "delivered");
  for (const [label, sku, region, receive] of [
    ["mouse return awaiting receipt", "MOUSE", "east", false],
    ["cable return awaiting inspection", "CABLE", "east", true],
    ["central return awaiting receipt", "MOUSE", "central", false],
  ]) {
    const o = await stage(label, sku, 2, region, "delivered");
    const item = o.shipments.flatMap((s) => s.items)[0];
    const r = await createReturn(
      customer,
      {
        items: [
          {
            shipment_item_id: item.shipment_item_id,
            quantity: 1,
            reason: "changed_mind",
          },
        ],
      },
      key("return:" + label),
    );
    const ri = (
      await pool.query(
        "SELECT return_item_id,received_quantity FROM return_items WHERE return_id=$1",
        [r.result.return_id],
      )
    ).rows[0];
    if (receive && ri.received_quantity === 0)
      await api(
        `warehouse/${wh(region)}/returns/${ri.return_item_id}/receive`,
        {},
        "return-receipt:" + label,
      );
    report.orders.find((row) => row.label === label).return_id = Number(
      r.result.return_id,
    );
  }
  const cancel = await order("partially cancelled order", line("MOUSE", 3));
  await cancelOrder(
    customer,
    cancel.order_id,
    { items: [{ order_item_id: cancel.items[0].order_item_id, quantity: 1 }] },
    key("cancel:partial"),
  );
  await purchase("east mouse replenishment", "east", "MOUSE", 20);
  await purchase("central cable replenishment", "central", "CABLE", 20);
  await purchase("east partial charger receipt", "east", "CHARGER", 10, 4);
  for (const [label, source, destination, quantity, dispatch] of [
    ["approved east transfer", "east", "central", 4, false],
    ["incoming east transfer", "central", "east", 3, true],
  ]) {
    const saved = (
      await pool.query(
        "SELECT transfer_id::float8 id FROM transfers WHERE requested_by=$1 AND request_id=$2",
        [manager.userId, key("transfer:" + label)],
      )
    ).rows[0];
    let id = saved?.id;
    if (!id) {
      const lot = (
        await pool.query(
          `SELECT b.lot_id::float8 lot_id FROM inventory_balances b JOIN lots l USING(lot_id) WHERE b.warehouse_id=$1 AND l.product_id=$2 AND b.available>=$3 AND l.status='active' AND (l.expires_on IS NULL OR l.expires_on>=CURRENT_DATE) ORDER BY b.available DESC,b.lot_id LIMIT 1`,
          [wh(source), product("MOUSE"), quantity],
        )
      ).rows[0];
      if (!lot) throw Error("No safe demo transfer stock");
      id = (
        await api(
          "transfers",
          {
            source_warehouse_id: wh(source),
            destination_warehouse_id: wh(destination),
            items: [{ lot_id: lot.lot_id, quantity }],
          },
          "transfer:" + label,
        )
      ).data.operation_id;
    }
    if (dispatch) {
      const status = (
        await pool.query("SELECT status FROM transfers WHERE transfer_id=$1", [
          id,
        ])
      ).rows[0].status;
      if (["approved", "picking"].includes(status))
        await api(`transfers/${id}/dispatch`, {}, "transfer-dispatch:" + label);
    }
    await pool.query(
      `INSERT INTO transfer_events(transfer_id,event_type,actor_user_id,details,source_event_key) VALUES($1,'presentation_demo',$2,$3::jsonb,'presentation-label') ON CONFLICT(transfer_id,source_event_key) DO NOTHING`,
      [
        id,
        manager.userId,
        JSON.stringify({ presentation_demo: true, day, label }),
      ],
    );
    report.transfers.push({ label, transfer_id: id, source, destination });
  }
  report.after = await summary();
  report.queues = [];
  for (const w of warehouses) {
    const q = (await api(`warehouse/${w.id}/queue`, undefined, "queue:" + w.id))
      .data;
    report.queues.push({
      warehouse_id: w.id,
      name: w.name,
      ...Object.fromEntries(
        Object.entries(q)
          .filter(([name]) => name !== "history")
          .map(([name, rows]) => [name, rows.length]),
      ),
    });
  }
  report.invalid_balances = (
    await pool.query(
      "SELECT count(*)::int n FROM inventory_balances WHERE on_hand<0 OR reserved<0 OR unavailable<0 OR reserved+unavailable>on_hand",
    )
  ).rows[0].n;
  report.ledger_mismatches = (
    await pool.query(
      `SELECT count(*)::int n FROM (SELECT b.lot_id,b.warehouse_id FROM inventory_balances b LEFT JOIN stock_movements m USING(lot_id,warehouse_id) GROUP BY b.lot_id,b.warehouse_id HAVING b.on_hand<>COALESCE(sum(m.on_hand_delta),0) OR b.reserved<>COALESCE(sum(m.reserved_delta),0) OR b.unavailable<>COALESCE(sum(m.unavailable_delta),0)) bad`,
    )
  ).rows[0].n;
  if (
    report.invalid_balances ||
    report.ledger_mismatches ||
    report.after.future_orders ||
    String(report.before.earliest) !== String(report.after.earliest)
  )
    throw Error("Final history/date/inventory verification failed");
  report.finished_at = new Date().toISOString();
  const folder = new URL(
    testMode ? "../artifacts/demo-refresh/" : "../docs/final/evidence/",
    import.meta.url,
  );
  await mkdir(folder, { recursive: true });
  await writeFile(
    new URL(`active-demo-${day}${testMode ? "-test" : ""}.json`, folder),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      day,
      orders_prepared: report.orders.length,
      queues: report.queues,
      invalid_balances: report.invalid_balances,
      ledger_mismatches: report.ledger_mismatches,
      future_orders: report.after.future_orders,
    }),
  );
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
}
