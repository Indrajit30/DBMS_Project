import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { withPostgres, run } from "./postgres.mjs";
import { cleanupRehearsals } from "./simplify-presentation-orders.mjs";
if (!process.env.CLEANUP_TEST_DATABASE_URL) {
  await withPostgres(["presentation_cleanup_test"], async (url) =>
    run(process.execPath, ["scripts/test-presentation-cleanup.mjs"], {
      env: {
        ...process.env,
        DATABASE_URL: url("presentation_cleanup_test"),
        CLEANUP_TEST_DATABASE_URL: url("presentation_cleanup_test"),
        JWT_SECRET: "isolated-cleanup-test-secret-at-least-32-characters",
        GEMINI_API_KEY: "",
        DB_SSL: "false",
      },
    }),
  );
} else {
  const target = new URL(process.env.CLEANUP_TEST_DATABASE_URL);
  if (
    target.hostname !== "127.0.0.1" ||
    target.pathname !== "/presentation_cleanup_test" ||
    process.env.DATABASE_URL !== target.href
  )
    throw Error("Cleanup fixture requires its isolated local test database");
  const { pool } = await import("../backend/dist/db/pool.js");
  const { seedScenario } = await import(
    "../backend/dist/modules/manager/fixtures/scenario.js"
  );
  const { createOrder, createReturn } = await import(
    "../backend/dist/modules/orders/service.js"
  );
  const { app } = await import("../backend/dist/app.js");
  const { issueAccessToken } = await import("../backend/dist/auth/token.js");
  let server;
  try {
    await pool.query(
      readFileSync(
        new URL("../backend/migrations/001_shared_schema.sql", import.meta.url),
        "utf8",
      ),
    );
    const s = await seedScenario(pool);
    const customerId = (
      await pool.query("SELECT customer_id FROM customers WHERE user_id=$1", [
        s.shopper,
      ])
    ).rows[0].customer_id;
    const actor = {
      userId: s.shopper,
      customerId: Number(customerId),
      role: "customer",
      warehouseIds: [],
    };
    await pool.query(
      "SELECT setval(pg_get_serial_sequence('orders','order_id'),400508,false)",
    );
    const input = {
      service_level: "standard",
      destination: {
        name: "Cleanup test",
        line1: "10 Demo Avenue",
        city: "Newark",
        region: "east",
        postal_code: "07102",
        country_code: "US",
      },
      items: [{ product_id: s.mouse, quantity: 1 }],
    };
    for (let i = 0; i < 16; i++) await createOrder(actor, input, randomUUID());
    server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    const token = issueAccessToken(s.manager, 0);
    const api = async (path, body = {}) => {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/${path}`,
        {
          method: "POST",
          headers: {
            authorization: "Bearer " + token,
            "content-type": "application/json",
            "idempotency-key": randomUUID(),
          },
          body: JSON.stringify(body),
        },
      );
      const data = await response.json();
      assert(response.ok, JSON.stringify(data));
      return data;
    };
    for (const id of [400509, 400510]) {
      await api(`warehouse/${s.A}/orders/${id}/pack`);
      const shipment = (
        await pool.query("SELECT * FROM shipments WHERE order_id=$1", [id])
      ).rows[0];
      await api(`warehouse/${s.A}/shipments/${shipment.shipment_id}/dispatch`);
      await api(`warehouse/${s.A}/shipments/${shipment.shipment_id}/events`, {
        event_type: "in_transit",
      });
      await api(`warehouse/${s.A}/shipments/${shipment.shipment_id}/events`, {
        event_type: "delivered",
      });
      const item = (
        await pool.query("SELECT * FROM shipment_items WHERE shipment_id=$1", [
          shipment.shipment_id,
        ])
      ).rows[0];
      await createReturn(
        actor,
        {
          items: [
            {
              shipment_item_id: Number(item.shipment_item_id),
              quantity: 1,
              reason: "changed_mind",
            },
          ],
        },
        randomUUID(),
      );
      const returned = (
        await pool.query("SELECT * FROM return_items WHERE order_id=$1", [id])
      ).rows[0];
      await api(`warehouse/${s.A}/returns/${returned.return_item_id}/receive`);
      if (id === 400510)
        await api(
          `warehouse/${s.A}/returns/${returned.return_item_id}/inspect`,
          { outcome: "restockable" },
        );
    }
    const result = await cleanupRehearsals(
      pool,
      "/tmp/cleanup-fixture-" + randomUUID() + ".json",
    );
    assert.equal(result.deleted_orders, 15);
    assert(result.ledger_reconciled);
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int n FROM orders WHERE order_id=400508",
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int n FROM orders WHERE order_id BETWEEN 400509 AND 400523",
        )
      ).rows[0].n,
      0,
    );
    assert.equal(
      (await cleanupRehearsals(pool, "/tmp/unused-cleanup.json"))
        .deleted_orders,
      0,
    );
    console.log(
      "Cleanup passed: reservations, delivered shipments, received/inspected returns, preserved history, ledger reconciliation and repeat safety.",
    );
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await pool.end();
  }
}
