import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
test.skip(
  !process.env.CUSTOMER_WAREHOUSE_BROWSER,
  "Set CUSTOMER_WAREHOUSE_BROWSER=1 after preparing isolated joint fixtures",
);
test("customer and staff UIs complete split delivery and an inspected return", async ({
  page,
  browser,
}) => {
  const fixture = JSON.parse(
    readFileSync(".customer-warehouse-fixture.json", "utf8"),
  ) as { product_id: number; name: string; warehouse_ids: number[] };
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?mode=live");
  await page.getByLabel("Search products").fill(fixture.name);
  await page.getByTestId(`product-${fixture.product_id}`).click();
  await expect(
    page.getByText("5 units available", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Quantity", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Add to bag", exact: true }).click();
  await page.getByRole("button", { name: "View bag", exact: true }).click();
  await page.getByRole("button", { name: "Continue to checkout" }).click();
  await page.getByLabel("Email", { exact: true }).fill("customer@local.test");
  await page.getByLabel("Password", { exact: true }).fill("LocalDemo!2026");
  await page
    .getByRole("button", { name: "Sign in", exact: true })
    .last()
    .click();
  await page.getByLabel("Recipient name").fill("Demo Customer");
  await page.getByLabel("Address line 1").fill("42 Sample Street");
  await page.getByLabel("City", { exact: true }).fill("Brooklyn");
  await page.getByLabel("Postal code").fill("11201");
  await page
    .getByRole("button", { name: "Place order · Simulated payment" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Every item, reserved." }),
  ).toBeVisible();
  const orderText = await page.getByText(/^ORDER #\d+ \//).innerText();
  const orderId = Number(orderText.match(/ORDER #(\d+)/)![1]);
  const staffContext = await browser.newContext();
  const staff = await staffContext.newPage();
  staff.on("pageerror", (e) => errors.push(e.message));
  try {
    await staff.goto(
      process.env.WAREHOUSE_PREVIEW_URL ?? "http://127.0.0.1:5175",
    );
    await staff.getByLabel("Email").fill("manager@local.test");
    await staff.getByLabel("Password").fill("LocalDemo!2026");
    await staff.getByRole("button", { name: "Sign in", exact: true }).click();
    const section = (name: string) =>
      staff
        .locator("section")
        .filter({ has: staff.getByRole("heading", { name, exact: true }) });
    const row = (name: string) =>
      section(name)
        .locator("article")
        .filter({
          has: staff
            .locator("span")
            .filter({ hasText: new RegExp("^order id\\s+" + orderId + "$") }),
        });
    for (const [index, wh] of fixture.warehouse_ids.slice(0, 2).entries()) {
      await staff.getByLabel("Warehouse ID").fill(String(wh));
      await staff
        .getByRole("button", { name: "Load queue", exact: true })
        .click();
      await row("Orders")
        .getByRole("button", { name: "Pick and pack", exact: true })
        .click();
      if (index === 0) {
        await page
          .getByRole("button", { name: "Refresh order & tracking" })
          .click();
        await expect(page.getByText(/^3 packed · Not shipped/)).toBeVisible();
        await expect(
          page.getByText("5 ordered · 0 shipped · 0 delivered · 0 canceled"),
        ).toBeVisible();
      }
      await row("Shipments")
        .getByRole("button", { name: "Dispatch shipment", exact: true })
        .click();
      await row("Shipments")
        .getByRole("button", { name: "Simulate in transit", exact: true })
        .click();
      await row("Shipments")
        .getByRole("button", { name: "Simulate delivery", exact: true })
        .click();
      await expect(row("Shipments")).toHaveCount(0);
    }
    await page
      .getByRole("button", { name: "Refresh order & tracking" })
      .click();
    await expect(
      page.getByText("5 ordered · 5 shipped · 5 delivered · 0 canceled"),
    ).toBeVisible();
    await expect(page.getByText(/^ORDER #\d+ \/ DELIVERED$/)).toBeVisible();
    await page.screenshot({
      path: "../screenshots/09-integrated-delivery.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Return delivered units (3)", exact: true })
      .click();
    await page.getByLabel("Return quantity").fill("1");
    await page
      .getByLabel("Reason", { exact: true })
      .fill("Not working as expected");
    await page
      .getByRole("button", { name: "Submit return request", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("requested");
    const rma = (await page.getByRole("status").innerText()).match(
      /Return (RMA-[^\s]+)/,
    )![1];
    await staff
      .getByLabel("Warehouse ID")
      .fill(String(fixture.warehouse_ids[0]));
    await staff
      .getByRole("button", { name: "Load queue", exact: true })
      .click();
    const returnRow = section("Returns")
      .locator("article")
      .filter({ hasText: rma });
    await returnRow
      .getByRole("button", { name: "Receive return", exact: true })
      .click();
    await returnRow
      .getByRole("button", { name: "restockable", exact: true })
      .click();
    await expect(returnRow).toHaveCount(0);
    await page
      .getByRole("button", { name: "Refresh order & tracking" })
      .click();
    await expect(
      page.locator(".management aside .manage-line").filter({ hasText: rma }),
    ).toContainText("inspected");
    const response = await page.request.get(
      `/api/products/${fixture.product_id}/availability`,
    );
    expect(response.ok()).toBeTruthy();
    expect((await response.json()).available_quantity).toBe(1);
    await page.screenshot({
      path: "../screenshots/10-integrated-inspected-return.png",
      fullPage: true,
    });
    expect(errors).toEqual([]);
  } finally {
    await staffContext.close();
  }
});
