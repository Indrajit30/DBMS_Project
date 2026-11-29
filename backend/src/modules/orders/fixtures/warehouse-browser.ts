// TEST ONLY: prepare fresh stock/accounts via the shared seed, never fake delivery/inspection.
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { pool } from "../../../db/pool.js";
import { inTransaction } from "../../../db/transaction.js";
async function main() {
  try {
    const db = await pool.query("SELECT current_database() AS name");
    if (db.rows[0].name !== "customer_test")
      throw new Error("Requires isolated customer_test database");
    const result = await inTransaction(async (c) => {
      const w = await c.query(
        "SELECT warehouse_id FROM warehouses WHERE code IN ('LOCAL-EAST','LOCAL-CENTRAL','LOCAL-WEST') ORDER BY CASE code WHEN 'LOCAL-EAST' THEN 1 WHEN 'LOCAL-CENTRAL' THEN 2 ELSE 3 END",
      );
      if (w.rows.length !== 3)
        throw new Error("Run shared local seed on the isolated DB first");
      const unique = randomUUID(),
        name = "Browser Joint Mouse " + unique.slice(0, 8);
      const p = await c.query(
        "INSERT INTO products(sku,name,category,list_price) VALUES($1,$2,'accessories',39) RETURNING product_id",
        [unique, name],
      );
      const id = Number(p.rows[0].product_id);
      for (const [i, q] of [3, 2, 0].entries()) {
        const l = await c.query(
          "INSERT INTO lots(product_id,lot_code,received_at) VALUES($1,$2,now()) RETURNING lot_id",
          [id, unique + "-" + i],
        );
        await c.query(
          "INSERT INTO inventory_balances(lot_id,warehouse_id,on_hand) VALUES($1,$2,$3)",
          [l.rows[0].lot_id, w.rows[i].warehouse_id, q],
        );
        if (q)
          await c.query(
            "INSERT INTO stock_movements(lot_id,warehouse_id,event_type,on_hand_delta,reference_type,reference_id,idempotency_key) VALUES($1,$2,'test_receipt',$3,'test',0,$4)",
            [l.rows[0].lot_id, w.rows[i].warehouse_id, q, randomUUID()],
          );
      }
      return {
        product_id: id,
        name,
        warehouse_ids: w.rows.map((r) => Number(r.warehouse_id)),
      };
    });
    await writeFile(
      "../docs/midterm/customer/prototype/.customer-warehouse-fixture.json",
      JSON.stringify(result),
    );
    console.log(
      "Joint browser fixture prepared: stock only, no shipments or returns.",
    );
  } finally {
    await pool.end();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
