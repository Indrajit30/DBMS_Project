import { test, expect } from "@playwright/test";
test("guided purchasing, partial receiving, comparison and manager briefing", async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/shop/");
  await expect(page.locator(".compare-toggle").first()).toBeVisible();
  await page.locator(".compare-toggle").nth(0).click();
  await page.locator(".compare-toggle").nth(1).click();
  await expect(
    page.getByRole("heading", { name: "Compare your shortlist (2/3)" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: "artifacts/browser/07-product-comparison.png",
    fullPage: true,
  });
  await page.goto("/manager/");
  await page.getByLabel("Email").fill("manager@demo.test");
  await page.getByLabel("Password").fill("LocalDemo!2026");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Fulfillment exceptions" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Generate briefing" }).click();
  await expect(
    page.getByText(/Factual summary · Gemini is not configured/),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/browser/08-operations-control.png",
    fullPage: true,
  });
  await page.getByRole("link", { name: "Replenishment", exact: true }).click();
  await page.getByLabel("Product name or SKU").fill("Wireless Mouse");
  await page
    .getByRole("button", { name: "Search products", exact: true })
    .click();
  const product = page.getByLabel("Product to replenish");
  await expect(product.locator("option")).toHaveCount(3);
  await product.selectOption({ label: "Wireless Mouse · DEMO-MOUSE" });
  await page.getByLabel("Destination warehouse").selectOption("1");
  await page.getByLabel("Supplier name").fill("Presentation Supplier");
  await page.getByLabel("Units ordered").fill("7");
  await page.getByRole("button", { name: "Submit purchase order" }).click();
  const notice = page
    .getByRole("status")
    .filter({ hasText: /Purchase order #\d+ submitted/ });
  await expect(notice).toContainText(/Purchase order #\d+ submitted/);
  const id = (await notice.innerText()).match(/#(\d+)/)![1];
  const context = await browser.newContext({
    baseURL: new URL(page.url()).origin,
  });
  const staff = await context.newPage();
  staff.on("pageerror", (e) => errors.push(e.message));
  try {
    await staff.goto(`/warehouse/?warehouse=1`);
    await staff.getByLabel("Email").fill("staff@demo.test");
    await staff.getByLabel("Password").fill("LocalDemo!2026");
    await staff.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(staff.getByLabel("Warehouse", { exact: true })).toHaveValue(
      "1",
    );
    await expect(
      staff.getByLabel("Warehouse", { exact: true }).locator("option"),
    ).toHaveCount(2);
    await expect(
      staff.getByRole("complementary", { name: "Warehouse access" }),
    ).toContainText("3 warehouses in the network");
    await expect(
      staff.getByRole("complementary", { name: "Warehouse access" }),
    ).toContainText("You are assigned to 2 warehouses");
    await staff.getByRole("button", { name: "Purchases", exact: true }).click();
    const row = staff.locator("article").filter({
      has: staff.getByRole("heading", {
        name: `PO #${id} · Presentation Supplier`,
        exact: true,
      }),
    });
    await row.getByLabel("Units received").fill("2");
    await row
      .getByLabel("Supplier batch code")
      .fill("PRESENTATION-BROWSER-BATCH");
    const received = staff.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().includes(`/purchases/${id}/`),
    );
    await row.getByRole("button", { name: "Record supplier receipt" }).click();
    expect((await received).status()).toBe(200);
    await expect(row.getByText(/2\/7 received/)).toBeVisible();
    await expect(
      staff.getByRole("button", { name: "Load queue", exact: true }),
    ).toBeEnabled();
    await staff.screenshot({
      path: "artifacts/browser/09-supplier-receiving.png",
      fullPage: true,
    });
    await staff.setViewportSize({ width: 390, height: 844 });
    expect(
      await staff.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await staff.setViewportSize({ width: 1440, height: 1000 });
    await row.getByLabel("Units received").fill("5");
    const completed = staff.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().includes(`/purchases/${id}/`),
    );
    await row.getByRole("button", { name: "Record supplier receipt" }).click();
    expect((await completed).status()).toBe(200);
    await expect(row).toHaveCount(0);
    await page.getByRole("button", { name: "Refresh purchase orders" }).click();
    const po = page
      .locator(".purchase-row")
      .filter({ hasText: `PO #${id} · Presentation Supplier` });
    await expect(po.getByText("received", { exact: true })).toBeVisible();
    await expect(po.getByText(/7\/7 received/)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
