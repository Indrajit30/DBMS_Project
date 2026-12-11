import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
const testUrl = process.env.CUSTOMER_WAREHOUSE_TEST_URL;
const tracking = process.env.WAREHOUSE_TRACKING_ENABLED === "1";
test(
  "customer and real warehouse HTTP integration",
  { skip: !testUrl },
  async (t) => {
    const admin = new pg.Client({ connectionString: testUrl });
    await admin.connect();
    assert.equal(
      (await admin.query("SELECT current_database() AS name")).rows[0].name,
      "customer_test",
    );
    const schema = "customer_warehouse_" + randomUUID().replaceAll("-", "");
    await admin.query("CREATE SCHEMA " + schema);
    const url = new URL(testUrl!);
    url.searchParams.set("options", "-c search_path=" + schema);
    process.env.DATABASE_URL = url.href;
    process.env.JWT_SECRET = randomUUID();
    const { pool } = await import("../../db/pool.js");
    const { app } = await import("../../app.js");
    const { issueAccessToken } = await import("../../auth/token.js");
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((r) => server.once("listening", r));
    const address = server.address();
    assert(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}/api`;
    t.after(async () => {
      await new Promise<void>((r) => server.close(() => r()));
      await pool.end();
      await admin.query("DROP SCHEMA " + schema + " CASCADE");
      await admin.end();
    });
    await pool.query(
      readFileSync(
        new URL("../../../migrations/001_shared_schema.sql", import.meta.url),
        "utf8",
      ),
    );
    const users = await pool.query(
      `INSERT INTO users(email,password_hash,role) VALUES('customer@integration.test','!synthetic-no-login!','customer'),('other@integration.test','!synthetic-no-login!','customer'),('staff@integration.test','!synthetic-no-login!','warehouse_employee') RETURNING user_id,role,email`,
    );
    for (const u of users.rows.filter((u) => u.role === "customer"))
      await pool.query(
        "INSERT INTO customers(user_id,first_name,last_name,region) VALUES($1,'Demo','Customer','east')",
        [u.user_id],
      );
    const warehouses = await pool.query(
      `INSERT INTO warehouses(code,name,region,timezone) VALUES('E','East','east','UTC'),('C','Central','central','UTC'),('W','West','west','UTC') RETURNING warehouse_id`,
    );
    const east = Number(warehouses.rows[0].warehouse_id),
      central = Number(warehouses.rows[1].warehouse_id),
      west = Number(warehouses.rows[2].warehouse_id);
    const staffUser = users.rows.find((u) => u.role === "warehouse_employee")!;
    await pool.query(
      "INSERT INTO warehouse_memberships(user_id,warehouse_id) VALUES($1,$2),($1,$3)",
      [staffUser.user_id, east, central],
    );
    const tokens = {
      customer: issueAccessToken(
        users.rows.find((u) => u.email === "customer@integration.test")!
          .user_id,
        0,
      ),
      other: issueAccessToken(
        users.rows.find((u) => u.email === "other@integration.test")!.user_id,
        0,
      ),
      staff: issueAccessToken(staffUser.user_id, 0),
    };
    async function api(
      path: string,
      actor: keyof typeof tokens = "customer",
      body?: unknown,
      key: string = randomUUID(),
    ) {
      const response = await fetch(base + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: `Bearer ${tokens[actor]}`,
          "content-type": "application/json",
          "idempotency-key": key,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: (await response.json()) as any };
    }
    function ok(response: { status: number; body: any }, status = 200) {
      assert.equal(response.status, status, JSON.stringify(response.body));
      return response.body;
    }
    async function product(stock: number[]) {
      const p = await pool.query(
        "INSERT INTO products(sku,name,category,list_price) VALUES($1,'Integration mouse','accessories',39) RETURNING product_id",
        [randomUUID()],
      );
      const id = Number(p.rows[0].product_id),
        lots: number[] = [];
      for (const [i, n] of stock.entries()) {
        const l = await pool.query(
          "INSERT INTO lots(product_id,lot_code,received_at) VALUES($1,$2,now()) RETURNING lot_id",
          [id, randomUUID()],
        );
        lots.push(Number(l.rows[0].lot_id));
        await pool.query(
          "INSERT INTO inventory_balances(lot_id,warehouse_id,on_hand) VALUES($1,$2,$3)",
          [lots[i], warehouses.rows[i].warehouse_id, n],
        );
        if (n)
          await pool.query(
            "INSERT INTO stock_movements(lot_id,warehouse_id,event_type,on_hand_delta,reference_type,reference_id,idempotency_key) VALUES($1,$2,'test_receipt',$3,'test',0,$4)",
            [lots[i], warehouses.rows[i].warehouse_id, n, randomUUID()],
          );
      }
      return { id, lots };
    }
    const destination = {
      name: "Demo Customer",
      line1: "42 Sample Street",
      city: "Brooklyn",
      region: "east",
      postal_code: "11201",
      country_code: "US",
    };
    const p = await product([3, 2, 0]);
    let order: any;
    let eastShipment: number;
    let centralShipment: number;
    let shipmentItem: number;
    await t.test(
      "customer allocation reaches staff queues; packed quantities remain unshipped",
      async () => {
        order = ok(
          await api("/orders", "customer", {
            destination,
            items: [{ product_id: p.id, quantity: 5 }],
          }),
          201,
        );
        assert.equal(order.allocations.length, 2);
        assert(
          ok(await api(`/warehouse/${east}/queue`, "staff")).data.orders.some(
            (o: any) => Number(o.order_id) === order.order_id,
          ),
        );
        assert.equal(
          (await api(`/warehouse/${east}/queue`, "customer")).status,
          403,
        );
        assert.equal(
          (await api(`/warehouse/${west}/queue`, "staff")).status,
          403,
        );
        eastShipment = Number(
          ok(
            await api(
              `/warehouse/${east}/orders/${order.order_id}/pack`,
              "staff",
              {},
            ),
          ).data.shipment_id,
        );
        centralShipment = Number(
          ok(
            await api(
              `/warehouse/${central}/orders/${order.order_id}/pack`,
              "staff",
              {},
            ),
          ).data.shipment_id,
        );
        if (tracking) assert.equal((await api(`/warehouse/${east}/shipments/${eastShipment}/events`, "staff", {event_type:"delivered"})).status,409);
        const detail = ok(await api(`/orders/${order.order_id}`));
        assert.equal(detail.items[0].shipped_quantity, 0);
        assert(
          detail.shipments.every((s: any) =>
            s.items.every((i: any) => i.shipped_quantity === 0),
          ),
        );
      },
    );
    await t.test(
      "customer cancellation invalidates a packed shipment; staff rebuilds the remainder",
      async () => {
        ok(
          await api(
            `/warehouse/${east}/shipments/${eastShipment}/dispatch`,
            "staff",
            {},
          ),
        );
        ok(
          await api(`/orders/${order.order_id}/cancellations`, "customer", {
            items: [
              { order_item_id: order.items[0].order_item_id, quantity: 1 },
            ],
          }),
        );
        assert.equal(
          (
            await api(
              `/warehouse/${central}/shipments/${centralShipment}/dispatch`,
              "staff",
              {},
            )
          ).status,
          409,
        );
        const rebuilt = Number(
          ok(
            await api(
              `/warehouse/${central}/orders/${order.order_id}/pack`,
              "staff",
              {},
            ),
          ).data.shipment_id,
        );
        assert.notEqual(rebuilt, centralShipment);
        centralShipment = rebuilt;
        const canceled = ok(
          await api(`/orders/${order.order_id}`),
        ).shipments.find((s: any) => s.status === "cancelled");
        assert(canceled);
        assert.equal(canceled.items[0].shipped_quantity, 0);
        assert.equal(canceled.items[0].returnable_quantity, 0);
      },
    );
    await t.test(
      "real dispatch is repeat-safe, visible to owner and cannot be canceled",
      async () => {
        ok(
          await api(
            `/warehouse/${east}/shipments/${eastShipment}/dispatch`,
            "staff",
            {},
          ),
        );
        ok(
          await api(
            `/warehouse/${east}/shipments/${eastShipment}/dispatch`,
            "staff",
            {},
          ),
        );
        ok(
          await api(
            `/warehouse/${central}/shipments/${centralShipment}/dispatch`,
            "staff",
            {},
          ),
        );
        const detail = ok(await api(`/orders/${order.order_id}`));
        assert.equal(detail.items[0].shipped_quantity, 4);
        assert.equal(detail.items[0].cancelled_quantity, 1);
        assert.equal(detail.items[0].cancellable_quantity, 0);
        const eastRecord = detail.shipments.find(
          (s: any) => s.shipment_id === eastShipment,
        );
        shipmentItem = eastRecord.items[0].shipment_item_id;
        assert.equal(eastRecord.items[0].shipped_quantity, 3);
        assert(eastRecord.events.some((e: any) => e.event_type === "shipped"));
        assert.equal(
          (
            await api(`/orders/${order.order_id}/cancellations`, "customer", {
              items: [
                { order_item_id: order.items[0].order_item_id, quantity: 1 },
              ],
            })
          ).status,
          409,
        );
        assert.equal(
          (await api(`/orders/${order.order_id}`, "other")).status,
          404,
        );
        assert.equal(
          (
            await api("/returns", "customer", {
              items: [
                {
                  shipment_item_id: shipmentItem,
                  quantity: 1,
                  reason: "not working",
                },
              ],
            })
          ).status,
          409,
        );
        assert.deepEqual(
          (
            await pool.query(
              "SELECT on_hand,reserved,available FROM inventory_balances WHERE lot_id=$1",
              [p.lots[0]],
            )
          ).rows[0],
          { on_hand: 0, reserved: 0, available: 0 },
        );
      },
    );
    await t.test(
      "real staff dispatch/cancellation races reconcile stock and allocation quantities",
      async () => {
        for (let i = 0; i < 5; i++) {
          const prod = await product([1, 0, 0]);
          const o = ok(
            await api("/orders", "customer", {
              destination,
              items: [{ product_id: prod.id, quantity: 1 }],
            }),
            201,
          );
          const s = ok(
            await api(
              `/warehouse/${east}/orders/${o.order_id}/pack`,
              "staff",
              {},
            ),
          ).data.shipment_id;
          const dispatch = () =>
              api(`/warehouse/${east}/shipments/${s}/dispatch`, "staff", {}),
            cancel = () =>
              api(`/orders/${o.order_id}/cancellations`, "customer", {
                items: [
                  { order_item_id: o.items[0].order_item_id, quantity: 1 },
                ],
              });
          assert.deepEqual(
            (
              await Promise.all(
                i % 2 ? [cancel(), dispatch()] : [dispatch(), cancel()],
              )
            )
              .map((r) => r.status)
              .sort(),
            [200, 409],
          );
          const row = (
            await pool.query(
              "SELECT shipped_quantity,released_quantity FROM allocations WHERE order_id=$1",
              [o.order_id],
            )
          ).rows[0];
          assert.equal(row.shipped_quantity + row.released_quantity, 1);
          const ledger = (
            await pool.query(
              "SELECT sum(on_hand_delta)::integer AS on_hand,sum(reserved_delta)::integer AS reserved FROM stock_movements WHERE lot_id=$1",
              [prod.lots[0]],
            )
          ).rows[0];
          assert.deepEqual(
            ledger,
            (
              await pool.query(
                "SELECT on_hand,reserved FROM inventory_balances WHERE lot_id=$1",
                [prod.lots[0]],
              )
            ).rows[0],
          );
        }
      },
    );
    await t.test(
      "actual simulated delivery, customer return, staff receipt and inspection",
      { skip: !tracking },
      async () => {
        const key: string = randomUUID(),
          path = `/warehouse/${east}/shipments/${eastShipment}/events`;
        assert.equal(
          (await api(path, "customer", { event_type: "delivered" }, key))
            .status,
          403,
        );
        assert.equal((await api(`/warehouse/${central}/shipments/${eastShipment}/events`, "staff", {event_type:"delivered"})).status,404);
        assert.equal((await api(path, "staff", {event_type:"delivered",status:"delivered"})).status,400);
        assert.equal((await api(path, "staff", {event_type:"delivered"},"bad-key")).status,400);
        const inventoryBefore=(await pool.query("SELECT on_hand,reserved,unavailable FROM inventory_balances WHERE lot_id=$1",[p.lots[0]])).rows[0];
        ok(await api(path, "staff", { event_type: "in_transit" }, key));
        ok(await api(path, "staff", { event_type: "in_transit" }, key));
        assert.equal(
          (await api(path, "staff", { event_type: "delivered" }, key)).status,
          409,
        );
        ok(await api(path, "staff", { event_type: "delivered" }));
        assert.notEqual(ok(await api(`/orders/${order.order_id}`)).status,"delivered");
        assert.equal(ok(await api(path,"staff",{event_type:"in_transit"},key)).data.status,"in_transit");
        assert.equal((await api(path,"staff",{event_type:"delivered"})).status,409);
        assert.equal(ok(await api(`/orders/${order.order_id}`)).shipments.find((s:any)=>s.shipment_id===eastShipment).status,"delivered");
        const counts=await pool.query("SELECT event_type,count(*)::integer AS count FROM shipment_events WHERE shipment_id=$1 AND event_type IN ('in_transit','delivered') GROUP BY event_type ORDER BY event_type",[eastShipment]);
        assert.deepEqual(counts.rows,[{event_type:"delivered",count:1},{event_type:"in_transit",count:1}]);
        assert.deepEqual((await pool.query("SELECT on_hand,reserved,unavailable FROM inventory_balances WHERE lot_id=$1",[p.lots[0]])).rows[0],inventoryBefore);

        assert.equal(
          (await api(path, "staff", { event_type: "in_transit" })).status,
          409,
        );
        ok(
          await api(
            `/warehouse/${central}/shipments/${centralShipment}/events`,
            "staff",
            { event_type: "delivered" },
          ),
        );
        const detail = ok(await api(`/orders/${order.order_id}`));
        assert.equal(detail.status, "delivered");
        assert.equal(detail.items[0].delivered_quantity, 4);
        assert.equal(
          detail.shipments.find((s: any) => s.shipment_id === eastShipment)
            .items[0].returnable_quantity,
          3,
        );
        for (const outcome of ["restockable", "damaged"]) {
          const r = ok(
            await api("/returns", "customer", {
              items: [
                {
                  shipment_item_id: shipmentItem,
                  quantity: 1,
                  reason: "not working",
                },
              ],
            }),
            201,
          );
          const item = ok(
            await api(`/warehouse/${east}/queue`, "staff"),
          ).data.returns.find((i: any) => i.rma_code === r.rma_code);
          assert(item);
          const before = (
            await pool.query(
              "SELECT on_hand,unavailable,available FROM inventory_balances WHERE lot_id=$1",
              [p.lots[0]],
            )
          ).rows[0];
          const receive = `/warehouse/${east}/returns/${item.return_item_id}/receive`;
          ok(await api(receive, "staff", {}));
          ok(await api(receive, "staff", {}));
          const received = (
            await pool.query(
              "SELECT on_hand,unavailable,available FROM inventory_balances WHERE lot_id=$1",
              [p.lots[0]],
            )
          ).rows[0];
          assert.equal(received.on_hand, before.on_hand + 1);
          assert.equal(received.unavailable, before.unavailable + 1);
          assert.equal(received.available, before.available);
          const inspect = `/warehouse/${east}/returns/${item.return_item_id}/inspect`;
          ok(await api(inspect, "staff", { outcome }));
          ok(await api(inspect, "staff", { outcome }));
          assert.equal(
            (
              await pool.query(
                "SELECT available FROM inventory_balances WHERE lot_id=$1",
                [p.lots[0]],
              )
            ).rows[0].available,
            before.available + (outcome === "restockable" ? 1 : 0),
          );
        }
        const end = ok(await api(`/orders/${order.order_id}`));
        assert.equal(end.returns.length, 2);
        assert(end.returns.every((r: any) => r.status === "inspected"));
        const ledger = (
          await pool.query(
            "SELECT sum(on_hand_delta)::integer AS on_hand,sum(reserved_delta)::integer AS reserved,sum(unavailable_delta)::integer AS unavailable FROM stock_movements WHERE lot_id=$1",
            [p.lots[0]],
          )
        ).rows[0];
        assert.deepEqual(
          ledger,
          (
            await pool.query(
              "SELECT on_hand,reserved,unavailable FROM inventory_balances WHERE lot_id=$1",
              [p.lots[0]],
            )
          ).rows[0],
        );
      },
    );
  },
);
