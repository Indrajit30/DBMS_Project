import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
const url = process.env.MANAGER_TEST_DATABASE_URL;
test(
  "replenishment and operations use the real HTTP routes and PostgreSQL",
  { skip: !url },
  async (t) => {
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    const schema = "supply_" + randomUUID().replaceAll("-", "");
    await admin.query("CREATE SCHEMA " + schema);
    const scoped = new URL(url!);
    scoped.searchParams.set("options", "-c search_path=" + schema);
    process.env.DATABASE_URL = scoped.href;
    process.env.JWT_SECRET = randomUUID();
    process.env.GEMINI_API_KEY = "";
    const { pool } = await import("../../db/pool.js");
    const { app } = await import("../../app.js");
    const { issueAccessToken } = await import("../../auth/token.js");
    const { seedScenario } = await import("../manager/fixtures/scenario.js");
    await pool.query(
      readFileSync(
        new URL("../../../migrations/001_shared_schema.sql", import.meta.url),
        "utf8",
      ),
    );
    const s = await seedScenario(pool);
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((r) => server.once("listening", r));
    t.after(async () => {
      await new Promise<void>((r) => server.close(() => r()));
      await pool.end();
      await admin.query("DROP SCHEMA " + schema + " CASCADE");
      await admin.end();
    });
    const tokens = {
      manager: issueAccessToken(s.manager, 0),
      staff: issueAccessToken(s.staff, 0),
      customer: issueAccessToken(s.shopper, 0),
    };
    async function api(
      path: string,
      body?: unknown,
      who: keyof typeof tokens = "manager",
      key = randomUUID(),
    ) {
      const response = await fetch(
        `http://127.0.0.1:${(server.address() as { port: number }).port}/api/${path}`,
        {
          method: body === undefined ? "GET" : "POST",
          headers: {
            authorization: "Bearer " + tokens[who],
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
      );
      return { status: response.status, body: (await response.json()) as any };
    }
    await t.test(
      "featured basket leads the catalog without breaking pagination or filters",
      async () => {
        const skus: string[] = [];
        let cursor: string | null = null;
        do {
          const result = await api(
            `products?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
          );
          assert.equal(result.status, 200);
          assert.equal(result.body.data.length, 1);
          skus.push(result.body.data[0].sku);
          cursor = result.body.page.next_cursor;
          assert(
            skus.length <= result.body.page.total,
            "pagination must terminate without repeats",
          );
        } while (cursor);
        assert.deepEqual(skus.slice(0, 2), ["DEMO-MOUSE", "DEMO-CABLE"]);
        assert.equal(new Set(skus).size, skus.length);
        assert.equal(skus.length, (await api("products")).body.page.total);
        const priceSorted = await api("products?sort=price_asc");
        assert.deepEqual(
          priceSorted.body.data.slice(0, 3).map((p: any) => p.sku),
          ["DEMO-MOUSE", "DEMO-CHARGER", "DEMO-CABLE"],
        );
        const filtered = await api("products?category=power&in_stock=true");
        assert.deepEqual(
          filtered.body.data.map((p: any) => p.sku),
          ["DEMO-CHARGER"],
        );
        const searched = await api("products?q=DEMO-CABLE");
        assert.deepEqual(
          searched.body.data.map((p: any) => p.sku),
          ["DEMO-CABLE"],
        );
      },
    );
    const input = {
      warehouse_id: s.A,
      supplier_name: "Fictional Supply Co",
      items: [
        { product_id: s.mouse, quantity: 5 },
        { product_id: s.charger, quantity: 2 },
      ],
    };
    let po: number, item: number;
    await t.test(
      "only managers submit; staff locations and purchase lists remain scoped",
      async () => {
        assert.equal(
          (await api("manager/purchases", input, "staff")).status,
          403,
        );
        const locations = await api("warehouse/locations", undefined, "staff");
        assert.equal(locations.status, 200);
        assert.equal(locations.body.network_warehouse_count, 3);
        assert.equal(locations.body.access_scope, "assigned");
        assert.equal(locations.body.data.length, 2);
        const network = await api("warehouse/locations", undefined, "manager");
        assert.equal(network.body.network_warehouse_count, 3);
        assert.equal(network.body.access_scope, "network");
        assert.equal(network.body.data.length, 3);
        assert(!locations.body.data.some((w: any) => w.warehouse_id === s.C));
        assert.equal(
          (await api(`warehouse/${s.C}/purchases`, undefined, "staff")).status,
          403,
        );
        assert.equal(
          (await api("manager/operations", undefined, "customer")).status,
          403,
        );
      },
    );
    await t.test(
      "multi-line purchase creation is atomic and safely idempotent",
      async () => {
        const key = randomUUID();
        const results = await Promise.all([
          api("manager/purchases", input, "manager", key),
          api("manager/purchases", input, "manager", key),
        ]);
        assert(results.every((r) => r.status === 200));
        po = results[0].body.data.purchase_order_id;
        assert.equal(results[1].body.data.purchase_order_id, po);
        assert.equal(
          (
            await api(
              "manager/purchases",
              { ...input, supplier_name: "Changed" },
              "manager",
              key,
            )
          ).status,
          409,
        );
        const list = await api(
          `warehouse/${s.A}/purchases`,
          undefined,
          "staff",
        );
        item = list.body.data
          .find((p: any) => p.purchase_order_id === po)
          .items.find((i: any) => i.product_id === s.mouse).po_item_id;
        const before = (
          await pool.query("SELECT count(*)::int AS n FROM purchase_orders")
        ).rows[0].n;
        assert.equal(
          (
            await api("manager/purchases", {
              ...input,
              items: [
                { product_id: s.mouse, quantity: 1 },
                { product_id: 999999, quantity: 1 },
              ],
            })
          ).status,
          409,
        );
        assert.equal(
          (await pool.query("SELECT count(*)::int AS n FROM purchase_orders"))
            .rows[0].n,
          before,
        );
      },
    );
    await t.test(
      "simultaneous duplicate partial receipts create stock and ledger exactly once",
      async () => {
        const key = randomUUID(),
          body = { quantity: 2, lot_code: "NEW-BATCH" };
        const path = `warehouse/${s.A}/purchases/${po}/items/${item}/receive`;
        const results = await Promise.all([
          api(path, body, "staff", key),
          api(path, body, "staff", key),
        ]);
        assert(results.every((r) => r.status === 200));
        assert.equal(results[0].body.data.status, "partially_received");
        const balance = (
          await pool.query(
            "SELECT b.* FROM inventory_balances b JOIN lots l USING(lot_id) WHERE l.lot_code='NEW-BATCH'",
          )
        ).rows[0];
        assert.equal(balance.on_hand, 2);
        assert.equal(balance.available, 2);
        assert.equal(
          (await api(path, { quantity: 4, lot_code: "NEW-BATCH" }, "staff"))
            .status,
          409,
        );
        assert.equal(
          (await api(path, { quantity: 1, lot_code: "OTHER" }, "staff")).status,
          409,
        );
        assert.equal(
          (await api(path, { quantity: 3, lot_code: "NEW-BATCH" }, "staff"))
            .status,
          200,
        );
      },
    );
    await t.test(
      "expired receipts are unavailable; completing all lines closes the purchase",
      async () => {
        const rows = await api(
          `warehouse/${s.A}/purchases`,
          undefined,
          "staff",
        );
        const other = rows.body.data
          .find((p: any) => p.purchase_order_id === po)
          .items.find((i: any) => i.product_id === s.charger);
        const result = await api(
          `warehouse/${s.A}/purchases/${po}/items/${other.po_item_id}/receive`,
          { quantity: 2, lot_code: "EXPIRED-BATCH", expires_on: "2020-01-01" },
          "staff",
        );
        assert.equal(result.status, 200);
        assert.equal(result.body.data.status, "received");
        assert.equal(result.body.data.held_quantity, 2);
        const held = (
          await pool.query(
            "SELECT b.available,b.unavailable FROM inventory_balances b JOIN lots l USING(lot_id) WHERE l.lot_code='EXPIRED-BATCH'",
          )
        ).rows[0];
        assert.equal(held.available, 0);
        assert.equal(held.unavailable, 2);
        const mismatch = await pool.query(
          `SELECT b.lot_id FROM inventory_balances b LEFT JOIN stock_movements m USING(lot_id,warehouse_id) GROUP BY b.lot_id,b.warehouse_id HAVING b.on_hand<>COALESCE(sum(m.on_hand_delta),0) OR b.reserved<>COALESCE(sum(m.reserved_delta),0) OR b.unavailable<>COALESCE(sum(m.unavailable_delta),0)`,
        );
        assert.equal(mismatch.rowCount, 0);
      },
    );
    await t.test(
      "competing receipts cannot overfill and quarantine receipts can be released safely",
      async () => {
        const created = await api("manager/purchases", {
          ...input,
          items: [{ product_id: s.mouse, quantity: 5 }],
        });
        const id = created.body.data.purchase_order_id;
        const line = (
          await api(`warehouse/${s.A}/purchases`, undefined, "staff")
        ).body.data.find((p: any) => p.purchase_order_id === id).items[0];
        const path = `warehouse/${s.A}/purchases/${id}/items/${line.po_item_id}/receive`;
        const results = await Promise.all([
          api(path, { quantity: 3, lot_code: "HELD-BATCH" }, "staff"),
          api(path, { quantity: 3, lot_code: "HELD-BATCH" }, "staff"),
        ]);
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
        const lot = (
          await pool.query(
            "SELECT lot_id FROM lots WHERE lot_code='HELD-BATCH'",
          )
        ).rows[0].lot_id;
        assert.equal(
          (
            await api(`manager/quality/lots/${lot}/quarantine`, {
              reason: "Investigate batch",
              evidence_reviewed: true,
            })
          ).status,
          200,
        );
        const received = await api(
          path,
          { quantity: 2, lot_code: "HELD-BATCH" },
          "staff",
        );
        assert.equal(received.status, 200);
        assert.equal(received.body.data.held_quantity, 2);
        const held = (
          await pool.query(
            "SELECT available,unavailable FROM inventory_balances WHERE lot_id=$1",
            [lot],
          )
        ).rows[0];
        assert.equal(held.available, 0);
        assert.equal(held.unavailable, 5);
        assert.equal(
          (
            await api(`manager/quality/lots/${lot}/release`, {
              reason: "Inspection cleared this batch",
            })
          ).status,
          200,
        );
        const released = (
          await pool.query(
            "SELECT available,unavailable FROM inventory_balances WHERE lot_id=$1",
            [lot],
          )
        ).rows[0];
        assert.equal(released.available, 5);
        assert.equal(released.unavailable, 0);
      },
    );
    await t.test(
      "inactive warehouse or product blocks receipt without creating stock",
      async () => {
        const created = await api("manager/purchases", {
          ...input,
          warehouse_id: s.B,
          items: [{ product_id: s.cable, quantity: 2 }],
        });
        const id = created.body.data.purchase_order_id;
        const line = (
          await api(`warehouse/${s.B}/purchases`, undefined, "staff")
        ).body.data.find((p: any) => p.purchase_order_id === id).items[0];
        const path = `warehouse/${s.B}/purchases/${id}/items/${line.po_item_id}/receive`;
        await pool.query(
          "UPDATE warehouses SET is_active=false WHERE warehouse_id=$1",
          [s.B],
        );
        assert.equal(
          (
            await api(
              path,
              { quantity: 1, lot_code: "INACTIVE-BATCH" },
              "staff",
            )
          ).status,
          409,
        );
        await pool.query(
          "UPDATE warehouses SET is_active=true WHERE warehouse_id=$1",
          [s.B],
        );
        await pool.query(
          "UPDATE products SET is_active=false WHERE product_id=$1",
          [s.cable],
        );
        assert.equal(
          (
            await api(
              path,
              { quantity: 1, lot_code: "INACTIVE-BATCH" },
              "staff",
            )
          ).status,
          409,
        );
        await pool.query(
          "UPDATE products SET is_active=true WHERE product_id=$1",
          [s.cable],
        );
        assert.equal(
          (
            await pool.query(
              "SELECT 1 FROM lots WHERE lot_code='INACTIVE-BATCH'",
            )
          ).rowCount,
          0,
        );
        assert.equal(
          (
            await pool.query(
              "SELECT received_quantity FROM po_items WHERE po_item_id=$1",
              [line.po_item_id],
            )
          ).rows[0].received_quantity,
          0,
        );
      },
    );
    await t.test(
      "warehouse history preserves the global latest fifty across lots",
      async () => {
        await pool.query(
          `INSERT INTO stock_movements(warehouse_id,lot_id,event_type,on_hand_delta,reference_type,reference_id,idempotency_key,occurred_at)
        SELECT $1::bigint,$2::bigint,'history_probe',CASE WHEN n%2=0 THEN -1 ELSE 1 END,'test_probe',$2::bigint,'history-probe:'||($2::bigint)::text||':'||n,now()-make_interval(secs=>80-n) FROM generate_series(1,80) n`,
          [s.A, s.mouseLot],
        );
        await pool.query(
          `INSERT INTO stock_movements(warehouse_id,lot_id,event_type,on_hand_delta,reference_type,reference_id,idempotency_key,occurred_at)
        SELECT $1::bigint,$2::bigint,'history_probe',CASE WHEN n%2=0 THEN -1 ELSE 1 END,'test_probe',$2::bigint,'history-probe:'||($2::bigint)::text||':'||n,now()-make_interval(secs=>80-n) FROM generate_series(1,80) n`,
          [s.A, s.b17],
        );
        const expected = (
          await pool.query(
            "SELECT event_type,lot_id,on_hand_delta,reserved_delta,unavailable_delta,occurred_at FROM stock_movements WHERE warehouse_id=$1 ORDER BY occurred_at DESC,movement_id DESC LIMIT 50",
            [s.A],
          )
        ).rows;
        const actual = await api(`warehouse/${s.A}/queue`, undefined, "staff");
        assert.equal(actual.status, 200);
        assert.deepEqual(
          actual.body.data.history,
          JSON.parse(JSON.stringify(expected)),
        );
        assert.equal(actual.body.data.history.length, 50);
      },
    );
    await t.test(
      "operations snapshot and no-key briefing are usable without Gemini",
      async () => {
        const result = await api("manager/operations");
        assert.equal(result.status, 200);
        assert.equal(result.body.data.window_days, 30);
        assert(Array.isArray(result.body.data.exceptions));
        assert.equal(
          (await api("orders/updates", undefined, "manager")).status,
          403,
        );
        const updates = await api("orders/updates", undefined, "customer");
        assert.equal(updates.status, 200);
        assert(updates.body.data.length <= 50);
        assert(
          updates.body.data.every((u: any) => Number.isSafeInteger(u.order_id)),
        );
        const result2 = await api("manager/briefing", {});
        assert.equal(result2.status, 200);
        assert.equal(result2.body.data.source, "rules");
      },
    );
  },
);
