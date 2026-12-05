import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
const base = "https://multiwarehouse.onrender.com";
const checks = [];
const errors = [];
let browser;
async function check(path, expected, token) {
  const r = await fetch(base + path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(90000),
  });
  if (r.status !== expected)
    throw new Error(`${path}: expected ${expected}, received ${r.status}`);
  checks.push({ path, status: r.status });
  return r;
}
try {
  await check("/api/health", 200);
  for (const path of [
    "/",
    "/shop/",
    "/warehouse/",
    "/manager/",
    "/api/products?limit=3",
  ])
    await check(path, 200);
  await check("/api/orders", 401);
  await check("/api/manager/overview", 401);
  for (const role of ["customer", "staff", "manager"]) {
    const response = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `${role}@demo.test`,
        password: process.env.DEMO_PASSWORD || "LocalDemo!2026",
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (response.status !== 200)
      throw new Error(`${role} login failed (${response.status})`);
    const { access_token: token } = await response.json();
    if (!token) throw new Error(`${role} login did not return a token`);
    if (role === "customer") {
      await check("/api/orders", 200, token);
      await check("/api/orders/1", 404, token);
      await check("/api/manager/overview", 403, token);
    }
    if (role === "staff") {
      await check("/api/warehouse/1/queue", 200, token);
      await check("/api/warehouse/3/queue", 403, token);
      await check("/api/manager/overview", 403, token);
    }
    if (role === "manager") await check("/api/manager/overview", 200, token);
    console.log(`${role}: public login/API scope passed.`);
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
  await mkdir("artifacts/deployed", { recursive: true });
  for (const [role, path] of [
    ["customer", "/shop/"],
    ["staff", "/warehouse/"],
    ["manager", "/manager/"],
  ]) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(`${role}: ${e.message}`));
    await page.goto(base + path, { waitUntil: "networkidle", timeout: 90000 });
    if (role === "customer") {
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
    }
    await page.getByLabel("Email", { exact: true }).fill(`${role}@demo.test`);
    await page
      .getByLabel("Password", { exact: true })
      .fill(process.env.DEMO_PASSWORD || "LocalDemo!2026");
    await page
      .getByRole("button", { name: "Sign in", exact: true })
      .last()
      .click();
    if (role === "customer") {
      await page
        .getByRole("button", { name: "My orders", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Your orders, in view." })
        .waitFor({ timeout: 30000 });
    }
    if (role === "staff") {
      await page
        .getByRole("button", { name: "Load queue", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Orders", exact: true })
        .waitFor({ timeout: 30000 });
    }
    if (role === "manager")
      await page
        .getByRole("heading", { name: "What needs a decision", exact: true })
        .waitFor({ timeout: 30000 });
    await page.screenshot({
      path: `artifacts/deployed/${role}.png`,
      fullPage: true,
    });
    await context.close();
    console.log(`${role}: public browser portal passed.`);
  }
  if (errors.length) throw new Error(errors.join("; "));
  await writeFile(
    "docs/final/evidence/public-deployment.json",
    JSON.stringify(
      {
        recorded_at: new Date().toISOString(),
        application_url: base,
        checks,
        browser_roles: ["customer", "warehouse_employee", "manager"],
        browser_errors: errors,
        scope:
          "External HTTPS API and browser checks. No order, inventory, shipment, transfer or return mutations.",
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Public deployment verification passed.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
