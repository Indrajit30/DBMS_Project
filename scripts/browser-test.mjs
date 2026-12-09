import { join } from "node:path";
import { spawn } from "node:child_process";
import { withPostgres, run, freePort } from "./postgres.mjs";
const root = process.cwd();
try {
  await withPostgres(["final_demo"], async (url) => {
    const port = await freePort(),
      env = {
        ...process.env,
        GEMINI_API_KEY: "",
        NODE_ENV: "test",
        DATABASE_URL: url("final_demo"),
        PORT: String(port),
        JWT_SECRET: "isolated-browser-only-secret-at-least-32-characters",
        APP_URL: `http://127.0.0.1:${port}`,
      };
    run(process.execPath, ["backend/dist/db/migrate.js"], { env });
    run(process.execPath, ["backend/dist/modules/manager/fixtures/demo.js"], {
      env,
    });
    const child = spawn(process.execPath, ["backend/dist/server.js"], {
      env,
      stdio: "inherit",
    });
    try {
      let ready = false;
      for (let n = 0; n < 50; n++) {
        try {
          const r = await fetch(env.APP_URL + "/api/health");
          if (r.ok) {
            ready = true;
            break;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 100));
      }
      if (!ready) throw new Error("Production server did not become ready");
      run(process.execPath, ["node_modules/@playwright/test/cli.js", "test"], {
        env,
        timeout: 180_000,
      });
    } finally {
      child.kill("SIGTERM");
      await new Promise((r) =>
        child.exitCode !== null ? r() : child.once("exit", r),
      );
    }
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
