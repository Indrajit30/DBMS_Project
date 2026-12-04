// Append clearly labeled, ledger-consistent demo problems to an empty or generated three-warehouse DB.
import { hashPassword } from "../../../auth/password.js";
import { pool } from "../../../db/pool.js";
import { inTransaction } from "../../../db/transaction.js";
import { seedScenario } from "./scenario.js";
try {
  const name = String(
    (await pool.query("SELECT current_database() AS n")).rows[0].n,
  );
  if (
    !name.endsWith("_demo") &&
    !name.endsWith("_test") &&
    process.env.ALLOW_DEMO_SEED !== "true"
  )
    throw new Error(
      "Set ALLOW_DEMO_SEED=true to append fictional demo scenarios to this database",
    );
  if (
    (await pool.query("SELECT 1 FROM products WHERE sku='DEMO-MOUSE'")).rowCount
  ) {
    console.log("Demo scenarios already exist; no stock was reset.");
  } else {
    const password = process.env.DEMO_PASSWORD || "LocalDemo!2026";
    if (password.length < 12)
      throw new Error("DEMO_PASSWORD must contain at least 12 characters");
    const hash = await hashPassword(password);
    await inTransaction((db) => seedScenario(db, hash));
    console.log(
      "Fictional scenarios ready: customer@demo.test, staff@demo.test, manager@demo.test.",
    );
  }
} finally {
  await pool.end();
}
