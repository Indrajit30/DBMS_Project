import { join } from "node:path";
import { withPostgres, run } from "./postgres.mjs";
const root = process.cwd();
try {
  await withPostgres(["scale_demo"], async (url) => {
    const env = {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: url("scale_demo"),
      JWT_SECRET: "scale-only-fake-secret-at-least-thirty-two-characters",
    };
    run(process.execPath, ["backend/dist/db/migrate.js"], { env });
    run(
      join(root, "data-generation/.venv/bin/python"),
      [
        "data-generation/generate.py",
        "--as-of",
        "2026-12-04T00:00:00+00:00",
        "--alerts",
        "0",
        "--recalls",
        "0",
        "--report",
        "docs/final/evidence/generator-load.json",
      ],
      { env, timeout: 1_200_000 },
    );
    run(process.execPath, ["backend/dist/modules/manager/fixtures/demo.js"], {
      env,
    });
    run(process.execPath, ["--import", "tsx", "src/performance/report.ts"], {
      cwd: join(root, "backend"),
      env,
      timeout: 300_000,
    });
  });
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
