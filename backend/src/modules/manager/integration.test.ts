import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
const url = process.env.MANAGER_TEST_DATABASE_URL;

test(
  "manager module against PostgreSQL and the real team routes",
  { skip: !url },
  async (t) => {
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    assert.equal(
      (await admin.query("SELECT current_database() AS n")).rows[0].n,
      "manager_test",
    );
    const schema = "manager_" + randomUUID().replaceAll("-", "");
    await admin.query("CREATE SCHEMA " + schema);
    const scoped = new URL(url!);
    scoped.searchParams.set("options", "-c search_path=" + schema);
    process.env.DATABASE_URL = scoped.href;
    process.env.JWT_SECRET = randomUUID();
    delete process.env.MANAGER_AS_OF;
    const { pool } = await import("../../db/pool.js");
    const { managerApp } = await import("./server.js");
    const { issueAccessToken } = await import("../../auth/token.js");
    const { seedScenario } = await import("./fixtures/scenario.js");
    const { ApiError } = await import("../../shared/errors.js");
    const { createApprovedTransfer } = await import(
      "../../transfers/service.js"
    );
    const { transaction } = await import("./support.js");
    let server: ReturnType<typeof managerApp.listen> | undefined;
    t.after(async () => {
      if (server) await new Promise<void>((r) => server!.close(() => r()));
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
    const s = await seedScenario(pool);
    server = managerApp.listen(0, "127.0.0.1");
    await new Promise<void>((r) => server!.once("listening", r));
    const port = (server!.address() as { port: number }).port;
    const tokens = {
      manager: issueAccessToken(s.manager, 0),
      manager2: issueAccessToken(s.manager2, 0),
      staff: issueAccessToken(s.staff, 0),
      customer: issueAccessToken(s.shopper, 0),
    };
    type Who = keyof typeof tokens | "nobody";
    async function api(
      path: string,
      body?: unknown,
      who: Who = "manager",
      key: string = randomUUID(),
    ) {
      const r = await fetch(`http://127.0.0.1:${port}/api/${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": key,
          ...(who === "nobody"
            ? {}
            : { authorization: `Bearer ${tokens[who]}` }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: r.status, body: (await r.json()) as any };
    }
    const ok = async (
      path: string,
      body?: unknown,
      who: Who = "manager",
      key?: string,
    ) => {
      const r = await api(path, body, who, key);
      assert(r.status < 300, `${path} → ${r.status} ${JSON.stringify(r.body)}`);
      return r.body.data ?? r.body;
    };
    const find = async (
      type: string,
      where: (a: any) => boolean = () => true,
    ) =>
      (await ok(`manager/alerts?active=true&type=${type}&limit=100`)).find(
        where,
      );
    const order = (product_id: number, quantity: number) =>
      api(
        "orders",
        {
          destination: {
            name: "S",
            line1: "1",
            city: "T",
            region: "MA",
            postal_code: "00000",
            country_code: "US",
          },
          items: [{ product_id, quantity }],
        },
        "customer",
      );
    /** Every balance must equal the sum of its movements. */
    async function reconcile() {
      const bad =
        await pool.query(`SELECT b.lot_id,b.warehouse_id,b.on_hand,b.reserved,b.unavailable FROM inventory_balances b
      LEFT JOIN stock_movements m USING(lot_id,warehouse_id) GROUP BY b.lot_id,b.warehouse_id
      HAVING b.on_hand<>COALESCE(sum(m.on_hand_delta),0) OR b.reserved<>COALESCE(sum(m.reserved_delta),0) OR b.unavailable<>COALESCE(sum(m.unavailable_delta),0)`);
      assert.deepEqual(bad.rows, []);
    }

    await t.test("only managers can use any manager route", async () => {
      const id = randomUUID();
      const calls: [string, unknown?][] = [
        ["overview"],
        ["alerts"],
        ["alerts/1"],
        ["managers"],
        ["transfers"],
        ["quality/lots"],
        ["quality/lots/1"],
        ["audit"],
        ["scan", {}],
        ...["acknowledge", "assign", "reassess", "resolve", "dismiss"].map(
          (a) => [`alerts/1/${a}`, {}] as [string, unknown],
        ),
        ["transfers/1/approve", { quantity: 1 }],
        ["transfers/1/reject", { reason: "x" }],
        ["quality/lots/1/quarantine", { reason: "x", evidence_reviewed: true }],
        ["quality/lots/1/release", { reason: "x" }],
      ];
      for (const [path, body] of calls) {
        assert.equal(
          (await api("manager/" + path, body, "nobody", id)).status,
          401,
          path,
        );
        for (const who of ["staff", "customer"] as const)
          assert.equal(
            (await api("manager/" + path, body, who, id)).status,
            403,
            `${who} ${path}`,
          );
      }
      assert.equal((await pool.query("SELECT 1 FROM alerts")).rowCount, 0);
    });

    await t.test("scan finds each risk with its evidence", async () => {
      const r = await ok("manager/scan", {});
      assert(r.opened >= 4);
      assert.equal(r.unmapped_demand_units, 0);
      const imbalance = await ok(
        `manager/alerts/${(await find("warehouse_imbalance")).alert_id}`,
      );
      const p = imbalance.evidence.proposal;
      assert.deepEqual(
        [
          p.source_warehouse_id,
          p.destination_warehouse_id,
          p.destination_need,
          p.source_surplus,
          p.quantity,
        ],
        [s.A, s.B, 84, 60, 60],
      );
      assert.deepEqual(
        imbalance.evidence.cover.map((c: any) => c.days_cover),
        [60, 2, 15],
      );
      for (const field of [
        "rule",
        "reason",
        "threshold",
        "window",
        "sample_size",
        "next_evaluation_at",
      ])
        assert(imbalance.evidence[field] !== undefined, field);
      assert.equal((await find("low_stock_risk")).warehouse_id, s.B);
      assert(
        await find(
          "slow_moving",
          (a) => a.product_id === s.light && a.warehouse_id === s.C,
        ),
      );
    });
    await t.test(
      "lot signal uses real counts and gates small samples",
      async () => {
        const lots = await ok("manager/quality/lots");
        const b17 = lots.find((l: any) => l.lot_id === s.b17),
          c1 = lots.find((l: any) => l.lot_id === s.c1);
        assert.deepEqual(
          [
            b17.defects,
            b17.delivered,
            b17.other_defects,
            b17.other_delivered,
            b17.verdict,
          ],
          [12, 80, 8, 400, "investigate"],
        );
        assert.deepEqual(
          [c1.defects, c1.delivered, c1.verdict],
          [3, 22, "low_sample"],
        );
        const alerts = await ok("manager/alerts?type=lot_quality_review");
        assert.deepEqual(
          alerts.map((a: any) => a.lot_id),
          [s.b17],
        );
      },
    );
    await t.test(
      "repeat and simultaneous scans never duplicate an alert",
      async () => {
        const before = (
          await pool.query("SELECT count(*)::int AS n FROM alerts")
        ).rows[0].n;
        const results = await Promise.all(
          Array.from({ length: 4 }, () => ok("manager/scan", {})),
        );
        assert(results.every((r) => r.opened === 0 && r.updated === before));
        assert.equal(
          (await pool.query("SELECT count(*)::int AS n FROM alerts")).rows[0].n,
          before,
        );
        await assert.rejects(
          pool.query(
            "INSERT INTO alerts(alert_type,severity,dedupe_key) SELECT alert_type,severity,dedupe_key FROM alerts LIMIT 1",
          ),
          /alerts_one_active_dedupe_key/,
        );
      },
    );
    await t.test(
      "lifecycle: acknowledge, assign, retry, key reuse, resolve only with a reason",
      async () => {
        const a = await find("low_stock_risk"),
          key = randomUUID();
        assert.equal(
          (
            await ok(
              `manager/alerts/${a.alert_id}/acknowledge`,
              { note: "on it" },
              "manager",
              key,
            )
          ).stage,
          "acknowledged",
        );
        const replay = await ok(
          `manager/alerts/${a.alert_id}/acknowledge`,
          { note: "on it" },
          "manager",
          key,
        );
        assert.equal(
          replay.history.filter((h: any) => h.action === "alert_acknowledged")
            .length,
          1,
        );
        assert.equal(
          (
            await api(
              `manager/alerts/${a.alert_id}/acknowledge`,
              { note: "different" },
              "manager",
              key,
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await ok(`manager/alerts/${a.alert_id}/assign`, {
              user_id: s.manager2,
            })
          ).owner,
          "manager2@demo.test",
        );
        assert.equal(
          (
            await api(`manager/alerts/${a.alert_id}/assign`, {
              user_id: s.staff,
            })
          ).status,
          400,
        );
        assert.equal(
          (await api(`manager/alerts/${a.alert_id}/resolve`, { note: "done" }))
            .status,
          409,
        );
        assert.equal(
          (await api(`manager/alerts/${a.alert_id}/dismiss`, {})).status,
          400,
        );
        await ok("manager/scan", {});
        const kept = await ok(`manager/alerts/${a.alert_id}`);
        assert.deepEqual(
          [kept.stage, kept.owner],
          ["acknowledged", "manager2@demo.test"],
        );
      },
    );
    await t.test(
      "dismissed alerts stay quiet, then lists page without repeats",
      async () => {
        const a = await find("slow_moving", (x) => x.product_id === s.light);
        assert.equal(
          (
            await ok(`manager/alerts/${a.alert_id}/dismiss`, {
              reason: "Seasonal item",
            })
          ).stage,
          "dismissed",
        );
        await ok("manager/scan", {});
        assert.equal(
          await find("slow_moving", (x) => x.product_id === s.light),
          undefined,
        );
        const seen: number[] = [];
        let cursor = "";
        do {
          const page = (
            await api(`manager/alerts?limit=2${cursor && "&cursor=" + cursor}`)
          ).body;
          seen.push(...page.data.map((x: any) => x.alert_id));
          cursor = page.page.next_cursor ?? "";
        } while (cursor);
        assert.equal(new Set(seen).size, seen.length);
        assert.equal(
          seen.length,
          (await pool.query("SELECT 1 FROM alerts")).rowCount,
        );
      },
    );

    await t.test(
      "approval rechecks stock that changed after the alert",
      async () => {
        const a = await find("warehouse_imbalance");
        assert.equal(
          (
            await api(`manager/transfers/${a.alert_id}/approve`, {
              quantity: 61,
            })
          ).status,
          409,
        );
        const placed = await order(s.mouse, 20); // Comes from warehouse A, so only 40 units are still spare.
        assert.equal(placed.status, 201);
        const stale = await api(`manager/transfers/${a.alert_id}/approve`, {
          quantity: 60,
        });
        assert.equal(stale.status, 409);
        assert(stale.body.error.details.proposal.quantity <= 40);
        assert.equal((await pool.query("SELECT 1 FROM transfers")).rowCount, 0);
        const items = placed.body.items ?? placed.body.data.items,
          oid = placed.body.order_id ?? placed.body.data.order_id;
        await ok(
          `orders/${oid}/cancellations`,
          { items: [{ order_item_id: items[0].order_item_id, quantity: 20 }] },
          "customer",
        );
        await reconcile();
      },
    );
    await t.test(
      "atomic approval rollback and lost-response retry reserve only once",
      async () => {
        const a = await find("warehouse_imbalance");
        await assert.rejects(
          transaction(async (db) => {
            await createApprovedTransfer(
              db,
              s.manager,
              {
                source_warehouse_id: s.A,
                destination_warehouse_id: s.B,
                items: [{ lot_id: s.mouseLot, quantity: 10 }],
              },
              randomUUID(),
            );
            throw new Error("injected failure before commit");
          }),
          /injected failure/,
        );
        assert.equal((await pool.query("SELECT 1 FROM transfers")).rowCount, 0);
        assert.equal(
          (
            await pool.query(
              "SELECT reserved FROM inventory_balances WHERE lot_id=$1 AND warehouse_id=$2",
              [s.mouseLot, s.A],
            )
          ).rows[0].reserved,
          0,
        );
        const key = randomUUID();
        await ok(
          `manager/transfers/${a.alert_id}/approve`,
          { quantity: 50, note: "keep 70" },
          "manager",
          key,
        ); // Client can lose this answer after commit.
        assert.equal(
          (
            await api(
              `manager/transfers/${a.alert_id}/approve`,
              { quantity: 5 },
              "manager2",
            )
          ).status,
          409,
        );
        const [one, two] = await Promise.all([
          ok(
            `manager/transfers/${a.alert_id}/approve`,
            { quantity: 50, note: "keep 70" },
            "manager",
            key,
          ),
          ok(
            `manager/transfers/${a.alert_id}/approve`,
            { quantity: 50, note: "keep 70" },
            "manager",
            key,
          ),
        ]);
        assert.equal(one.stage, "actioned");
        assert.equal(two.stage, "actioned");
        assert.equal(
          (
            await api(
              `manager/transfers/${a.alert_id}/approve`,
              { quantity: 49, note: "keep 70" },
              "manager",
              key,
            )
          ).status,
          409,
        );
        const moved = (
          await pool.query(
            "SELECT t.transfer_id,t.status,i.quantity FROM transfers t JOIN transfer_items i USING(transfer_id)",
          )
        ).rows;
        assert.equal(moved.length, 1);
        assert.equal(moved[0].quantity, 50);
        assert.deepEqual(
          (
            await pool.query(
              "SELECT on_hand,reserved,available FROM inventory_balances WHERE lot_id=$1 AND warehouse_id=$2",
              [s.mouseLot, s.A],
            )
          ).rows[0],
          { on_hand: 120, reserved: 50, available: 70 },
        );
        assert.equal(
          one.history.filter((h: any) => h.action === "transfer_approved")
            .length,
          1,
        );
        await reconcile();
      },
    );
    await t.test(
      "staff ship and receive it, then the alert is reassessed and resolved",
      async () => {
        const id = Number(
            (await pool.query("SELECT transfer_id FROM transfers")).rows[0]
              .transfer_id,
          ),
          item = Number(
            (await pool.query("SELECT transfer_item_id FROM transfer_items"))
              .rows[0].transfer_item_id,
          );
        await ok(`transfers/${id}/dispatch`, {}, "staff");
        await ok(
          `transfers/${id}/receive`,
          { items: [{ transfer_item_id: item, received_quantity: 50 }] },
          "staff",
        );
        const a = (await ok("manager/alerts?type=warehouse_imbalance"))[0];
        const again = await ok(`manager/alerts/${a.alert_id}/reassess`, {});
        assert.deepEqual(
          [again.stage, again.condition_active],
          ["reassessed", false],
        );
        assert.equal(
          (
            await ok(`manager/alerts/${a.alert_id}/resolve`, {
              note: "Stock arrived",
            })
          ).stage,
          "resolved",
        );
        assert.equal(
          (await api(`manager/alerts/${a.alert_id}/reassess`, {})).status,
          409,
        );
        await reconcile();
      },
    );

    await t.test(
      "quarantine blocks new sales and shipping without harming existing orders",
      async () => {
        await pool.query("UPDATE lots SET status='closed' WHERE lot_id=$1", [
          s.b16,
        ]); // Leave B17 as the only charger lot.
        const first = await order(s.charger, 6),
          second = await order(s.charger, 3);
        assert.deepEqual([first.status, second.status], [201, 201]);
        const oid = (r: any) => r.body.order_id ?? r.body.data.order_id,
          items = (r: any) => r.body.items ?? r.body.data.items;
        const shipment = await ok(
          `warehouse/${s.A}/orders/${oid(first)}/pack`,
          {},
          "staff",
        );
        assert.equal(
          (
            await api(`manager/quality/lots/${s.b17}/quarantine`, {
              reason: "x",
            })
          ).status,
          400,
        );
        const key = randomUUID(),
          body = {
            reason: "Inspected returns failed",
            evidence_reviewed: true,
          };
        const q = await ok(
          `manager/quality/lots/${s.b17}/quarantine`,
          body,
          "manager",
          key,
        );
        await ok(
          `manager/quality/lots/${s.b17}/quarantine`,
          body,
          "manager",
          key,
        );
        assert.equal(q.signal.lot_status, "quarantined");
        assert.equal(q.case.status, "contained");
        assert.deepEqual(
          q.balances.map((b: any) => [
            b.on_hand,
            b.reserved,
            b.unavailable,
            b.available,
          ]),
          [
            [40, 9, 31, 0],
            [18, 0, 18, 0],
          ],
        );
        assert.deepEqual(
          q.open_allocations.map((x: any) => x.units),
          [6, 3],
        );
        assert.equal(q.shipped_total, 40);
        assert.equal(
          (
            await pool.query(
              "SELECT count(*)::int AS n FROM recalls WHERE lot_id=$1",
              [s.b17],
            )
          ).rows[0].n,
          1,
        );
        assert.equal((await order(s.charger, 1)).status, 409);
        assert.equal(
          (
            await api(
              `warehouse/${s.A}/shipments/${shipment.shipment_id}/dispatch`,
              {},
              "staff",
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await api("transfers", {
              source_warehouse_id: s.A,
              destination_warehouse_id: s.B,
              items: [{ lot_id: s.b17, quantity: 1 }],
            })
          ).status,
          409,
        );
        await ok(
          `orders/${oid(second)}/cancellations`,
          {
            items: [
              { order_item_id: items(second)[0].order_item_id, quantity: 3 },
            ],
          },
          "customer",
        );
        assert.equal((await order(s.charger, 1)).status, 409);
        await ok("manager/scan", {}); // Moves the 3 freed units on hold.
        const after = (await ok(`manager/quality/lots/${s.b17}`)).balances[0];
        assert.deepEqual(
          [after.reserved, after.unavailable, after.available],
          [6, 34, 0],
        );
        assert.equal((await find("lot_quality_review")).stage, "actioned");
        await reconcile();
      },
    );
    await t.test("release returns only what the quarantine held", async () => {
      const r = await ok(`manager/quality/lots/${s.b17}/release`, {
        reason: "Cleared",
      });
      assert.deepEqual(
        r.balances.map((b: any) => [b.reserved, b.unavailable, b.available]),
        [
          [6, 0, 34],
          [0, 0, 18],
        ],
      );
      assert.equal((await order(s.charger, 1)).status, 201);
      assert.equal(
        (
          await api(`manager/quality/lots/${s.b17}/release`, {
            reason: "again",
          })
        ).status,
        409,
      );
      await reconcile();
    });
    await t.test(
      "quarantine racing with orders, cancellations and dispatch keeps stock correct",
      async () => {
        for (let round = 0; round < 5; round++) {
          const open = await order(s.charger, 1);
          assert.equal(open.status, 201);
          const oid = open.body.order_id ?? open.body.data.order_id,
            item = (open.body.items ?? open.body.data.items)[0].order_item_id;
          const other = await order(s.charger, 1),
            otherId = other.body.order_id ?? other.body.data.order_id;
          const ship = await ok(
            `warehouse/${s.A}/orders/${otherId}/pack`,
            {},
            "staff",
          );
          const results = await Promise.all([
            ...Array.from({ length: 5 }, () => order(s.charger, 1)),
            api(`manager/quality/lots/${s.b17}/quarantine`, {
              reason: "race",
              evidence_reviewed: true,
            }),
            api(
              `orders/${oid}/cancellations`,
              { items: [{ order_item_id: item, quantity: 1 }] },
              "customer",
            ),
            api(
              `warehouse/${s.A}/shipments/${ship.shipment_id}/dispatch`,
              {},
              "staff",
            ),
          ]);
          assert.equal(
            results[5]!.status,
            200,
            JSON.stringify(results[5]!.body),
          );
          assert(
            results.every((r) => [200, 201, 409].includes(r.status)),
            JSON.stringify(results.map((r) => r.status)),
          );
          assert.equal((await order(s.charger, 1)).status, 409);
          await reconcile();
          await ok(`manager/quality/lots/${s.b17}/release`, {
            reason: "next round",
          });
        }
      },
    );
    await t.test(
      "two managers rejecting at once: one wins, with a reason on record",
      async () => {
        await pool.query(
          "UPDATE inventory_balances SET on_hand=on_hand-50 WHERE warehouse_id=$1 AND lot_id=$2",
          [s.B, s.mouseLot],
        );
        await pool.query(
          "INSERT INTO stock_movements(lot_id,warehouse_id,event_type,on_hand_delta,reference_type,reference_id,idempotency_key) VALUES($1,$2,'test_adjustment',-50,'test',1,'test-adjust')",
          [s.mouseLot, s.B],
        );
        await ok("manager/scan", {});
        const a = await find("warehouse_imbalance");
        const both = await Promise.all([
          api(`manager/transfers/${a.alert_id}/reject`, {
            reason: "Truck is full",
          }),
          api(
            `manager/transfers/${a.alert_id}/reject`,
            { reason: "Truck is full" },
            "manager2",
          ),
        ]);
        assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
        assert.equal(
          (await ok(`manager/alerts/${a.alert_id}`)).stage,
          "dismissed",
        );
        const trail = (await api("manager/audit?limit=100")).body.data.map(
          (x: any) => x.action,
        );
        for (const action of [
          "transfer_approved",
          "transfer_rejected",
          "lot_quarantined",
          "lot_released",
          "alert_resolved",
          "alert_dismissed",
        ])
          assert(trail.includes(action), action);
      },
    );
    async function newStock(amountA: number, amountB: number) {
      const product = Number(
          (
            await pool.query(
              "INSERT INTO products(sku,name,category,list_price) VALUES($1,'Joint stock','accessories',20) RETURNING product_id",
              [randomUUID()],
            )
          ).rows[0].product_id,
        ),
        lots: number[] = [];
      for (const [warehouse, qty] of [
        [s.A, amountA],
        [s.B, amountB],
      ]) {
        const lot = Number(
          (
            await pool.query(
              "INSERT INTO lots(product_id,lot_code,received_at) VALUES($1,$2,now()) RETURNING lot_id",
              [product, randomUUID()],
            )
          ).rows[0].lot_id,
        );
        lots.push(lot);
        await pool.query(
          "INSERT INTO inventory_balances(lot_id,warehouse_id,on_hand) VALUES($1,$2,$3)",
          [lot, warehouse, qty],
        );
        if (qty)
          await pool.query(
            "INSERT INTO stock_movements(lot_id,warehouse_id,event_type,on_hand_delta,reference_type,reference_id,idempotency_key) VALUES($1,$2,'test_receipt',$3,'test',0,$4)",
            [lot, warehouse, qty, randomUUID()],
          );
      }
      return { product, first: lots[0]!, second: lots[1]! };
    }
    await t.test(
      "quarantine cancels only undispatched transfers and reallocation preserves the customer order",
      async () => {
        const stock = await newStock(6, 5),
          placed = await order(stock.product, 5);
        assert.equal(placed.status, 201);
        const oid = placed.body.order_id,
          item = placed.body.items[0].order_item_id;
        const pack = await ok(
          `warehouse/${s.A}/orders/${oid}/pack`,
          {},
          "staff",
        );
        const transfer = await ok("transfers", {
          source_warehouse_id: s.A,
          destination_warehouse_id: s.B,
          items: [{ lot_id: stock.first, quantity: 1 }],
        });
        await ok(`manager/quality/lots/${stock.first}/quarantine`, {
          reason: "investigate",
          evidence_reviewed: true,
        });
        assert.equal(
          (
            await pool.query(
              "SELECT status FROM transfers WHERE transfer_id=$1",
              [transfer.operation_id],
            )
          ).rows[0].status,
          "cancelled",
        );
        assert.equal(
          (
            await pool.query(
              "SELECT reserved FROM inventory_balances WHERE lot_id=$1",
              [stock.first],
            )
          ).rows[0].reserved,
          5,
        );
        const key = randomUUID();
        await ok(
          `manager/quality/lots/${stock.first}/reallocate`,
          { reason: "Protect promised order" },
          "manager",
          key,
        );
        await ok(
          `manager/quality/lots/${stock.first}/reallocate`,
          { reason: "Protect promised order" },
          "manager",
          key,
        );
        assert.equal(
          (
            await api(
              `manager/quality/lots/${stock.first}/reallocate`,
              { reason: "different" },
              "manager",
              key,
            )
          ).status,
          409,
        );
        const detail = await ok(`orders/${oid}`, undefined, "customer");
        assert.deepEqual(
          [
            detail.items[0].quantity,
            detail.items[0].cancelled_quantity,
            detail.items[0].reserved_quantity,
          ],
          [5, 0, 5],
        );
        assert(
          detail.allocations.some(
            (a: any) => a.lot_id === stock.second && a.allocated_quantity === 5,
          ),
        );
        assert.equal(
          (
            await pool.query(
              "SELECT status FROM shipments WHERE shipment_id=$1",
              [pack.shipment_id],
            )
          ).rows[0].status,
          "cancelled",
        );
        assert.deepEqual(
          (
            await pool.query(
              "SELECT on_hand,reserved,unavailable,available FROM inventory_balances WHERE lot_id=$1",
              [stock.first],
            )
          ).rows[0],
          { on_hand: 6, reserved: 0, unavailable: 6, available: 0 },
        );
        const next = await ok(
          `warehouse/${s.B}/orders/${oid}/pack`,
          {},
          "staff",
        );
        await ok(
          `warehouse/${s.B}/shipments/${next.shipment_id}/dispatch`,
          {},
          "staff",
        );
        await ok(
          `warehouse/${s.B}/shipments/${next.shipment_id}/events`,
          { event_type: "delivered" },
          "staff",
        );
        assert.equal(
          (await ok(`orders/${oid}`, undefined, "customer")).items[0]
            .delivered_quantity,
          5,
        );
        await reconcile();
      },
    );
    await t.test(
      "reallocation shortage rolls back every reservation",
      async () => {
        const stock = await newStock(4, 1),
          placed = await order(stock.product, 3);
        assert.equal(placed.status, 201);
        await ok(`manager/quality/lots/${stock.first}/quarantine`, {
          reason: "hold",
          evidence_reviewed: true,
        });
        assert.equal(
          (
            await api(`manager/quality/lots/${stock.first}/reallocate`, {
              reason: "replace",
            })
          ).status,
          409,
        );
        const rows = (
          await pool.query(
            "SELECT lot_id::float8 AS lot_id,reserved,unavailable FROM inventory_balances WHERE lot_id=ANY($1::bigint[]) ORDER BY lot_id",
            [[stock.first, stock.second]],
          )
        ).rows;
        assert.deepEqual(rows, [
          { lot_id: stock.first, reserved: 3, unavailable: 1 },
          { lot_id: stock.second, reserved: 0, unavailable: 0 },
        ]);
        await reconcile();
      },
    );
    await t.test(
      "in-transit quarantined stock is received unavailable and can be released by its own hold ledger",
      async () => {
        const stock = await newStock(10, 0),
          t = await ok("transfers", {
            source_warehouse_id: s.A,
            destination_warehouse_id: s.B,
            items: [{ lot_id: stock.first, quantity: 3 }],
          });
        await ok(`transfers/${t.operation_id}/dispatch`, {}, "staff");
        await ok(`manager/quality/lots/${stock.first}/quarantine`, {
          reason: "hold during transit",
          evidence_reviewed: true,
        });
        const key = randomUUID(),
          body = {
            items: [
              {
                transfer_item_id: t.items[0].transfer_item_id,
                received_quantity: 2,
              },
            ],
          };
        await ok(`transfers/${t.operation_id}/receive`, body, "staff", key);
        await ok(`transfers/${t.operation_id}/receive`, body, "staff", key);
        assert.deepEqual(
          (
            await pool.query(
              "SELECT on_hand,unavailable,available FROM inventory_balances WHERE lot_id=$1 AND warehouse_id=$2",
              [stock.first, s.B],
            )
          ).rows[0],
          { on_hand: 2, unavailable: 2, available: 0 },
        );
        await ok(`manager/quality/lots/${stock.first}/release`, {
          reason: "cleared",
        });
        assert.equal(
          (
            await pool.query(
              "SELECT available FROM inventory_balances WHERE lot_id=$1 AND warehouse_id=$2",
              [stock.first, s.B],
            )
          ).rows[0].available,
          2,
        );
        await ok(
          `transfers/${t.operation_id}/receive`,
          {
            items: [
              {
                transfer_item_id: t.items[0].transfer_item_id,
                received_quantity: 1,
              },
            ],
          },
          "staff",
        );
        await reconcile();
      },
    );
  },
);
