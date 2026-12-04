import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import net from "node:net";
export function run(command, args, options = {}) {
  const r = spawnSync(command, args, {
    stdio: "inherit",
    timeout: 180_000,
    ...options,
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${command} failed (${r.status})`);
}
export async function freePort() {
  const s = net.createServer();
  await new Promise((r, j) => {
    s.once("error", j);
    s.listen(0, "127.0.0.1", r);
  });
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
}
export async function withPostgres(databases, work) {
  const directory = mkdtempSync(join(tmpdir(), "multiwarehouse-test-")),
    port = await freePort();
  let started = false;
  try {
    run("initdb", [
      "-D",
      directory,
      "-A",
      "trust",
      "-U",
      "integration_test",
      "--no-locale",
      "--encoding=UTF8",
    ]);
    run("pg_ctl", [
      "-D",
      directory,
      "-l",
      join(directory, "postgres.log"),
      "-o",
      `-p ${port} -h 127.0.0.1 -k ${directory}`,
      "start",
    ]);
    started = true;
    for (const db of databases)
      run("createdb", [
        "-h",
        "127.0.0.1",
        "-p",
        String(port),
        "-U",
        "integration_test",
        db,
      ]);
    await work(
      (name) => `postgresql://integration_test@127.0.0.1:${port}/${name}`,
    );
  } finally {
    if (started) run("pg_ctl", ["-D", directory, "-m", "fast", "stop"]);
    rmSync(directory, { recursive: true, force: true });
  }
}
