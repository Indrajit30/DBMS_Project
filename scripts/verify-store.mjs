import { mkdir, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
const base = "https://multiwarehouse.onrender.com";
const expected = [
  "audio",
  "connectivity",
  "input",
  "power",
  "storage",
  "workspace",
];
let browser;
try {
  let metadata;
  for (let n = 0; n < 30; n++) {
    try {
      const r = await fetch(base + "/api/products/categories", {
        signal: AbortSignal.timeout(20000),
      });
      if (r.ok) {
        metadata = await r.json();
        break;
      }
    } catch {}
    console.log("Waiting for Render to serve the updated catalog...");
    await new Promise((r) => setTimeout(r, 15000));
  }
  if (!metadata) throw new Error("Updated store has not deployed yet.");
  const names = metadata.data.map((c) => c.category).sort();
  if (JSON.stringify(names) !== JSON.stringify(expected))
    throw new Error(
      "Live category metadata does not contain the six corrected categories.",
    );
  const results = [];
  for (const category of expected) {
    const r = await fetch(
      `${base}/api/products?category=${category}&limit=100`,
    );
    const body = await r.json();
    if (
      !r.ok ||
      !body.data.length ||
      body.data.some((p) => p.category !== category) ||
      body.page.total !==
        metadata.data.find((c) => c.category === category).product_count
    )
      throw new Error(`${category}: category filter/count mismatch`);
    if (
      category === "audio" &&
      body.data.some((p) => !/(headphones|speaker)/i.test(p.name))
    )
      throw new Error("Unrelated product in Audio");
    results.push({ category, total: body.page.total });
  }
  const r = await fetch(
    base + "/api/products?max_price=50&in_stock=true&limit=100",
  );
  const filtered = await r.json();
  if (
    !r.ok ||
    filtered.data.some(
      (p) => Number(p.list_price) > 50 || p.available_quantity <= 0,
    )
  )
    throw new Error("Price/availability filtering failed");
  const assets = [
    "adapter",
    "cable",
    "charger",
    "dock",
    "headphones",
    "hub",
    "keyboard",
    "light",
    "mouse",
    "pad",
    "phone-stand",
    "power-bank",
    "speaker",
    "ssd",
    "stand",
    "webcam",
  ];
  for (const asset of [...assets.map((s) => `products/${s}`), "store-hero"]) {
    const r = await fetch(`${base}/images/${asset}.webp`, { method: "HEAD" });
    if (!r.ok) throw new Error(`Image missing: ${asset}`);
  }
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/shop/", {
    waitUntil: "networkidle",
    timeout: 90000,
  });
  await expect(page.locator(".product-card").first()).toBeVisible();
  await expect(page.locator(".category-pills button")).toHaveCount(7);
  await page.getByLabel("Category", { exact: true }).selectOption("audio");
  await expect(
    page.locator(".product-card .product-category").first(),
  ).toHaveText("Audio");
  const categoryImage = await page
    .locator(".product-photo img")
    .first()
    .getAttribute("src");
  if (!/(headphones|speaker)\.webp$/.test(categoryImage))
    throw new Error("Audio product has wrong image");
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await expect(page.locator(".catalog-summary")).toContainText("505 products");
  await mkdir("artifacts/deployed", { recursive: true });
  await page.screenshot({
    path: "artifacts/deployed/store-refresh-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  if (
    !(await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ))
  )
    throw new Error("Mobile store overflows");
  await page.screenshot({
    path: "artifacts/deployed/store-refresh-mobile.png",
    fullPage: true,
  });
  if (errors.length) throw new Error(errors.join("; "));
  await writeFile(
    "docs/final/evidence/public-store-refresh.json",
    JSON.stringify(
      {
        checked_at: new Date().toISOString(),
        url: base + "/shop/",
        categories: results,
        price_stock_filter: true,
        image_assets: 17,
        mobile_no_overflow: true,
        browser_errors: errors,
        scope:
          "Public catalog/API and browser checks. No order or inventory writes.",
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "Public store: six categories, filters, all 17 images and mobile browser checks passed.",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
