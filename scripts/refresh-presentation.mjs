import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const requireBackend = createRequire(
  new URL("../backend/package.json", import.meta.url),
);
Object.assign(
  process.env,
  requireBackend("dotenv").parse(
    readFileSync(new URL("../.env.azure", import.meta.url)),
  ),
);
const target = new URL(process.env.DATABASE_URL);
if (
  target.hostname !== "multiwarehouse-indrajit.postgres.database.azure.com" ||
  target.pathname !== "/multiwarehouse"
)
  throw new Error("Unexpected presentation database target");
const { pool, closePool } = await import("../backend/dist/db/pool.js");
const { createOrder } = await import(
  "../backend/dist/modules/orders/service.js"
);
const map = JSON.parse(
  execFileSync(
    root + "data-generation/.venv/bin/python",
    [
      "-c",
      "import generate,json; print(json.dumps(generate.PRODUCT_CATEGORY_BY_TYPE))",
    ],
    { cwd: root + "data-generation", encoding: "utf8" },
  ),
);
map["Travel Charger"] = "power";
const dateParts = Object.fromEntries(
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .formatToParts(new Date())
    .map((p) => [p.type, p.value]),
);
const day = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
const key = (label) => {
  const h = createHash("sha256")
    .update(`presentation:${day}:${label}`)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const report = {
  checked_at: new Date().toISOString(),
  presentation_date: "2026-12-10",
  demo_day: day,
  time_zone: "America/New_York",
  category_changes: [],
  orders: [],
};
async function dates() {
  return (
    await pool.query(
      `SELECT min(placed_at) AS earliest,max(placed_at) AS latest,count(*)::integer AS orders,count(*) FILTER(WHERE placed_at>now())::integer AS future_orders,count(*) FILTER(WHERE placed_at>=now()-interval '14 days')::integer AS recent_orders FROM orders`,
    )
  ).rows[0];
}
try {
  report.before = await dates();
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const rows = (
      await db.query(
        "SELECT product_id::float8 AS product_id,name,category FROM products WHERE sku LIKE 'SYN-%' OR sku LIKE 'DEMO-%' ORDER BY product_id FOR UPDATE",
      )
    ).rows;
    for (const p of rows) {
      const match = Object.entries(map).find(([family]) =>
        p.name.toLowerCase().includes(family.toLowerCase()),
      );
      if (match && p.category !== match[1])
        report.category_changes.push({
          product_id: p.product_id,
          before: p.category,
          category: match[1],
        });
    }
    const manager = (
      await db.query(
        "SELECT user_id FROM users WHERE email='manager@demo.test' AND role='manager'",
      )
    ).rows[0];
    if (!manager) throw new Error("Purpose-created manager account missing");
    if (report.category_changes.length) {
      const payload = JSON.stringify(report.category_changes);
      await db.query(
        `UPDATE products p SET category=v.category,updated_at=now() FROM jsonb_to_recordset($1::jsonb) AS v(product_id bigint,category text) WHERE p.product_id=v.product_id`,
        [payload],
      );
      await db.query(
        `INSERT INTO audit_log(actor_user_id,entity_type,entity_id,action,request_id,before_data,after_data) SELECT $2,'product',v.product_id,'catalog_category_corrected',$3,jsonb_build_object('category',v.before),jsonb_build_object('category',v.category,'reason','Match fictional product family for presentation catalog') FROM jsonb_to_recordset($1::jsonb) AS v(product_id bigint,before text,category text)`,
        [payload, manager.user_id, randomUUID()],
      );
    }
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
  console.log(
    `Corrected ${report.category_changes.length} product categories; IDs, stock, prices and prior order timestamps preserved.`,
  );
  const person = (
    await pool.query(
      "SELECT u.user_id,c.customer_id::float8 AS customer_id FROM users u JOIN customers c USING(user_id) WHERE u.email='customer@demo.test' AND u.role='customer'",
    )
  ).rows[0];
  if (!person) throw new Error("Purpose-created customer account missing");
  const actor = {
    userId: person.user_id,
    customerId: person.customer_id,
    role: "customer",
    warehouseIds: [],
  };
  const products = (
    await pool.query(
      "SELECT sku,product_id::float8 AS id FROM products WHERE sku IN('DEMO-MOUSE','DEMO-SPLIT-MOUSE','DEMO-CHARGER','DEMO-CABLE')",
    )
  ).rows;
  const id = (sku) => {
    const p = products.find((p) => p.sku === sku);
    if (!p) throw new Error("Required demo product missing");
    return p.id;
  };
  for (const [label, items] of [
    ["single warehouse", [{ product_id: id("DEMO-MOUSE"), quantity: 2 }]],
    [
      "split fulfillment",
      [{ product_id: id("DEMO-SPLIT-MOUSE"), quantity: 5 }],
    ],
    [
      "multi-item order",
      [
        { product_id: id("DEMO-CHARGER"), quantity: 2 },
        { product_id: id("DEMO-CABLE"), quantity: 1 },
      ],
    ],
  ]) {
    try {
      const result = await createOrder(
        actor,
        {
          service_level: "standard",
          destination: {
            name: `Presentation demo — ${label}`,
            line1: "10 Demo Avenue",
            city: "Newark",
            region: "east",
            postal_code: "07102",
            country_code: "US",
          },
          items,
        },
        key(label),
      );
      const order = result.order;
      report.orders.push({
        scenario: label,
        order_id: order.order_id,
        placed_at: order.placed_at,
        replayed: result.replayed,
        items,
        allocations: order.allocations,
      });
      console.log(
        `${label}: order ${order.order_id}${result.replayed ? " (existing)" : ""}`,
      );
    } catch (error) {
      if (error.status === 409 || error.statusCode === 409) {
        report.orders.push({ scenario: label, skipped: error.message });
        console.log(`${label}: skipped safely (${error.message})`);
      } else throw error;
    }
  }
  report.after = await dates();
  report.categories = (
    await pool.query(
      "SELECT category,count(*)::integer AS products FROM products WHERE is_active GROUP BY category ORDER BY category",
    )
  ).rows;
  report.inventory = (
    await pool.query(
      "SELECT count(*)::integer AS invalid_balances FROM inventory_balances WHERE on_hand<0 OR reserved<0 OR unavailable<0 OR reserved+unavailable>on_hand",
    )
  ).rows[0];
  if (
    report.after.future_orders !== 0 ||
    report.inventory.invalid_balances !== 0
  )
    throw new Error("Date/inventory verification failed");
  const evidencePath =
    root + `docs/final/evidence/presentation-refresh-${day}.json`;
  try {
    await writeFile(evidencePath, JSON.stringify(report, null, 2) + "\n", {
      flag: "wx",
    });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    await writeFile(
      root +
        `docs/final/evidence/presentation-refresh-${day}-${Date.now()}.json`,
      JSON.stringify(report, null, 2) + "\n",
      { flag: "wx" },
    );
  }
  console.log(
    "Presentation refresh verified. Five-year order history preserved; new orders use actual creation timestamps.",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await closePool();
}
