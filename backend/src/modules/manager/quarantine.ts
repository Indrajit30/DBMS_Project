import { reallocate } from "../orders/reallocation.js";
import { cancelApprovedTransfer } from "../../transfers/service.js";
import type { PoolClient } from "pg";
import { pool } from "../../db/pool.js";
import type { AuthenticatedUser } from "../../shared/types.js";
import { history, lockAlert, moveAlert } from "./alerts.js";
import { DEFECT, LATEST_INSPECTION, readLotSignals } from "./lots.js";
import { canMove } from "./rules.js";
import { RULES } from "./settings.js";
import {
  audit,
  conflict,
  notFound,
  once,
  Restart,
  transaction,
} from "./support.js";

const OPEN_TRANSFER = "t.status IN ('approved','picking')";
const affected = async (db: PoolClient, lot: number) => ({
  orders: (
    await db.query(
      "SELECT DISTINCT order_id::float8 AS id FROM allocations WHERE lot_id=$1 AND allocated_quantity>shipped_quantity+released_quantity ORDER BY 1",
      [lot],
    )
  ).rows.map((r) => r.id as number),
  transfers: (
    await db.query(
      `SELECT DISTINCT t.transfer_id::float8 AS id FROM transfers t JOIN transfer_items i USING(transfer_id) WHERE i.lot_id=$1 AND ${OPEN_TRANSFER} ORDER BY 1`,
      [lot],
    )
  ).rows.map((r) => r.id as number),
});

/**
 * Lock order: orders, transfers, lot, balances (by warehouse). Dispatch takes order then lot, placement takes
 * lot then balances, and transfer dispatch takes transfer then lot, so no one waits in a circle.
 * If a new order or transfer commits before we hold the lot, start again.
 */
async function lockLot(db: PoolClient, lotId: number) {
  const first = await affected(db, lotId);
  await db.query(
    "SELECT 1 FROM orders WHERE order_id=ANY($1::bigint[]) ORDER BY order_id FOR UPDATE",
    [first.orders],
  );
  await db.query(
    "SELECT 1 FROM transfers WHERE transfer_id=ANY($1::bigint[]) ORDER BY transfer_id FOR UPDATE",
    [first.transfers],
  );
  const lot = (
    await db.query(
      "SELECT lot_id::float8 AS lot_id,status,product_id::float8 AS product_id FROM lots WHERE lot_id=$1 FOR UPDATE",
      [lotId],
    )
  ).rows[0];
  if (!lot) throw notFound("Lot");
  const now = await affected(db, lotId);
  if (
    now.orders.some((o) => !first.orders.includes(o)) ||
    now.transfers.some((t) => !first.transfers.includes(t))
  )
    throw new Restart();
  const balances = (
    await db.query(
      "SELECT warehouse_id::float8 AS warehouse_id,reserved,unavailable,available FROM inventory_balances WHERE lot_id=$1 ORDER BY warehouse_id FOR UPDATE",
      [lotId],
    )
  ).rows;
  return { lot, balances, ...now };
}
async function changeHold(
  db: PoolClient,
  lotId: number,
  warehouseId: number,
  delta: number,
  event: string,
  actor: string,
  key: string,
) {
  const changed = await db.query(
    "UPDATE inventory_balances SET unavailable=unavailable+$3,updated_at=now() WHERE lot_id=$1 AND warehouse_id=$2 AND unavailable+$3>=0 AND available>=$3",
    [lotId, warehouseId, delta],
  );
  if (!changed.rowCount)
    throw conflict("The held quantity no longer matches the stock record");
  await db.query(
    `INSERT INTO stock_movements(lot_id,warehouse_id,event_type,unavailable_delta,reference_type,reference_id,actor_user_id,idempotency_key)
     VALUES ($1,$2,$3,$4,'lot_quarantine',$1,$5,$6)`,
    [
      lotId,
      warehouseId,
      event,
      delta,
      actor,
      `manager:${event}:${key}:${lotId}:${warehouseId}`,
    ],
  );
}
async function holdFreeUnits(
  db: PoolClient,
  lotId: number,
  balances: { warehouse_id: number; available: number }[],
  actor: string,
  key: string,
) {
  let held = 0;
  for (const b of balances)
    if (b.available > 0) {
      await changeHold(
        db,
        lotId,
        b.warehouse_id,
        b.available,
        "quarantine_hold",
        actor,
        key,
      );
      held += b.available;
    }
  return held;
}

