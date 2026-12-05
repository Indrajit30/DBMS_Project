// Run against a new, empty test database. The fixture is isolated in a temporary schema.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";
const connectionString = process.env.WAREHOUSE_TEST_URL;
if (!connectionString)
  throw Error("Set WAREHOUSE_TEST_URL to a local test database");
const admin = new pg.Client({ connectionString });
await admin.connect();
const schema = "warehouse_test_" + randomUUID().replaceAll("-", "");
await admin.query("CREATE SCHEMA " + schema);
const url = new URL(connectionString);
url.searchParams.set("options", "-c search_path=" + schema);
process.env.DATABASE_URL = url.href;
process.env.JWT_SECRET = randomUUID();
const { pool } = await import("../src/db/pool.ts");
const { app } = await import("../src/app.ts");
const { issueAccessToken } = await import("../src/auth/token.ts");
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
try {
  await pool.query(
    readFileSync(
      new URL("../migrations/001_shared_schema.sql", import.meta.url),
      "utf8",
    ),
  );
  await pool.query(`INSERT INTO users(email,password_hash,role) VALUES ('employee','x','warehouse_employee'),('customer','x','customer');
 INSERT INTO warehouses(code,name,region,timezone) VALUES ('W','West','W','UTC'),('E','East','E','UTC');
 INSERT INTO warehouse_memberships SELECT user_id,1 FROM users WHERE role='warehouse_employee';
 INSERT INTO customers(user_id,first_name,last_name,region) SELECT user_id,'A','B','W' FROM users WHERE role='customer';
 INSERT INTO products(sku,name,category,list_price) VALUES ('A','A','A',1);
 INSERT INTO lots(product_id,lot_code,received_at) VALUES(1,'L',now());
 INSERT INTO inventory_balances(lot_id,warehouse_id,on_hand,reserved) VALUES(1,1,10,2);
 INSERT INTO orders(customer_id,request_id,destination_name,destination_line1,destination_city,destination_region,destination_postal_code,destination_country_code) VALUES(1,gen_random_uuid(),'A','1','W','W','1','US');
 INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES(1,1,2,1);
 INSERT INTO allocations(order_item_id,order_id,product_id,lot_id,warehouse_id,allocated_quantity) VALUES(1,1,1,1,1,2)`);
  const token = issueAccessToken(
    (
      await pool.query(
        "SELECT user_id FROM users WHERE role='warehouse_employee'",
      )
    ).rows[0].user_id,
    0,
  );
  async function api(path, body, status = 200) {
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/warehouse/" + path,
      {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          "Idempotency-Key": randomUUID(),
        },
        body: body && JSON.stringify(body),
      },
    );
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result.data;
  }
  const balance = async () =>
    (
      await pool.query(
        "SELECT on_hand,reserved,unavailable,available FROM inventory_balances WHERE warehouse_id=1",
      )
    ).rows[0];
  await api("2/queue", undefined, 403);
  await api("1/queue");
  assert.equal((await api("1/queue?order_id=1")).orders.length,1);
  assert.equal((await api("1/queue?order_id=999999")).orders.length,0);
  await api("1/queue?order_id=bad",undefined,400);
  await api("2/queue?order_id=1",undefined,403);
  await api("1/orders/1/pack", {});
  await pool.query("UPDATE lots SET status='quarantined' WHERE lot_id=1");
  await api("1/shipments/1/dispatch",{},409);
  await pool.query("UPDATE lots SET status='active' WHERE lot_id=1");
  // Simulate cancellation of one extra packed unit, leaving the original two reserved.
  await pool.query("UPDATE order_items SET quantity=3,cancelled_quantity=1; UPDATE allocations SET allocated_quantity=3,released_quantity=1; UPDATE shipment_items SET quantity=3");
  await api("1/shipments/1/dispatch",{},409);
  const rebuilt=await api("1/orders/1/pack",{});
  assert.equal(Number(rebuilt.shipment_id),2);
  assert.equal((await pool.query("SELECT quantity FROM shipment_items WHERE shipment_id=2")).rows[0].quantity,2);
  await Promise.all([
    api("1/shipments/2/dispatch", {}),
    api("1/shipments/2/dispatch", {}),
  ]);
  assert.deepEqual(await balance(), {
    on_hand: 8,
    reserved: 0,
    unavailable: 0,
    available: 8,
  });
  for (const [index, outcome] of ["damaged", "restockable"].entries()) {
    const id = index + 1;
    await pool.query(
      "INSERT INTO returns(order_id,request_id,rma_code) VALUES(1,gen_random_uuid(),$1)",
      ["R" + id],
    );
    await pool.query(
      "INSERT INTO return_items(return_id,order_id,shipment_item_id,requested_quantity,reason) VALUES($1,1,2,1,'test')",
      [id],
    );
    const before = await balance();
    await api("1/returns/" + id + "/inspect", { outcome }, 409);
    await Promise.all([
      api("1/returns/" + id + "/receive", {}),
      api("1/returns/" + id + "/receive", {}),
    ]);
    assert.equal((await balance()).available, before.available);
    await api("1/returns/" + id + "/inspect", { outcome });
    await api("1/returns/" + id + "/inspect", { outcome });
    assert.equal(
      (await balance()).available,
      before.available + (index === 1 ? 1 : 0),
    );
  }
  await pool.query(
    "INSERT INTO inventory_balances(lot_id,warehouse_id,on_hand,reserved) VALUES(1,2,4,1)",
  );
  await pool.query(
    "INSERT INTO warehouse_memberships SELECT user_id,2 FROM users WHERE role='warehouse_employee'",
  );
  await pool.query("UPDATE order_items SET quantity=4 WHERE order_item_id=1");
  await pool.query(
    "INSERT INTO allocations(order_item_id,order_id,product_id,lot_id,warehouse_id,allocated_quantity) VALUES(1,1,1,1,2,1)",
  );
  await api("2/orders/1/pack", {});
  const trace = await pool.query(
    "SELECT DISTINCT si.warehouse_id FROM shipment_items si JOIN allocations a USING(allocation_id,lot_id,warehouse_id) WHERE si.order_id=1",
  );
  assert.equal(trace.rowCount, 2);
  if (process.env.WAREHOUSE_WITH_CUSTOMER === "1") {
    const { cancelOrder } = await import("../src/modules/orders/service.ts");
    const customerId = (
      await pool.query("SELECT user_id FROM users WHERE role='customer'")
    ).rows[0].user_id;
    const settled = await Promise.allSettled([
      cancelOrder(
        {
          userId: customerId,
          customerId: 1,
          warehouseIds: [],
          role: "customer",
        },
        1,
        { items: [{ order_item_id: 1, quantity: 1 }] },
        randomUUID(),
      ),
      api("2/shipments/3/dispatch", {}),
    ]);
    assert.equal(settled.filter((x) => x.status === "fulfilled").length, 1);
    const final = (
      await pool.query(
        "SELECT shipped_quantity,released_quantity FROM allocations WHERE warehouse_id=2",
      )
    ).rows[0];
    assert.equal(final.shipped_quantity + final.released_quantity, 1);
    assert.equal(
      (
        await pool.query(
          "SELECT reserved FROM inventory_balances WHERE warehouse_id=2",
        )
      ).rows[0].reserved,
      0,
    );
  }
  console.log(
    "Warehouse queue, scope, pack, repeat dispatch, return receipt and inspection checks passed",
  );
} finally {
  server.close();
  await pool.end();
  await admin.query("DROP SCHEMA " + schema + " CASCADE");
  await admin.end();
}
