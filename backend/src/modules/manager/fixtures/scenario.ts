import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

/** SYNTHETIC scenario for tests and local demos. Every name and number is made up. */
export async function seedScenario(pool: Pool, passwordHash = "!synthetic-no-login!") {
  const one = async (sql: string, args: unknown[] = []) => Object.values((await pool.query(sql, args)).rows[0])[0] as any;
  const user = (email: string, role: string) => one("INSERT INTO users(email,password_hash,role) VALUES($1,$2,$3) RETURNING user_id", [email, passwordHash, role]);
  const manager = await user("manager@demo.test", "manager"), manager2 = await user("manager2@demo.test", "manager");
  const staff = await user("staff@demo.test", "warehouse_employee"), shopper = await user("customer@demo.test", "customer");
  const customer = Number(await one("INSERT INTO customers(user_id,first_name,last_name,region) VALUES($1,'Sample','Customer','east') RETURNING customer_id", [shopper]));
  const warehouse: number[] = [];
  for (const [code, region] of [["A", "east"], ["B", "central"], ["C", "west"]]) warehouse.push(Number(await one("INSERT INTO warehouses(code,name,region,timezone) VALUES($1,$2,$3,'UTC') RETURNING warehouse_id", [code, `Warehouse ${code}`, region])));
  const [A, B, C] = warehouse as [number, number, number];
  await pool.query("INSERT INTO warehouse_memberships(user_id,warehouse_id) VALUES($1,$2),($1,$3)", [staff, A, B]);
  const product = async (sku: string, name: string) => Number(await one("INSERT INTO products(sku,name,category,list_price) VALUES($1,$2,'accessories',20) RETURNING product_id", [sku, name]));
  const lot = async (p: number, code: string, stock: Record<number, number>, age = 60) => {
    const id = Number(await one("INSERT INTO lots(product_id,lot_code,received_at) VALUES($1,$2,now()-make_interval(days=>$3)) RETURNING lot_id", [p, code, age]));
    for (const [w, n] of Object.entries(stock)) {
      await pool.query("INSERT INTO inventory_balances(lot_id,warehouse_id,on_hand) VALUES($1,$2,$3)", [id, w, n]);
      if (n > 0) await pool.query("INSERT INTO stock_movements(lot_id,warehouse_id,event_type,on_hand_delta,reference_type,reference_id,idempotency_key) VALUES($1,$2,'initial_receipt',$3,'seed',$1,$4)", [id, w, n, randomUUID()]);
    }
    return id;
  };
  const order = async (p: number, qty: number, state: string, ageDays: number) => {
    const id = Number(await one(`INSERT INTO orders(customer_id,status,request_id,destination_name,destination_line1,destination_city,destination_region,destination_postal_code,destination_country_code,placed_at)
      VALUES($1,'delivered',$2,'Sample','1 Test St','Town',$3,'00000','US',now()-make_interval(secs=>$4)) RETURNING order_id`, [customer, randomUUID(), state, ageDays * 86400]));
    const item = Number(await one("INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES($1,$2,$3,20) RETURNING order_item_id", [id, p, qty]));
    return { id, item };
  };
  /** A past order shipped from one lot, with an optional inspected return. */
  const delivered = async (p: number, lotId: number, w: number, qty: number, age: number, defect = false) => {
    const o = await order(p, qty, "MA", age);
    const a = Number(await one("INSERT INTO allocations(order_item_id,order_id,product_id,lot_id,warehouse_id,allocated_quantity,shipped_quantity,status,created_at) VALUES($1,$2,$3,$4,$5,$6,$6,'shipped',now()-make_interval(days=>$7)) RETURNING allocation_id", [o.item, o.id, p, lotId, w, qty, age]));
    const s = Number(await one("INSERT INTO shipments(order_id,warehouse_id,status,shipped_at,delivered_at) VALUES($1,$2,'delivered',now()-make_interval(days=>$3),now()-make_interval(days=>$3)) RETURNING shipment_id", [o.id, w, age]));
    const si = Number(await one("INSERT INTO shipment_items(shipment_id,order_id,warehouse_id,allocation_id,lot_id,quantity) VALUES($1,$2,$3,$4,$5,$6) RETURNING shipment_item_id", [s, o.id, w, a, lotId, qty]));
    if (!defect) return;
    const r = Number(await one("INSERT INTO returns(order_id,request_id,rma_code,status,created_at,received_at) VALUES($1,$2,$3,'inspected',now()-make_interval(days=>$4),now()-make_interval(days=>$4)) RETURNING return_id", [o.id, randomUUID(), randomUUID(), age - 10]));
    const ri = Number(await one("INSERT INTO return_items(return_id,order_id,shipment_item_id,requested_quantity,received_quantity,reason,disposition) VALUES($1,$2,$3,$4,$4,'defective','damage') RETURNING return_item_id", [r, o.id, si, qty]));
    await pool.query("INSERT INTO return_inspections(return_item_id,request_id,inspector_user_id,outcome) VALUES($1,$2,$3,'damaged')", [ri, randomUUID(), staff]);
  };

  const mouse = await product("DEMO-MOUSE", "Wireless Mouse"), charger = await product("DEMO-CHARGER", "Travel Charger");
  const cable = await product("DEMO-CABLE", "USB-C Cable"), light = await product("DEMO-LIGHT", "Monitor Light");
  const mouseLot = await lot(mouse, "M-101", { [A]: 120 });
  await lot(mouse, "M-102", { [B]: 12 }); await lot(mouse, "M-103", { [C]: 45 });
  const b17 = await lot(charger, "B17", { [A]: 40, [B]: 18 }, 220), b16 = await lot(charger, "B16", { [A]: 30 }, 210);
  const c1 = await lot(cable, "C1", { [A]: 10 }, 220), c2 = await lot(cable, "C2", { [A]: 10 }, 200);
  const lightLot = await lot(light, "L1", { [C]: 34 }, 210);
  // Demand per day: 2 east, 6 central, 3 west, over the last 28 days.
  for (let d = 0; d < 28; d++) {
    await order(mouse, 2, "MA", d + 0.5);
    for (let i = 0; i < 3; i++) await order(mouse, 2, "IL", d + 0.5);
    await order(mouse, 3, "WA", d + 0.5);
  }
  for (let i = 0; i < 40; i++) await delivered(charger, b17, A, 2, 100, i < 6); // 12 of 80
  for (let i = 0; i < 200; i++) await delivered(charger, b16, A, 2, 100, i < 4); // 8 of 400
  for (let i = 0; i < 22; i++) await delivered(cable, c1, A, 1, 100, i < 3); // too few units
  for (let i = 0; i < 100; i++) await delivered(cable, c2, A, 1, 100);
  await delivered(light, lightLot, C, 1, 120);
  return { manager, manager2, staff, shopper, customer, A, B, C, mouse, charger, cable, light, mouseLot, b17, b16, c1 };
}
