import { stdin, stdout } from "node:process";
import { randomBytes } from "node:crypto";
import { access, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

// Resolve the backend-owned driver in both nested and hoisted workspace installs.
const backendRequire = createRequire(
  new URL("../backend/package.json", import.meta.url),
);
const pg = backendRequire("pg");

// Run locally: credentials are entered privately and never included in shell history.
const path = fileURLToPath(new URL("../.env.azure", import.meta.url));
const host = "multiwarehouse-indrajit.postgres.database.azure.com";
const user = "multiwarehouse";
const database = "multiwarehouse";
let client;
function passwordPrompt() {
  return new Promise((resolve, reject) => {
    stdout.write("Azure PostgreSQL administrator password (hidden): ");
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();
    let value = "";
    const finish = (error) => {
      stdin.off("data", input);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write("\n");
      error ? reject(error) : resolve(value);
    };
    const input = (chunk) => {
      for (const character of chunk) {
        if (character === "\u0003") return finish(new Error("Canceled."));
        if (character === "\r" || character === "\n") return finish();
        if (character === "\u007f" || character === "\b")
          value = value.slice(0, -1);
        else if (character >= " ") value += character;
      }
    };
    stdin.on("data", input);
  });
}
try {
  if (!stdin.isTTY)
    throw new Error(
      "Run this command in your Mac Terminal so the password can be hidden.",
    );
  let exists = false;
  try {
    await access(path);
    exists = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (exists)
    throw new Error(
      ".env.azure already exists; it was preserved. Use the existing configuration.",
    );
  const password = await passwordPrompt();
  if (!password) throw new Error("Password is required.");
  client = new pg.Client({
    host,
    port: 5432,
    user,
    password,
    database: "postgres",
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 15_000,
    application_name: "multiwarehouse-deployment-setup",
  });
  await client.connect();
  const result = await client.query(
    "SELECT current_user, current_setting('server_version') AS version",
  );
  console.log(
    `Verified encrypted database connection: PostgreSQL ${result.rows[0].version}.`,
  );
  const found = await client.query(
    "SELECT 1 FROM pg_database WHERE datname=$1",
    [database],
  );
  if (!found.rowCount) {
    await client.query('CREATE DATABASE "multiwarehouse"');
    console.log("Created empty application database.");
  } else
    console.log(
      "Existing application database preserved; no application data changed.",
    );
  const url = new URL(`postgresql://${host}:5432/${database}`);
  url.username = user;
  url.password = password;
  const values = {
    NODE_ENV: "production",
    DATABASE_URL: url.toString(),
    JWT_SECRET: randomBytes(48).toString("hex"),
    DB_SSL: "true",
    DB_SSL_REJECT_UNAUTHORIZED: "true",
  };
  await writeFile(
    path,
    Object.entries(values)
      .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
      .join("\n") + "\n",
    { mode: 0o600, flag: "wx" },
  );
  console.log("Saved private, git-ignored .env.azure (owner-only access).");
  console.log(
    "No schema migration or data load has run yet. Return to the chat and report that setup succeeded.",
  );
} catch (error) {
  // pg messages can include server identities, but never print connection configuration or credentials.
  const hints = {
    "28P01":
      "Password authentication failed. Check the administrator password.",
    ETIMEDOUT:
      "Connection timed out. Check that the saved Azure firewall rule permits this computer.",
    ENOTFOUND:
      "Server hostname could not be resolved. Confirm the Azure server name.",
  };
  console.error(hints[error.code] || error.message);
  process.exitCode = 1;
} finally {
  if (client) await client.end().catch(() => {});
}
