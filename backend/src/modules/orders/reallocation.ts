import type { PoolClient } from "pg";
import { ApiError } from "../../shared/errors.js";
import { planAllocation, type Balance } from "./allocation.js";
const conflict = (message: string) => new ApiError(409, "CONFLICT", message);

/** Caller owns one transaction. Move only unshipped reservations; preserve the original customer obligation. */
export async function reallocate(
  db: PoolClient,
  allocationId: number,
  actor: string,
  key: string,
) {
  const lookup = (
    await db.query("SELECT order_id FROM allocations WHERE allocation_id=$1", [
      allocationId,
    ])
  ).rows[0];
  if (!lookup) throw new ApiError(404, "NOT_FOUND", "Allocation not found");
  await db.query("SELECT order_id FROM orders WHERE order_id=$1 FOR UPDATE", [
    lookup.order_id,
  ]);
  const a = (
    await db.query(
      "SELECT * FROM allocations WHERE allocation_id=$1 FOR UPDATE",
      [allocationId],
    )
  ).rows[0];
  const quantity =
    a.allocated_quantity - a.shipped_quantity - a.released_quantity;
  if (!quantity) return;
  await db.query(
    "SELECT product_id FROM products WHERE product_id=$1 FOR SHARE",
    [a.product_id],
  );
  const warehouses = (
    await db.query(
      "SELECT warehouse_id FROM warehouses WHERE is_active ORDER BY warehouse_id FOR SHARE",
    )
  ).rows;
  const lots = (
    await db.query(
      "SELECT lot_id,status,expires_on<CURRENT_DATE AS expired,product_id FROM lots WHERE product_id=$1 ORDER BY lot_id FOR SHARE",
      [a.product_id],
    )
  ).rows;
  const source = lots.find((l) => String(l.lot_id) === String(a.lot_id));
  if (!source || source.status !== "quarantined")
    throw conflict("Only quarantined unshipped stock can be reallocated");
  const eligible = lots
    .filter((l) => l.status === "active" && !l.expired)
    .map((l) => l.lot_id);
  const stock = await db.query<Balance>(
    `SELECT b.lot_id::float8 AS lot_id,b.warehouse_id::float8 AS warehouse_id,l.product_id::float8 AS product_id,b.available,l.received_at FROM inventory_balances b JOIN lots l USING(lot_id) WHERE b.lot_id=ANY($1::bigint[]) AND (b.warehouse_id=ANY($2::bigint[]) OR (b.lot_id=$3 AND b.warehouse_id=$4)) ORDER BY b.warehouse_id,b.lot_id FOR UPDATE OF b`,
    [
      [...eligible, a.lot_id],
      warehouses.map((w) => w.warehouse_id),
      a.lot_id,
      a.warehouse_id,
    ],
  );
  let plan;
  try {
    plan = planAllocation(
      [{ product_id: Number(a.product_id), quantity }],
      stock.rows.filter(
        (b) =>
          eligible.some((id) => Number(id) === b.lot_id) &&
          warehouses.some((w) => Number(w.warehouse_id) === b.warehouse_id),
      ),
    );
  } catch {
    throw conflict(
      "Not enough eligible replacement stock; all reallocation changes were rolled back",
    );
  }
  // Original inventory stays physically present, but freed quarantined units go on hold immediately.
  const released = await db.query(
    "UPDATE inventory_balances SET reserved=reserved-$3,unavailable=unavailable+$3,updated_at=now() WHERE lot_id=$1 AND warehouse_id=$2 AND reserved>=$3",
    [a.lot_id, a.warehouse_id, quantity],
  );
  if (!released.rowCount) throw conflict("Original reservation changed");
  await db.query(
    "UPDATE allocations SET released_quantity=released_quantity+$2,status=CASE WHEN shipped_quantity=0 THEN 'released' ELSE 'shipped' END,updated_at=now() WHERE allocation_id=$1",
    [allocationId, quantity],
  );
  await db.query(
    `INSERT INTO stock_movements(lot_id,warehouse_id,reserved_delta,event_type,reference_type,reference_id,actor_user_id,idempotency_key) VALUES($1,$2,$3,'order_reallocated','order',$4,$5,$6)`,
    [
      a.lot_id,
      a.warehouse_id,
      -quantity,
      a.order_id,
      actor,
      `reallocation:release:${allocationId}`,
    ],
  );
  await db.query(
    `INSERT INTO stock_movements(lot_id,warehouse_id,unavailable_delta,event_type,reference_type,reference_id,actor_user_id,idempotency_key) VALUES($1,$2,$3,'quarantine_hold','lot_quarantine',$1,$4,$5)`,
    [
      a.lot_id,
      a.warehouse_id,
      quantity,
      actor,
      `reallocation:hold:${allocationId}`,
    ],
  );
  for (const line of plan) {
    const reserved = await db.query(
      "UPDATE inventory_balances SET reserved=reserved+$3,updated_at=now() WHERE lot_id=$1 AND warehouse_id=$2 AND available>=$3",
      [line.lot_id, line.warehouse_id, line.quantity],
    );
    if (!reserved.rowCount) throw conflict("Replacement availability changed");
    const next = (
      await db.query(
        "INSERT INTO allocations(order_item_id,order_id,product_id,lot_id,warehouse_id,allocated_quantity) VALUES($1,$2,$3,$4,$5,$6) RETURNING allocation_id",
        [
          a.order_item_id,
          a.order_id,
          a.product_id,
          line.lot_id,
          line.warehouse_id,
          line.quantity,
        ],
      )
    ).rows[0];
    await db.query(
      `INSERT INTO stock_movements(lot_id,warehouse_id,reserved_delta,event_type,reference_type,reference_id,actor_user_id,idempotency_key) VALUES($1,$2,$3,'order_reallocated','order',$4,$5,$6)`,
      [
        line.lot_id,
        line.warehouse_id,
        line.quantity,
        a.order_id,
        actor,
        `reallocation:reserve:${next.allocation_id}`,
      ],
    );
  }
  const canceled = await db.query(
    `UPDATE shipments s SET status='cancelled' WHERE s.order_id=$1 AND s.status IN ('pending','packed') AND EXISTS(SELECT 1 FROM shipment_items si WHERE si.shipment_id=s.shipment_id AND si.allocation_id=$2) RETURNING shipment_id`,
    [a.order_id, allocationId],
  );
  for (const row of canceled.rows)
    await db.query(
      "INSERT INTO shipment_events(shipment_id,event_type,occurred_at,details) VALUES($1,'reservation_changed',now(),$2::jsonb)",
      [
        row.shipment_id,
        JSON.stringify({
          reason: "quarantined stock reallocated",
          simulated: true,
        }),
      ],
    );
  await db.query(
    "INSERT INTO audit_log(actor_user_id,entity_type,entity_id,action,request_id,after_data) VALUES($1,'order',$2,'reservation_reallocated',$3,$4::jsonb)",
    [
      actor,
      a.order_id,
      key,
      JSON.stringify({
        allocation_id: allocationId,
        quantity,
        replacements: plan,
      }),
    ],
  );
}
