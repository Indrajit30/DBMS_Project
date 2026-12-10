import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
test("one production server connects customer, warehouse and manager workflows", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  mkdirSync("artifacts/browser", { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Every order/ }),
  ).toBeVisible();
  await expect(page.locator(".roles a")).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect((await page.request.get("/api/manager/overview")).status()).toBe(401);
  await page.goto("/shop/");
  await expect(
    page.getByRole("heading", { name: "Arc Wireless Mouse", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".product-photo img").first()).toBeVisible();
  await expect(page.locator(".product-card h3").nth(0)).toHaveText(
    "Wireless Mouse",
  );
  await expect(page.locator(".product-card h3").nth(1)).toHaveText(
    "USB-C Cable",
  );
  await page.getByLabel("Category", { exact: true }).selectOption("power");
  await expect(page.locator(".product-card")).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Travel Charger", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Price range").selectOption("over100");
  await expect(
    page.getByRole("heading", { name: "No products match your search." }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Arc Wireless Mouse", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: "artifacts/browser/01-store.png",
    fullPage: true,
  });
  async function buy(name: string, quantity: number, signIn = false) {
    await page
      .getByRole("button", { name: "Shop essentials", exact: true })
      .click();
    await page.getByLabel("Search products").fill(name);
    await page
      .getByRole("button")
      .filter({ has: page.getByRole("heading", { name, exact: true }) })
      .click();
    await page.getByLabel("Quantity", { exact: true }).fill(String(quantity));
    await page.getByRole("button", { name: "Add to bag", exact: true }).click();
    await page.getByRole("button", { name: "View bag", exact: true }).click();
    await page
      .getByRole("button", { name: "Continue to checkout", exact: true })
      .click();
    if (signIn) {
      await page
        .getByLabel("Email", { exact: true })
        .fill("customer@demo.test");
      await page.getByLabel("Password", { exact: true }).fill("LocalDemo!2026");
      await page
        .getByRole("button", { name: "Sign in", exact: true })
        .last()
        .click();
    }
    await page.getByLabel("Recipient name").fill("Demo Customer");
    await page.getByLabel("Address line 1").fill("42 Sample Street");
    await page.getByLabel("City", { exact: true }).fill("Brooklyn");
    await page.getByLabel("Postal code").fill("11201");
    await page
      .getByRole("button", {
        name: "Place order · Simulated payment",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("heading", { name: "Every item, reserved." }),
    ).toBeVisible();
    return Number(
      (await page.getByText(/^ORDER #\d+ \//).innerText()).match(
        /ORDER #(\d+)/,
      )![1],
    );
  }
  const oid = await buy("Arc Wireless Mouse", 5, true);
  await expect(page.getByText(/3 reserved · Lot ARC-EAST/)).toBeVisible();
  await expect(page.getByText(/2 reserved · Lot ARC-CENTRAL/)).toBeVisible();
  const staffContext = await browser.newContext({
      baseURL: new URL(page.url()).origin,
    }),
    managerContext = await browser.newContext({
      baseURL: new URL(page.url()).origin,
    });
  const staff = await staffContext.newPage(),
    manager = await managerContext.newPage();
  for (const p of [staff, manager])
    p.on("pageerror", (e) => errors.push(e.message));
  try {
    await staff.goto("/warehouse/");
    await staff.getByLabel("Email").fill("staff@demo.test");
    await staff.getByLabel("Password").fill("LocalDemo!2026");
    await staff.getByRole("button", { name: "Sign in", exact: true }).click();
    const section = (title: string) =>
      staff.locator("section").filter({
        has: staff.getByRole("heading", { name: title, exact: true }),
      });
    const orderRow = (title: string, id: number) =>
      section(title)
        .locator("article")
        .filter({
          has: staff
            .locator("span")
            .filter({ hasText: new RegExp("^order id\\s+" + id + "$") }),
        });
    async function warehouse(id: number) {
      await staff
        .getByLabel("Warehouse", { exact: true })
        .selectOption(String(id));
      await staff
        .getByRole("button", { name: "Load queue", exact: true })
        .click();
    }
    // Exercise the cross-portal race: a click is not a committed delivery event.
    await staff.route(
      "**/api/warehouse/*/shipments/*/events",
      async (route) => {
        if (
          route.request().method() === "POST" &&
          route.request().postDataJSON()?.event_type === "delivered"
        ) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        await route.continue();
      },
    );
    await staff.route("**/api/warehouse/*/orders/*/pack", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await route.continue();
    });
    async function pack(id: number) {
      const committed = staff.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname.endsWith(`/orders/${id}/pack`),
      );
      await orderRow("Orders", id)
        .getByRole("button", { name: "Pick and pack", exact: true })
        .click();
      expect((await committed).status()).toBe(200);
      await expect(
        staff.getByRole("button", { name: "Load queue", exact: true }),
      ).toBeEnabled();
    }
    async function dispatch(id: number) {
      await orderRow("Shipments", id)
        .getByRole("button", { name: "Dispatch shipment", exact: true })
        .click();
      await orderRow("Shipments", id)
        .getByRole("button", { name: "Simulate in transit", exact: true })
        .click();
      const delivered = staff.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          /\/api\/warehouse\/\d+\/shipments\/\d+\/events$/.test(
            new URL(response.url()).pathname,
          ) &&
          response.request().postDataJSON()?.event_type === "delivered",
      );
      await orderRow("Shipments", id)
        .getByRole("button", { name: "Simulate delivery", exact: true })
        .click();
      const response = await delivered;
      expect(response.status()).toBe(200);
      expect((await response.json()).data.status).toBe("delivered");
      await expect(
        staff.getByRole("button", { name: "Load queue", exact: true }),
      ).toBeEnabled();
    }
    for (const wh of [1, 2]) {
      await warehouse(wh);
      await pack(oid);
      if (wh === 1) {
        await page
          .getByRole("button", { name: "Refresh order & tracking" })
          .click();
        await expect(page.getByText(/^3 packed · Not shipped/)).toBeVisible();
      }
      await dispatch(oid);
    }
    await page
      .getByRole("button", { name: "Refresh order & tracking" })
      .click();
    await expect(
      page.getByText("5 ordered · 5 shipped · 5 delivered · 0 canceled"),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Return delivered units (3)", exact: true })
      .click();
    await page.getByLabel("Return quantity").fill("1");
    await page.getByLabel("Reason", { exact: true }).selectOption("defective");
    await page
      .getByRole("button", { name: "Submit return request", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText("requested");
    const rma = (await page.getByRole("status").innerText()).match(
      /Return (RMA-[^\s]+)/,
    )![1];
    await warehouse(1);
    const returned = section("Returns")
      .locator("article")
      .filter({ hasText: rma });
    await returned
      .getByRole("button", { name: "Receive return", exact: true })
      .click();
    await returned
      .getByRole("button", { name: "restockable", exact: true })
      .click();
    await expect(returned).toHaveCount(0);
    await page
      .getByRole("button", { name: "Refresh order & tracking" })
      .click();
    await expect(
      page.locator(".management aside .manage-line").filter({ hasText: rma }),
    ).toContainText("inspected");
    await page.screenshot({
      path: "artifacts/browser/02-delivered-return.png",
      fullPage: true,
    });
    const chargerOrder = await buy("Travel Charger", 3);
    await warehouse(1);
    await staff.getByLabel("Order ID (optional)").fill(String(chargerOrder));
    await warehouse(1);
    await pack(chargerOrder);
    await expect(orderRow("Shipments", chargerOrder)).toBeVisible();
    await staff.screenshot({
      path: "artifacts/browser/06-warehouse-queue.png",
      fullPage: true,
    });
    await manager.goto("/manager/");
    await manager.getByLabel("Email").fill("manager@demo.test");
    await manager.getByLabel("Password").fill("LocalDemo!2026");
    await manager.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      manager.getByRole("heading", { name: "What needs a decision" }),
    ).toBeVisible();
    await manager
      .getByRole("button", { name: "Run risk check", exact: true })
      .click();
    await expect(
      manager.getByRole("link", { name: "Review transfer", exact: true }),
    ).toBeVisible();
    await manager.screenshot({
      path: "artifacts/browser/03-manager-overview.png",
      fullPage: true,
    });
    await manager
      .getByRole("link", { name: "Lot quality", exact: true })
      .click();
    await manager
      .getByRole("row")
      .filter({ hasText: /B17/ })
      .getByRole("link", { name: "Open", exact: true })
      .click();
    await manager
      .getByLabel("Reason", { exact: true })
      .fill("Investigate inspected defect returns");
    await manager
      .getByLabel("I reviewed the evidence", { exact: false })
      .check();
    await manager
      .getByRole("button", { name: "Quarantine lot", exact: true })
      .click();
    await expect(
      manager.getByRole("heading", { name: "Lot is quarantined" }),
    ).toBeVisible();
    await manager
      .getByLabel("Reason", { exact: true })
      .fill("Preserve promised order using unaffected stock");
    await manager
      .getByRole("button", { name: "Reallocate unshipped orders", exact: true })
      .click();
    await expect(
      manager.getByRole("heading", {
        name: "Replace quarantined reservations",
      }),
    ).toHaveCount(0);
    await manager.screenshot({
      path: "artifacts/browser/04-reallocated.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Refresh order & tracking" })
      .click();
    await expect(page.getByText(/3 reserved · Lot B16/)).toBeVisible();
    await expect(
      page.getByText(/3 in canceled pack · Not shipped/),
    ).toBeVisible();
    await warehouse(1);
    await pack(chargerOrder);
    await dispatch(chargerOrder);
    await page
      .getByRole("button", { name: "Refresh order & tracking" })
      .click();
    await expect(
      page.getByText("3 ordered · 3 shipped · 3 delivered · 0 canceled"),
    ).toBeVisible();
    await manager.getByRole("link", { name: "Overview", exact: true }).click();
    await manager
      .getByRole("link", { name: "Review transfer", exact: true })
      .click();
    await manager.getByLabel(/I reviewed the evidence/).check();
    await manager.getByRole("button", { name: /^Approve \d+ units$/ }).click();
    await expect(manager.getByRole("status")).toContainText(
      "Approved: 60 units",
    );
    const transferId = Number(
      (await manager.getByRole("status").innerText()).match(
        /transfer #(\d+)/,
      )![1],
    );
    const transferRow = () =>
      section("Transfers")
        .locator("article")
        .filter({
          has: staff.getByRole("heading", {
            name: `Transfer #${transferId}`,
            exact: true,
          }),
        });
    await warehouse(1);
    await transferRow()
      .getByRole("button", { name: "Dispatch transfer", exact: true })
      .click();
    await warehouse(2);
    await transferRow().getByLabel("Received units").fill("60");
    await transferRow()
      .getByRole("button", { name: "Record receipt", exact: true })
      .click();
    await manager
      .getByRole("button", { name: "Reassess now", exact: true })
      .click();
    await expect(
      manager.getByText(
        "The latest check no longer finds this problem. Reassess, then resolve it.",
      ),
    ).toBeVisible();
    await manager
      .getByLabel("Reason or note")
      .fill("Transfer received and coverage restored");
    await manager.getByRole("button", { name: "Resolve", exact: true }).click();
    await expect(manager.locator('.steps [aria-current="step"]')).toHaveText(
      "resolved",
    );
    await manager.screenshot({
      path: "artifacts/browser/05-transfer-resolved.png",
      fullPage: true,
    });
    await manager
      .getByRole("link", { name: "Audit trail", exact: true })
      .click();
    await expect(
      manager.getByRole("heading", { name: "Audit trail", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Order updates", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Every update, together." }),
    ).toBeVisible();
    await expect(page.locator(".updates-list li").first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1000 });
    expect(errors).toEqual([]);
  } finally {
    await staffContext.close();
    await managerContext.close();
  }
});
