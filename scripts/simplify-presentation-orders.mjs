// Explicit, reversible cleanup of the approved fictional rehearsal range only.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
export async function cleanupRehearsals(pool, backupPath) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL statement_timeout='30s'");
    await db.query("SET LOCAL lock_timeout='10s'");
    const orders = (
      await db.query(
        "SELECT * FROM orders WHERE order_id BETWEEN 400509 AND 400523 ORDER BY order_id FOR UPDATE",
      )
    ).rows;
    const owner = (
      await db.query(
        "SELECT c.customer_id FROM customers c JOIN users u USING(user_id) WHERE u.email='customer@demo.test'",
      )
    ).rows[0];
    if (!owner || orders.some((o) => o.customer_id !== owner.customer_id))
      throw Error("Rehearsal ownership mismatch");
    const backup = { created_at: new Date().toISOString(), orders };
    if (!orders.length) {
      await db.query("COMMIT");
      return { deleted_orders: 0 };
    }
    const ids = orders.map((o) => o.order_id);
    for (const table of [
      "order_items",
      "allocations",
      "shipments",
      "shipment_items",
      "returns",
      "return_items",
    ])
      backup[table] = (
        await db.query(
          `SELECT * FROM ${table} WHERE order_id=ANY($1::bigint[])`,
          [ids],
        )
      ).rows;
    backup.shipment_events = (
      await db.query(
        "SELECT * FROM shipment_events WHERE shipment_id=ANY($1::bigint[])",
        [backup.shipments.map((s) => s.shipment_id)],
      )
    ).rows;
    backup.return_inspections = (
      await db.query(
        "SELECT * FROM return_inspections WHERE return_item_id=ANY($1::bigint[])",
        [backup.return_items.map((s) => s.return_item_id)],
      )
    ).rows;
    const movements = [];
    for (const [type, refs] of [
      ["order", ids],
      ["shipment", backup.shipments.map((s) => s.shipment_id)],
      ["return_item", backup.return_items.map((s) => s.return_item_id)],
    ]) {
      movements.push(
        ...(
          await db.query(
            "SELECT * FROM stock_movements WHERE reference_type=$1 AND reference_id=ANY($2::bigint[])",
            [type, refs],
          )
        ).rows,
      );
    }
    backup.stock_movements = movements;
    const deltas = new Map();
    for (const m of movements) {
      const key = m.lot_id + ":" + m.warehouse_id;
      const d = deltas.get(key) ?? {
        lot_id: m.lot_id,
        warehouse_id: m.warehouse_id,
        on_hand: 0,
        reserved: 0,
        unavailable: 0,
      };
      d.on_hand -= m.on_hand_delta;
      d.reserved -= m.reserved_delta;
      d.unavailable -= m.unavailable_delta;
      deltas.set(key, d);
    }
    backup.inventory_balances = [];
    for (const d of [...deltas.values()].sort(
      (a, b) =>
        Number(a.lot_id) - Number(b.lot_id) ||
        Number(a.warehouse_id) - Number(b.warehouse_id),
    )) {
      backup.inventory_balances.push(
        (
          await db.query(
            "SELECT * FROM inventory_balances WHERE lot_id=$1 AND warehouse_id=$2 FOR UPDATE",
            [d.lot_id, d.warehouse_id],
          )
        ).rows[0],
      );
    }
    // Save a private restore snapshot before changing any stock or deleting rows.
    await writeFile(backupPath, JSON.stringify(backup, null, 2), {
      mode: 0o600,
      flag: "wx",
    });
    for (const d of deltas.values()) {
      if (!d.on_hand && !d.reserved && !d.unavailable) continue;
      await db.query(
        "UPDATE inventory_balances SET on_hand=on_hand+$3,reserved=reserved+$4,unavailable=unavailable+$5,updated_at=now() WHERE lot_id=$1 AND warehouse_id=$2",
        [d.lot_id, d.warehouse_id, d.on_hand, d.reserved, d.unavailable],
      );
      await db.query(
        `INSERT INTO stock_movements(lot_id,warehouse_id,event_type,on_hand_delta,reserved_delta,unavailable_delta,reference_type,reference_id,idempotency_key,details) VALUES($1,$2,'demo_rehearsal_cleanup',$3,$4,$5,'demo_cleanup',400508,$6,$7::jsonb)`,
        [
          d.lot_id,
          d.warehouse_id,
          d.on_hand,
          d.reserved,
          d.unavailable,
          "demo-cleanup-400509-400523:" + d.lot_id + ":" + d.warehouse_id,
          JSON.stringify({
            deleted_order_ids: ids,
            reason:
              "User-approved fictional rehearsal cleanup; original ledger preserved",
          }),
        ],
      );
    }
    await db.query(
      "DELETE FROM return_inspections WHERE return_item_id=ANY($1::bigint[])",
      [backup.return_items.map((s) => s.return_item_id)],
    );
    for (const table of ["return_items", "returns"])
      await db.query(`DELETE FROM ${table} WHERE order_id=ANY($1::bigint[])`, [
        ids,
      ]);
    await db.query(
      "DELETE FROM shipment_events WHERE shipment_id=ANY($1::bigint[])",
      [backup.shipments.map((s) => s.shipment_id)],
    );
    for (const table of [
      "shipment_items",
      "shipments",
      "allocations",
      "order_items",
      "orders",
    ])
      await db.query(`DELETE FROM ${table} WHERE order_id=ANY($1::bigint[])`, [
        ids,
      ]);
    await db.query(
      `INSERT INTO audit_log(entity_type,entity_id,action,before_data,after_data) VALUES('demo_cleanup',400508,'rehearsal_orders_removed',$1::jsonb,$2::jsonb)`,
      [
        JSON.stringify({ order_ids: ids }),
        JSON.stringify({
          preserved_order: 400508,
          ledger_preserved: true,
          compensating_balances: deltas.size,
        }),
      ],
    );
    // The stock ledger must still reconcile for every affected balance.
    for (const d of deltas.values()) {
      const { rows } = await db.query(
        `SELECT b.on_hand=sum(m.on_hand_delta) AND b.reserved=sum(m.reserved_delta) AND b.unavailable=sum(m.unavailable_delta) AS reconciled FROM inventory_balances b JOIN stock_movements m USING(lot_id,warehouse_id) WHERE b.lot_id=$1 AND b.warehouse_id=$2 GROUP BY b.lot_id,b.warehouse_id`,
        [d.lot_id, d.warehouse_id],
      );
      if (!rows[0]?.reconciled)
        throw Error("Ledger reconciliation failed; rolling back");
    }
    await db.query("COMMIT");
    return {
      deleted_orders: orders.length,
      affected_balances: deltas.size,
      ledger_reconciled: true,
    };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv.includes("--apply"))
    throw Error("Explicit --apply is required");
  const require = createRequire(
    new URL("../backend/package.json", import.meta.url),
  );
  Object.assign(
    process.env,
    require("dotenv").parse(
      readFileSync(new URL("../.env.azure", import.meta.url)),
    ),
  );
  const target = new URL(process.env.DATABASE_URL);
  if (
    target.hostname !== "multiwarehouse-indrajit.postgres.database.azure.com" ||
    target.pathname !== "/multiwarehouse"
  )
    throw Error("Unexpected database target");
  const { pool } = await import("../backend/dist/db/pool.js");
  await mkdir(new URL("../artifacts/private", import.meta.url), {
    recursive: true,
    mode: 0o700,
  });
  try {
    console.log(
      JSON.stringify(
        await cleanupRehearsals(
          pool,
          new URL(
            "../artifacts/private/rehearsal-cleanup-" + Date.now() + ".json",
            import.meta.url,
          ),
        ),
      ),
    );
  } finally {
    await pool.end();
  }
}