/** Free units go on hold. Reserved units stay with their orders, and the lot status blocks their dispatch. */
export async function quarantineLot(
  auth: AuthenticatedUser,
  lotId: number,
  reason: string,
  key: string,
) {
  await transaction((db) =>
    once(
      db,
      auth.userId,
      key,
      "quarantine",
      lotId,
      reason,
      async (fingerprint) => {
        const { lot, balances, orders, transfers } = await lockLot(db, lotId);
        if (lot.status !== "active")
          throw conflict(`This lot is already ${lot.status}`);
        let held = await holdFreeUnits(db, lotId, balances, auth.userId, key);
        let reserved = balances.reduce((n, b) => n + b.reserved, 0);
        await db.query("UPDATE lots SET status='quarantined' WHERE lot_id=$1", [
          lotId,
        ]);
        for (const id of transfers)
          await cancelApprovedTransfer(
            db,
            id,
            auth.userId,
            key,
            "Lot quarantined: " + reason,
          );
        const now = (
          await db.query(
            "SELECT COALESCE(sum(reserved),0)::int AS reserved,COALESCE(sum(unavailable),0)::int AS unavailable FROM inventory_balances WHERE lot_id=$1",
            [lotId],
          )
        ).rows[0];
        reserved = now.reserved;
        held =
          now.unavailable - balances.reduce((n, b) => n + b.unavailable, 0);
        const code = `Q-${lotId}-${key.slice(0, 8)}`;
        await db.query(
          "INSERT INTO recalls(lot_id,case_code,status,reason,opened_by) VALUES ($1,$2,'contained',$3,$4)",
          [lotId, code, reason, auth.userId],
        );
        const detail = {
          reason,
          case_code: code,
          held_units: held,
          reserved_units: reserved,
          affected_orders: orders,
          affected_transfers: transfers,
        };
        await audit(
          db,
          auth.userId,
          "lot",
          lotId,
          "lot_quarantined",
          key,
          { ...detail, fingerprint },
          { status: lot.status },
        );
        for (const row of (
          await db.query(
            "SELECT alert_id::float8 AS id FROM alerts WHERE dedupe_key=$1 AND status IN ('open','acknowledged')",
            [`manager:lot_quality_review:l${lotId}`],
          )
        ).rows) {
          const alert = await lockAlert(db, row.id);
          if (!canMove(alert.stage, "actioned")) continue;
          await moveAlert(db, alert, "actioned");
          await audit(
            db,
            auth.userId,
            "alert",
            row.id,
            "lot_quarantined",
            key,
            detail,
            { stage: alert.stage },
          );
        }
      },
    ),
  );
  return readLot(lotId);
}

/** Returns only the units this module put on hold. Units held by inspection stay held. */
export async function releaseLot(
  auth: AuthenticatedUser,
  lotId: number,
  reason: string,
  key: string,
) {
  await transaction((db) =>
    once(
      db,
      auth.userId,
      key,
      "release",
      lotId,
      reason,
      async (fingerprint) => {
        const { lot, balances } = await lockLot(db, lotId);
        if (lot.status !== "quarantined")
          throw conflict(`This lot is ${lot.status}, not quarantined`);
        let released = 0;
        for (const b of balances) {
          const held = Number(
            (
              await db.query(
                "SELECT COALESCE(sum(unavailable_delta),0) AS n FROM stock_movements WHERE lot_id=$1 AND warehouse_id=$2 AND reference_type='lot_quarantine' AND reference_id=$1",
                [lotId, b.warehouse_id],
              )
            ).rows[0].n,
          );
          if (held > 0) {
            await changeHold(
              db,
              lotId,
              b.warehouse_id,
              -held,
              "quarantine_release",
              auth.userId,
              key,
            );
            released += held;
          }
        }
        await db.query("UPDATE lots SET status='active' WHERE lot_id=$1", [
          lotId,
        ]);
        await db.query(
          "UPDATE recalls SET status='dismissed',closed_at=now() WHERE lot_id=$1 AND closed_at IS NULL",
          [lotId],
        );
        await audit(
          db,
          auth.userId,
          "lot",
          lotId,
          "lot_released",
          key,
          { reason, released_units: released, fingerprint },
          { status: lot.status },
        );
      },
    ),
  );
  return readLot(lotId);
}

/** Units freed by a cancellation, or received from a transfer, after the quarantine began. */
export async function sweepQuarantined(auth: AuthenticatedUser, key: string) {
  const lots = (
    await pool.query(
      "SELECT DISTINCT lot_id::float8 AS id FROM inventory_balances b JOIN lots l USING(lot_id) WHERE l.status='quarantined' AND b.available>0 ORDER BY 1",
    )
  ).rows;
  for (const { id } of lots)
    await transaction(async (db) => {
      const { lot, balances } = await lockLot(db, id);
      if (lot.status !== "quarantined") return;
      const held = await holdFreeUnits(db, id, balances, auth.userId, key);
      if (held)
        await audit(db, auth.userId, "lot", id, "lot_quarantine_swept", null, {
          held_units: held,
        });
    });
}

