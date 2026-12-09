import { join } from "node:path";
import { withPostgres, run } from "./postgres.mjs";
const root = process.cwd();
try {
  await withPostgres(["customer_test", "manager_test"], async (url) => {
    const env = {
      ...process.env,
      GEMINI_API_KEY: "",
      DATABASE_URL: url("customer_test"),
      CUSTOMER_TEST_DATABASE_URL: url("customer_test"),
      CUSTOMER_WAREHOUSE_TEST_URL: url("customer_test"),
      MANAGER_TEST_DATABASE_URL: url("manager_test"),
      WAREHOUSE_TEST_URL: url("customer_test"),
      WAREHOUSE_WITH_CUSTOMER: "1",
      WAREHOUSE_TRACKING_ENABLED: "1",
      JWT_SECRET: "isolated-integration-only-secret-at-least-32-characters",
    };
    run(process.execPath, ["--import", "tsx", "src/db/migrate.ts"], {
      cwd: join(root, "backend"),
      env,
    });
    run(process.execPath, ["scripts/test.mjs"], {
      cwd: join(root, "backend"),
      env,
    });
    run(process.execPath, ["--import", "tsx", "tests/warehouse.mjs"], {
      cwd: join(root, "backend"),
      env,
    });
    console.log("All isolated PostgreSQL integration checks passed.");
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
