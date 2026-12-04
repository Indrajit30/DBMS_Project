import { spawn } from "node:child_process";
const children = ["backend", "apps/web"].map((cwd) =>
  spawn("npm", ["run", "dev"], {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  }),
);
let stopped = false;
function stop(code = 0) {
  if (stopped) return;
  stopped = true;
  for (const child of children) child.kill("SIGTERM");
  process.exitCode = code;
}
for (const child of children) {
  child.on("error", (e) => {
    console.error(e.message);
    stop(1);
  });
  child.on("exit", (code) => {
    if (!stopped) stop(code || 0);
  });
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