export async function readLot(lotId: number) {
  const base = (
    await pool.query(
      "SELECT product_id::float8 AS product_id FROM lots WHERE lot_id=$1",
      [lotId],
    )
  ).rows[0];
  if (!base) throw notFound("Lot");
  const { window, signals } = await readLotSignals(pool, {
    productId: base.product_id,
  });
  const q = (sql: string, args: unknown[] = [lotId]) =>
    pool.query(sql, args).then((r) => r.rows);
  const name = "c.first_name||' '||c.last_name AS customer";
  const [
    balances,
    returns,
    open_allocations,
    open_transfers,
    shipped,
    total,
    cases,
    log,
  ] = await Promise.all([
    q(
      "SELECT w.warehouse_id::float8 AS warehouse_id,w.name AS warehouse_name,b.on_hand,b.reserved,b.unavailable,b.available FROM inventory_balances b JOIN warehouses w USING(warehouse_id) WHERE b.lot_id=$1 ORDER BY 1",
    ),
    q(
      `SELECT left(ri.reason,80) AS reason,i.outcome,sum(ri.received_quantity)::int AS units FROM return_items ri JOIN returns t USING(return_id) JOIN shipment_items si ON si.shipment_item_id=ri.shipment_item_id
        JOIN shipments s ON s.shipment_id=si.shipment_id ${LATEST_INSPECTION}
        WHERE si.lot_id=$1 AND t.status<>'rejected' AND ri.received_quantity>0 AND s.status='delivered' AND s.delivered_at>$2 AND s.delivered_at<=$3
          AND COALESCE(t.received_at,t.created_at)<=s.delivered_at+make_interval(days => $4) AND ${DEFECT}
        GROUP BY 1,2 ORDER BY 3 DESC LIMIT 20`,
      [lotId, window.from, window.to, RULES.quality.returnWindowDays],
    ),
    q(`SELECT a.order_id::float8 AS order_id,w.name AS warehouse_name,sum(a.allocated_quantity-a.shipped_quantity-a.released_quantity)::int AS units,${name}
        FROM allocations a JOIN orders o USING(order_id) JOIN customers c USING(customer_id) JOIN warehouses w ON w.warehouse_id=a.warehouse_id
        WHERE a.lot_id=$1 AND a.allocated_quantity>a.shipped_quantity+a.released_quantity GROUP BY 1,2,4 ORDER BY 1 LIMIT 200`),
    q(`SELECT t.transfer_id::float8 AS transfer_id,t.status,i.quantity AS units,s.name||' → '||d.name AS route FROM transfers t JOIN transfer_items i USING(transfer_id)
        JOIN warehouses s ON s.warehouse_id=t.source_warehouse_id JOIN warehouses d ON d.warehouse_id=t.destination_warehouse_id
        WHERE i.lot_id=$1 AND t.status IN ('approved','picking','in_transit','partially_received') ORDER BY 1 LIMIT 200`),
    q(`SELECT s.shipment_id::float8 AS shipment_id,s.order_id::float8 AS order_id,${name},sum(si.quantity)::int AS units,s.delivered_at FROM shipment_items si JOIN shipments s USING(shipment_id)
        JOIN orders o ON o.order_id=s.order_id JOIN customers c USING(customer_id) WHERE si.lot_id=$1 AND s.shipped_at IS NOT NULL GROUP BY s.shipment_id,c.customer_id ORDER BY s.shipped_at DESC LIMIT 50`),
    q(
      "SELECT count(DISTINCT si.shipment_id)::int AS n FROM shipment_items si JOIN shipments s USING(shipment_id) WHERE si.lot_id=$1 AND s.shipped_at IS NOT NULL",
    ),
    q(
      "SELECT case_code,status,reason,opened_at FROM recalls WHERE lot_id=$1 ORDER BY recall_id DESC LIMIT 1",
    ),
    history(pool, "lot", lotId),
  ]);
  return {
    signal: signals.find((s) => s.lot_id === lotId)!,
    window,
    balances,
    returns,
    open_allocations,
    open_transfers,
    shipped,
    shipped_total: total[0].n,
    case: cases[0] ?? null,
    history: log,
  };
}

export async function reallocateQuarantined(
  auth: AuthenticatedUser,
  lotId: number,
  reason: string,
  key: string,
) {
  await transaction((db) =>
    once(
      db,
      auth.userId,
      key,
      "reallocate-lot",
      lotId,
      reason,
      async (fingerprint) => {
        // Lock all affected orders before the lot, matching quarantine and dispatch.
        const state = (
          await db.query("SELECT status FROM lots WHERE lot_id=$1", [lotId])
        ).rows[0];
        if (!state) throw notFound("Lot");
        if (state.status !== "quarantined")
          throw conflict("Only quarantined lots can be reallocated");
        const orders = (await affected(db, lotId)).orders;
        await db.query(
          "SELECT order_id FROM orders WHERE order_id=ANY($1::bigint[]) ORDER BY order_id FOR UPDATE",
          [orders],
        );
        const allocations = (
          await db.query(
            "SELECT allocation_id::float8 AS id FROM allocations WHERE lot_id=$1 AND allocated_quantity>shipped_quantity+released_quantity ORDER BY order_id,allocation_id",
            [lotId],
          )
        ).rows;
        for (const a of allocations)
          await reallocate(db, a.id, auth.userId, key);
        await audit(
          db,
          auth.userId,
          "lot",
          lotId,
          "quarantined_orders_reallocated",
          key,
          { fingerprint, reason, allocations: allocations.map((a) => a.id) },
        );
      },
    ),
  );
  return readLot(lotId);
}
