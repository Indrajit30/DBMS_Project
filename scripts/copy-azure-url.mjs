import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const backendRequire = createRequire(
  new URL("../backend/package.json", import.meta.url),
);
if (process.platform !== "darwin")
  throw new Error("This clipboard helper is for macOS.");
const config = backendRequire("dotenv").parse(
  readFileSync(new URL("../.env.azure", import.meta.url)),
);
if (!config.DATABASE_URL)
  throw new Error("Missing private Azure database configuration.");
const result = spawnSync("pbcopy", [], {
  input: config.DATABASE_URL,
  stdio: ["pipe", "ignore", "pipe"],
});
if (result.error || result.status !== 0)
  throw new Error("Could not copy to clipboard.");
console.log(
  "Database URL copied privately. Paste it only into Render’s DATABASE_URL field.",
);
