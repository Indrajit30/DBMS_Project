import { chromium as playwright } from "playwright";
const browser = await playwright.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.route("**/api/**", (route) =>
  route.fulfill({
    json: route.request().url().endsWith("login")
      ? { access_token: "fixture", user: { warehouse_ids: [1] } }
      : {
          data: route.request().url().includes("/1/")
            ? {
                orders: [{ order_id: 42 }],
                shipments: [{ shipment_id: 7, order_id: 42, status: "packed" }],
                transfers: [
                  {
                    transfer_id: 2,
                    source_warehouse_id: 1,
                    destination_warehouse_id: 2,
                    transfer_item_id: 4,
                    status: "approved",
                    remaining: 12,
                  },
                ],
                returns: [],
                history: [],
              }
            : {
                orders: [],
                shipments: [],
                transfers: [
                  {
                    transfer_id: 2,
                    source_warehouse_id: 1,
                    destination_warehouse_id: 2,
                    transfer_item_id: 4,
                    status: "partially_received",
                    remaining: 4,
                  },
                ],
                returns: [
                  {
                    rma_code: "RMA-15",
                    return_item_id: 15,
                    requested_quantity: 1,
                    received_quantity: 1,
                    disposition: null,
                  },
                ],
                history: [
                  {
                    event_type: "return_received",
                    lot_id: 3,
                    on_hand_delta: 1,
                    unavailable_delta: 1,
                  },
                ],
              },
        },
  }),
);
await page.goto("http://127.0.0.1:5173");
await page.getByLabel("Email").fill("staff@example.test");
await page.getByLabel("Password").fill("fixture");
await page.getByText("Sign in").click();
for (const [id, name] of [
  ["1", "central"],
  ["2", "west"],
]) {
  await page.getByLabel("Warehouse ID").fill(id);
  await page.getByText("Load queue").click();
  await page.getByText("History", { exact: true }).waitFor();
  await page.screenshot({
    path: "pitch/warehouse/" + name + ".png",
    fullPage: true,
  });
}
await browser.close();
