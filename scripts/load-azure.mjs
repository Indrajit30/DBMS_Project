import { createRequire } from "node:module";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { spawn } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const requireBackend = createRequire(
  new URL("../backend/package.json", import.meta.url),
);
const { parse } = requireBackend("dotenv");
const { Client } = requireBackend("pg");
const credentials = parse(readFileSync(join(root, ".env.azure")));
const target = new URL(credentials.DATABASE_URL);
if (
  target.hostname !== "multiwarehouse-indrajit.postgres.database.azure.com" ||
  target.pathname !== "/multiwarehouse"
) {
  throw new Error(
    "This loader is scoped to the configured team Azure application database.",
  );
}
const env = {
  ...process.env,
  ...credentials,
  PGSSLMODE: "verify-full",
  PGSSLROOTCERT: "/etc/ssl/cert.pem",
  ALLOW_DEMO_SEED: "true",
};
const evidence = join(root, "docs/final/evidence");
mkdirSync(evidence, { recursive: true });
async function run(command, args, cwd = root) {
  await new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolveRun()
        : reject(
            new Error(
              `Deployment step failed (${code}); later steps were not run.`,
            ),
          ),
    );
  });
}
try {
  {
    const db = new Client({
      connectionString: credentials.DATABASE_URL,
      ssl: { rejectUnauthorized: true },
      connectionTimeoutMillis: 15000,
    });
    try {
      await db.connect();
      const r = await db.query("SELECT count(*)::int AS n FROM orders");
      if (r.rows[0].n !== 0)
        throw new Error(
          "Database already contains orders; existing data was preserved. Do not reload the generator.",
        );
    } finally {
      await db.end();
    }
  }
  await run(join(root, "data-generation/.venv/bin/python"), [
    "data-generation/generate.py",
    "--as-of",
    "2026-12-05T00:00:00+00:00",
    "--alerts",
    "0",
    "--recalls",
    "0",
    "--report",
    join(evidence, "azure-generator-load.json"),
  ]);
  await run(
    process.execPath,
    ["--import", "tsx", "src/modules/manager/fixtures/demo.ts"],
    join(root, "backend"),
  );
  const db = new Client({
    connectionString: credentials.DATABASE_URL,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 15000,
  });
  try {
    await db.connect();
    await db.query("ANALYZE");
    const counts = await db.query(
      `SELECT (SELECT count(*)::int FROM warehouses) AS warehouses,(SELECT count(*)::int FROM orders) AS orders,(SELECT count(*)::int FROM order_items) AS order_items,(SELECT count(*)::int FROM products) AS products,(SELECT pg_database_size(current_database()))::text AS database_bytes`,
    );
    console.log("Azure database verification:", JSON.stringify(counts.rows[0]));
    if (counts.rows[0].warehouses !== 3 || counts.rows[0].order_items < 1000000)
      throw new Error("Scale/warehouse count verification failed.");
    const invariants = await db.query(
      "SELECT count(*)::int AS invalid FROM inventory_balances WHERE on_hand<0 OR reserved<0 OR unavailable<0 OR reserved+unavailable>on_hand",
    );
    if (invariants.rows[0].invalid !== 0)
      throw new Error("Inventory invariant verification failed.");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(
      join(evidence, "azure-counts.json"),
      JSON.stringify(
        {
          recorded_at: new Date().toISOString(),
          host: target.hostname,
          ...counts.rows[0],
          invalid_balances: 0,
        },
        null,
        2,
      ) + "\n",
    );
    console.log("Full Azure load and inventory checks succeeded.");
  } finally {
    await db.end();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
