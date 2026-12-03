// Loads the synthetic scenario into an empty LOCAL database named manager_test or manager_demo.
import { hashPassword } from "../../../auth/password.js";
import { pool } from "../../../db/pool.js";
import { seedScenario } from "./scenario.js";

const name = (await pool.query("SELECT current_database() AS n")).rows[0].n as string;
if (!["manager_test", "manager_demo"].includes(name)) throw new Error(`Refusing to load demo data into ${name}`);
if ((await pool.query("SELECT 1 FROM users LIMIT 1")).rowCount) throw new Error("Refusing to load demo data into a database that already has users");
await seedScenario(pool, await hashPassword("LocalDemo!2026"));
console.log("Demo ready. Sign in as manager@demo.test with password LocalDemo!2026 (local only).");
await pool.end();
