import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";

/** SYNTHETIC scenario for tests and local demos. Every name and number is made up. */
export async function seedScenario(
  pool: Pool | PoolClient,
  passwordHash = "!synthetic-no-login!",
) {
  const one = async (sql: string, args: unknown[] = []) =>
    Object.values((await pool.query(sql, args)).rows[0])[0] as any;
  const user = (email: string, role: string) =>
    one(
      "INSERT INTO users(email,password_hash,role) VALUES($1,$2,$3) RETURNING user_id",
      [email, passwordHash, role],
    );
  const manager = await user("manager@demo.test", "manager"),
    manager2 = await user("manager2@demo.test", "manager");
  const staff = await user("staff@demo.test", "warehouse_employee"),
    shopper = await user("customer@demo.test", "customer");
  const customer = Number(
    await one(
      "INSERT INTO customers(user_id,first_name,last_name,region) VALUES($1,'Sample','Customer','east') RETURNING customer_id",
      [shopper],
    ),
  );
  const warehouse: number[] = [];
  const existing = (
    await pool.query(
      "SELECT warehouse_id,lower(region) AS region FROM warehouses ORDER BY warehouse_id",
    )
  ).rows;
  if (existing.length === 3) {
    for (const region of ["east", "central", "west"]) {
      const w = existing.find((w) => w.region === region);
      if (!w)
        throw new Error(
          "The three demo warehouses must use east/central/west regions",
        );
      warehouse.push(Number(w.warehouse_id));
    }
  } else if (existing.length === 0) {
    for (const [code, region] of [
      ["A", "east"],
      ["B", "central"],
      ["C", "west"],
    ])
      warehouse.push(
        Number(
          await one(
            "INSERT INTO warehouses(code,name,region,timezone) VALUES($1,$2,$3,'UTC') RETURNING warehouse_id",
            [code, `Warehouse ${code}`, region],
          ),
        ),
      );
  } else
    throw new Error(
      "Expected zero or exactly three warehouses; refusing to add a parallel network",
    );
  const [A, B, C] = warehouse as [number, number, number];
  await pool.query(
    "INSERT INTO warehouse_memberships(user_id,warehouse_id) VALUES($1,$2),($1,$3)",
    [staff, A, B],
  );
  const product = async (sku: string, name: string) =>
    Number(
      await one(
        "INSERT INTO products(sku,name,category,list_price) VALUES($1,$2,$3,20) RETURNING product_id",
        [
          sku,
          name,
          name.includes("Mouse")
            ? "input"
            : name.includes("Charger")
              ? "power"
              : name.includes("Cable")
                ? "connectivity"
                : "workspace",
        ],
      ),
    );
  const lot = async (
    p: number,
    code: string,
    stock: Record<number, number>,
    age = 60,
  ) => {
    const id = Number(
      await one(
        "INSERT INTO lots(product_id,lot_code,received_at) VALUES($1,$2,now()-($3::double precision * interval '1 day')) RETURNING lot_id",
        [p, code, age],
      ),
    );
    for (const [w, n] of Object.entries(stock)) {
      await pool.query(
        "INSERT INTO inventory_balances(lot_id,warehouse_id,on_hand) VALUES($1,$2,$3)",
        [id, w, n],
      );
      if (n > 0)
        await pool.query(
          "INSERT INTO stock_movements(lot_id,warehouse_id,event_type,on_hand_delta,reference_type,reference_id,idempotency_key,occurred_at) VALUES($1,$2,'initial_receipt',$3,'seed',$1,$4,now()-($5::double precision * interval '1 day'))",
          [id, w, n, randomUUID(), age],
        );
    }
    return id;
  };
  const order = async (
    p: number,
    qty: number,
    state: string,
    ageDays: number,
  ) => {
    const id = Number(
      await one(
        `INSERT INTO orders(customer_id,status,request_id,destination_name,destination_line1,destination_city,destination_region,destination_postal_code,destination_country_code,placed_at)
      VALUES($1,'delivered',$2,'Sample','1 Test St','Town',$3,'00000','US',now()-make_interval(secs=>$4)) RETURNING order_id`,
        [customer, randomUUID(), state, ageDays * 86400],
      ),
    );
    const item = Number(
      await one(
        "INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES($1,$2,$3,20) RETURNING order_item_id",
        [id, p, qty],
      ),
    );
    return { id, item };
  };
  /** A past order shipped from one lot, with an optional inspected return. */
  const delivered = async (
    p: number,
    lotId: number,
    w: number,
    qty: number,
    age: number,
    defect = false,
    region = "MA",
  ) => {
    const o = await order(p, qty, region, age);
    const a = Number(
      await one(
        "INSERT INTO allocations(order_item_id,order_id,product_id,lot_id,warehouse_id,allocated_quantity,shipped_quantity,status,created_at) VALUES($1,$2,$3,$4,$5,$6,$6,'shipped',now()-($7::double precision * interval '1 day')) RETURNING allocation_id",
        [o.item, o.id, p, lotId, w, qty, age],
      ),
    );
    const s = Number(
      await one(
        "INSERT INTO shipments(order_id,warehouse_id,status,shipped_at,delivered_at) VALUES($1,$2,'delivered',now()-($3::double precision * interval '1 day'),now()-($3::double precision * interval '1 day')) RETURNING shipment_id",
        [o.id, w, age],
      ),
    );
    const si = Number(
      await one(
        "INSERT INTO shipment_items(shipment_id,order_id,warehouse_id,allocation_id,lot_id,quantity) VALUES($1,$2,$3,$4,$5,$6) RETURNING shipment_item_id",
        [s, o.id, w, a, lotId, qty],
      ),
    );
    // Reconstruct a valid historical receipt/reservation/dispatch without changing present-day balances.
    await pool.query(
      "UPDATE inventory_balances SET on_hand=on_hand+$3,reserved=reserved+$3 WHERE lot_id=$1 AND warehouse_id=$2",
      [lotId, w, qty],
    );
    await pool.query(
      "UPDATE inventory_balances SET on_hand=on_hand-$3,reserved=reserved-$3 WHERE lot_id=$1 AND warehouse_id=$2",
      [lotId, w, qty],
    );
    await pool.query(
      `INSERT INTO stock_movements(lot_id,warehouse_id,event_type,on_hand_delta,reserved_delta,reference_type,reference_id,idempotency_key,occurred_at) VALUES
      ($1,$2,'scenario_replenishment',$3,0,'shipment',$4,$5,now()-($6::double precision * interval '1 day')-interval '1 hour'),
      ($1,$2,'scenario_reserved',0,$3,'shipment',$4,$7,now()-($6::double precision * interval '1 day')),
      ($1,$2,'scenario_dispatched',-$3,-$3,'shipment',$4,$8,now()-($6::double precision * interval '1 day'))`,
      [lotId, w, qty, s, randomUUID(), age, randomUUID(), randomUUID()],
    );
    await pool.query(
      "INSERT INTO shipment_events(shipment_id,event_type,occurred_at,details) VALUES($1,'delivered',now()-($2::double precision * interval '1 day'),'{\"simulated\":true,\"source\":\"demo scenario\"}')",
      [s, age],
    );
    if (!defect) return;
    const r = Number(
      await one(
        "INSERT INTO returns(order_id,request_id,rma_code,status,created_at,received_at) VALUES($1,$2,$3,'inspected',now()-($4::double precision * interval '1 day'),now()-($4::double precision * interval '1 day')) RETURNING return_id",
        [o.id, randomUUID(), randomUUID(), age - 10],
      ),
    );
    const ri = Number(
      await one(
        "INSERT INTO return_items(return_id,order_id,shipment_item_id,requested_quantity,received_quantity,reason,disposition) VALUES($1,$2,$3,$4,$4,'defective','damage') RETURNING return_item_id",
        [r, o.id, si, qty],
      ),
    );
    await pool.query(
      "INSERT INTO return_inspections(return_item_id,request_id,inspector_user_id,outcome,inspected_at) VALUES($1,$2,$3,'damaged',now()-($4::double precision * interval '1 day')+interval '1 hour')",
      [ri, randomUUID(), staff, age - 10],
    );
    await pool.query(
      "UPDATE inventory_balances SET on_hand=on_hand+$3,unavailable=unavailable+$3 WHERE lot_id=$1 AND warehouse_id=$2",
      [lotId, w, qty],
    );
    await pool.query(
      "UPDATE inventory_balances SET on_hand=on_hand-$3,unavailable=unavailable-$3 WHERE lot_id=$1 AND warehouse_id=$2",
      [lotId, w, qty],
    );
    await pool.query(
      `INSERT INTO stock_movements(lot_id,warehouse_id,event_type,on_hand_delta,unavailable_delta,reference_type,reference_id,idempotency_key,occurred_at) VALUES
      ($1,$2,'scenario_return_received',$3,$3,'return_item',$4,$5,now()-($6::double precision * interval '1 day')),
      ($1,$2,'scenario_damaged_disposal',-$3,-$3,'return_item',$4,$7,now()-($6::double precision * interval '1 day')+interval '2 hours')`,
      [lotId, w, qty, ri, randomUUID(), age - 10, randomUUID()],
    );
  };

  const mouse = await product("DEMO-MOUSE", "Wireless Mouse"),
    charger = await product("DEMO-CHARGER", "Travel Charger");
  const cable = await product("DEMO-CABLE", "USB-C Cable"),
    light = await product("DEMO-LIGHT", "Monitor Light");
  const mouseLot = await lot(mouse, "M-101", { [A]: 120 });
  const mouseB = await lot(mouse, "M-102", { [B]: 12 }),
    mouseC = await lot(mouse, "M-103", { [C]: 45 });
  const b17 = await lot(charger, "B17", { [A]: 40, [B]: 18 }, 220),
    b16 = await lot(charger, "B16", { [A]: 30 }, 210);
  const c1 = await lot(cable, "C1", { [A]: 10 }, 220),
    c2 = await lot(cable, "C2", { [A]: 10 }, 200);
  const lightLot = await lot(light, "L1", { [C]: 34 }, 210);
  // Demand per day: 2 east, 6 central, 3 west, over the last 28 days.
  for (let d = 0; d < 28; d++) {
    await delivered(mouse, mouseLot, A, 2, d + 0.5, false, "MA");
    for (let i = 0; i < 3; i++)
      await delivered(mouse, mouseB, B, 2, d + 0.5, false, "IL");
    await delivered(mouse, mouseC, C, 3, d + 0.5, false, "WA");
  }
  for (let i = 0; i < 40; i++) await delivered(charger, b17, A, 2, 100, i < 6); // 12 of 80
  for (let i = 0; i < 200; i++) await delivered(charger, b16, A, 2, 100, i < 4); // 8 of 400
  for (let i = 0; i < 22; i++) await delivered(cable, c1, A, 1, 100, i < 3); // too few units
  for (let i = 0; i < 100; i++) await delivered(cable, c2, A, 1, 100);
  await delivered(light, lightLot, C, 1, 120);
  const split = await product("DEMO-SPLIT-MOUSE", "Arc Wireless Mouse");
  await pool.query("UPDATE products SET list_price=39 WHERE product_id=$1", [
    split,
  ]);
  await lot(split, "ARC-EAST", { [A]: 3 });
  await lot(split, "ARC-CENTRAL", { [B]: 2 });
  return {
    manager,
    manager2,
    staff,
    shopper,
    customer,
    A,
    B,
    C,
    mouse,
    charger,
    cable,
    light,
    split,
    mouseLot,
    b17,
    b16,
    c1,
  };
}
