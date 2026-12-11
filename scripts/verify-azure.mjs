import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const backendRequire = createRequire(
  new URL("../backend/package.json", import.meta.url),
);
const { parse } = backendRequire("dotenv");
Object.assign(
  process.env,
  parse(readFileSync(new URL("../.env.azure", import.meta.url))),
);
const target = new URL(process.env.DATABASE_URL);
if (target.hostname !== "multiwarehouse-indrajit.postgres.database.azure.com")
  throw new Error("Unexpected database target");
const { app } = await import("../backend/dist/app.js");
const { closePool, pool } = await import("../backend/dist/db/pool.js");
const server = app.listen(0, "127.0.0.1");
await new Promise((r, j) => {
  server.once("listening", r);
  server.once("error", j);
});
const base = `http://127.0.0.1:${server.address().port}`;
const checks = [];
async function check(path, expected, token) {
  const response = await fetch(base + path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (response.status !== expected)
    throw new Error(
      `${path}: expected ${expected}, received ${response.status}`,
    );
  checks.push({ path, status: response.status });
}
try {
  const ledger = await pool.query(`WITH ledger AS (
    SELECT lot_id,warehouse_id,sum(on_hand_delta) AS on_hand,sum(reserved_delta) AS reserved,sum(unavailable_delta) AS unavailable
    FROM stock_movements GROUP BY lot_id,warehouse_id
  ) SELECT count(*)::int AS mismatches FROM ledger l FULL JOIN inventory_balances b USING(lot_id,warehouse_id)
    WHERE coalesce(l.on_hand,0)<>coalesce(b.on_hand,0) OR coalesce(l.reserved,0)<>coalesce(b.reserved,0) OR coalesce(l.unavailable,0)<>coalesce(b.unavailable,0)`);
  if (ledger.rows[0].mismatches !== 0)
    throw new Error(
      "Inventory balances do not reconcile with the complete movement ledger.",
    );
  console.log("Full Azure movement ledger reconciles with inventory balances.");
  await check("/api/health", 200);
  for (const path of [
    "/shop/",
    "/warehouse/",
    "/manager/",
    "/api/products?limit=3",
  ])
    await check(path, 200);
  await check("/api/orders", 401);
  await check("/api/manager/overview", 401);
  for (const role of ["customer", "staff", "manager"]) {
    const response = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `${role}@demo.test`,
        password: process.env.DEMO_PASSWORD || "LocalDemo!2026",
      }),
    });
    if (response.status !== 200)
      throw new Error(`${role} demo login failed (${response.status})`);
    const login = await response.json();
    const token = login.access_token;
    if (!token) throw new Error("Unexpected login contract");
    if (role === "customer") {
      await check("/api/orders", 200, token);
      await check("/api/manager/overview", 403, token);
    }
    if (role === "staff") {
      await check("/api/warehouse/1/queue", 200, token);
      await check("/api/warehouse/3/queue", 403, token);
      await check("/api/manager/overview", 403, token);
    }
    if (role === "manager") await check("/api/manager/overview", 200, token);
    console.log(
      `${role}: real Azure-backed login and scoped API checks passed.`,
    );
  }
  await writeFile(
    new URL("../docs/final/evidence/azure-api-checks.json", import.meta.url),
    JSON.stringify(
      {
        recorded_at: new Date().toISOString(),
        database_host: target.hostname,
        application:
          "Local production build connected to Azure; not a public web deployment",
        ledger_mismatches: 0,
        checks,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("All Azure-backed production API checks passed.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await new Promise((r) => server.close(r));
  await closePool();
}
