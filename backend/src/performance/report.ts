import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { cpus, platform, arch } from "node:os";
import { performance } from "node:perf_hooks";
import { pool } from "../db/pool.js";
import { ORDER_HISTORY_SQL } from "../modules/orders/history-query.js";
import { availabilitySql } from "../modules/catalog/routes.js";
import { runScan } from "../modules/manager/scan.js";
async function main() {
  try {
    const database = (
      await pool.query(
        "SELECT current_database() AS name,version() AS version,pg_database_size(current_database()) AS bytes",
      )
    ).rows[0];
    const tables = [];
    for (const r of (
      await pool.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      )
    ).rows) {
      if (!/^[a-z_]+$/.test(r.tablename)) continue;
      const name = r.tablename;
      const row = (
        await pool.query(
          `SELECT count(*)::integer AS rows,pg_table_size($1::regclass)::text AS table_bytes,pg_indexes_size($1::regclass)::text AS index_bytes FROM "${name}"`,
          [name],
        )
      ).rows[0];
      tables.push({ name, ...row });
    }
    const customer = Number(
      (
        await pool.query(
          "SELECT customer_id FROM orders GROUP BY customer_id ORDER BY count(*) DESC LIMIT 1",
        )
      ).rows[0].customer_id,
    );
    const product = Number(
      (
        await pool.query(
          "SELECT product_id FROM products WHERE sku='SYN-000001'",
        )
      ).rows[0].product_id,
    );
    const queries = [
      {
        name: "customer_order_history",
        sql: ORDER_HISTORY_SQL,
        params: [customer, null, null, 21],
      },
      {
        name: "product_detail_availability",
        sql: `SELECT p.product_id::float8 AS product_id,p.sku,p.name,p.category,p.list_price::text,${availabilitySql} AS available_quantity FROM products p WHERE p.product_id=$1 AND p.is_active`,
        params: [product],
      },
    ];
    const evidence = [];
    for (const query of queries) {
      const modes = [];
      for (const mode of ["normal_indexes", "forced_sequential_comparison"]) {
        const plans = [];
        for (let n = 0; n < 3; n++) {
          const c = await pool.connect();
          try {
            await c.query("BEGIN");
            if (mode !== "normal_indexes")
              await c.query(
                "SET LOCAL enable_indexscan=off; SET LOCAL enable_bitmapscan=off; SET LOCAL enable_indexonlyscan=off",
              );
            const plan = (
              await c.query(
                "EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) " + query.sql,
                query.params,
              )
            ).rows[0]["QUERY PLAN"][0];
            plans.push(plan);
            await c.query("ROLLBACK");
          } finally {
            c.release();
          }
        }
        modes.push({
          mode,
          execution_ms: plans.map((p) => p["Execution Time"]),
          plans,
        });
      }
      evidence.push({
        name: query.name,
        sql: query.sql,
        params: query.params,
        modes,
      });
    }
    const manager = (
      await pool.query(
        "SELECT user_id FROM users WHERE email='manager@demo.test'",
      )
    ).rows[0];
    const scans = [];
    if (manager)
      for (let n = 0; n < 3; n++) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const start = performance.now();
          const result = await runScan(client, manager.user_id);
          scans.push({ duration_ms: performance.now() - start, result });
          await client.query("ROLLBACK");
        } finally {
          client.release();
        }
      }
    const out = resolve(
      process.env.BENCHMARK_OUTPUT || "../docs/final/evidence/performance.json",
    );
    await mkdir(dirname(out), { recursive: true });
    await writeFile(
      out,
      JSON.stringify(
        {
          recorded_at: new Date().toISOString(),
          environment: {
            platform: platform(),
            arch: arch(),
            cpu: cpus()[0]?.model,
            node: process.version,
          },
          database,
          tables,
          comparison:
            "Existing production indexes versus forced sequential scans of the same application SQL, three warm-cache runs each. No index/schema migration was applied.",
          queries: evidence,
          manager_scans: scans,
        },
        null,
        2,
      ) + "\n",
    );
    console.log("Actual performance evidence written to " + out);
  } finally {
    await pool.end();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
