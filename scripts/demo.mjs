import { spawn } from "node:child_process";
import { withPostgres, run, freePort } from "./postgres.mjs";
try {
  await withPostgres(["final_demo"], async (url) => {
    const port = await freePort(),
      env = {
        ...process.env,
        NODE_ENV: "development",
        DATABASE_URL: url("final_demo"),
        PORT: String(port),
        JWT_SECRET: "temporary-local-demo-only-secret-at-least-32-characters",
      };
    run(process.execPath, ["backend/dist/db/migrate.js"], { env });
    run(process.execPath, ["backend/dist/modules/manager/fixtures/demo.js"], {
      env,
    });
    const child = spawn(process.execPath, ["backend/dist/server.js"], {
      env,
      stdio: "inherit",
    });
    const stop = () => child.kill("SIGTERM");
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    console.log(`Temporary demo: http://127.0.0.1:${port}/`);
    console.log(
      "Accounts: customer@demo.test, staff@demo.test, manager@demo.test; password is DEMO_PASSWORD if configured, otherwise LocalDemo!2026. Changes reset when this demo stops.",
    );
    try {
      await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code) =>
          code ? reject(new Error(`Server exited ${code}`)) : resolve(),
        );
      });
    } finally {
      process.removeListener("SIGINT", stop);
      process.removeListener("SIGTERM", stop);
    }
  });
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
