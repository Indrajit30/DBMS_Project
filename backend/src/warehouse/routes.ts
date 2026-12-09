import { listPurchases } from "../modules/replenishment/service.js";
import { warehousePurchases } from "../modules/replenishment/routes.js";
import { shippingEstimate, estimatedArrival } from "../shared/fulfillment.js";
import { recordShipmentEvent } from "./tracking.js";
import { requireDispatchableLot } from "../shared/dispatch.js";
import { Router } from "express";
import { z } from "zod";
import {
  requireAuth,
  requireRoles,
  requireWarehouseScope,
} from "../auth/middleware.js";
import { inTransaction } from "../db/transaction.js";
import { pool } from "../db/pool.js";
import { ApiError } from "../shared/errors.js";

export const warehouseRouter = Router();
warehouseRouter.get(
  "/locations",
  requireAuth,
  requireRoles("warehouse_employee", "manager"),
  async (req, res) => {
    const result = await pool.query(
      "SELECT warehouse_id::float8 AS warehouse_id,name,region,code FROM warehouses WHERE is_active AND ($1::boolean OR warehouse_id=ANY($2::bigint[])) ORDER BY warehouse_id",
      [req.auth!.role === "manager", req.auth!.warehouseIds],
    );
    res.json({ data: result.rows });
  },
);
warehouseRouter.use(
  "/:warehouseId",
  requireAuth,
  requireRoles("warehouse_employee", "manager"),
  requireWarehouseScope(),
);
warehouseRouter.use("/:warehouseId/purchases", warehousePurchases);
const conflict = (message: string) => new ApiError(409, "CONFLICT", message);
function positive(value: unknown) {
  const id = z.coerce.number().int().positive().safe().safeParse(value);
  if (!id.success)
    throw new ApiError(400, "VALIDATION_ERROR", "Expected a positive ID");
  return id.data;
}

warehouseRouter.get("/:warehouseId/queue", async (req, res) => {
  const wh = positive(req.params.warehouseId);
  const orderId =
    req.query.order_id === undefined ? null : positive(req.query.order_id);
  const queries = {
    orders:
      "SELECT a.order_id::float8 AS order_id,min(o.placed_at) AS placed_at,sum(a.allocated_quantity-a.released_quantity-a.shipped_quantity)::int AS reserved_units,string_agg(DISTINCT p.name, ', ' ORDER BY p.name) AS products FROM allocations a JOIN orders o USING(order_id) JOIN products p USING(product_id) WHERE a.warehouse_id=$1 AND a.allocated_quantity>a.released_quantity+a.shipped_quantity AND ($2::bigint IS NULL OR a.order_id=$2) GROUP BY a.order_id ORDER BY a.order_id DESC LIMIT 100",
    shipments:
      "SELECT shipment_id,order_id,status,tracking_code,shipped_at,eta FROM shipments WHERE warehouse_id=$1 AND status IN ('pending','packed','shipped','in_transit') AND ($2::bigint IS NULL OR order_id=$2) ORDER BY shipment_id DESC LIMIT 100",
    transfers:
      "SELECT t.transfer_id,t.status,t.source_warehouse_id,t.destination_warehouse_id,sw.name AS source_name,dw.name AS destination_name,i.transfer_item_id,i.quantity-i.received_quantity AS remaining FROM transfers t JOIN transfer_items i USING(transfer_id) JOIN warehouses sw ON sw.warehouse_id=t.source_warehouse_id JOIN warehouses dw ON dw.warehouse_id=t.destination_warehouse_id WHERE $1 IN(t.source_warehouse_id,t.destination_warehouse_id) AND status IN ('approved','picking','in_transit','partially_received') ORDER BY transfer_id,transfer_item_id LIMIT 100",
    returns:
      "SELECT r.rma_code,i.return_item_id,i.requested_quantity,i.received_quantity,i.disposition,p.name AS product_name FROM return_items i JOIN returns r USING(return_id) JOIN shipment_items s USING(shipment_item_id) JOIN lots l ON l.lot_id=s.lot_id JOIN products p ON p.product_id=l.product_id WHERE s.warehouse_id=$1 AND i.disposition IS NULL AND r.status<>'rejected' AND ($2::bigint IS NULL OR r.order_id=$2) ORDER BY i.return_item_id LIMIT 100",
    history:
      "SELECT event_type,lot_id,on_hand_delta,reserved_delta,unavailable_delta,occurred_at FROM stock_movements WHERE warehouse_id=$1 ORDER BY occurred_at DESC,movement_id DESC LIMIT 50",
  };
  const entries = await Promise.all(
    Object.entries(queries).map(async ([name, sql]) => [
      name,
      (
        await pool.query(
          sql,
          name === "orders" || name === "shipments" || name === "returns"
            ? [wh, orderId]
            : [wh],
        )
      ).rows,
    ]),
  );
  res.json({
    data: {
      ...Object.fromEntries(entries),
      purchases: (await listPurchases(wh, true)).filter((po) =>
        ["submitted", "partially_received"].includes(po.status),
      ),
    },
  });
});

warehouseRouter.post("/:warehouseId/orders/:orderId/pack", async (req, res) => {
  const wh = positive(req.params.warehouseId),
    order = positive(req.params.orderId);
  const data = await inTransaction(async (db) => {
    await db.query("SELECT order_id FROM orders WHERE order_id=$1 FOR UPDATE", [
      order,
    ]);
    // Supersede packs whose allocation was subsequently released. Keep their lines for audit.
    const stale = await db.query(
      `UPDATE shipments s SET status='cancelled'
        WHERE s.warehouse_id=$1 AND s.order_id=$2 AND s.status IN ('packed','pending')
          AND EXISTS (SELECT 1 FROM shipment_items si JOIN allocations a USING(allocation_id)
            WHERE si.shipment_id=s.shipment_id AND a.allocated_quantity-a.shipped_quantity-a.released_quantity <
              (SELECT sum(other.quantity) FROM shipment_items other JOIN shipments os USING(shipment_id)
               WHERE other.allocation_id=a.allocation_id AND os.status IN ('pending','packed')))
        RETURNING shipment_id`,
      [wh, order],
    );
    for (const row of stale.rows) {
      await db.query(
        "INSERT INTO shipment_events(shipment_id,event_type,occurred_at) VALUES ($1,'reservation_changed',now())",
        [row.shipment_id],
      );
    }
    const lines = await db.query(
      `SELECT a.*,allocated_quantity-released_quantity-shipped_quantity-
      COALESCE((SELECT sum(si.quantity) FROM shipment_items si JOIN shipments s USING(shipment_id)
      WHERE si.allocation_id=a.allocation_id AND s.status IN ('pending','packed')),0) AS outstanding
      FROM allocations a WHERE warehouse_id=$1 AND order_id=$2 ORDER BY allocation_id FOR UPDATE`,
      [wh, order],
    );
    const pending = lines.rows.filter((line) => Number(line.outstanding) > 0);
    if (!pending.length) {
      const prior = await db.query(
        "SELECT shipment_id,status FROM shipments WHERE order_id=$1 AND warehouse_id=$2 AND status IN ('packed','pending') ORDER BY shipment_id LIMIT 1",
        [order, wh],
      );
      if (prior.rowCount) return prior.rows[0];
      if (stale.rowCount)
        return { shipment_id: stale.rows[0].shipment_id, status: "cancelled" };
      throw conflict("No unpacked reserved items at this warehouse");
    }
    const shipment = (
      await db.query(
        "INSERT INTO shipments(warehouse_id,order_id,status) VALUES ($1,$2,'packed') RETURNING shipment_id",
        [wh, order],
      )
    ).rows[0];
    for (const line of pending)
      await db.query(
        "INSERT INTO shipment_items(shipment_id,order_id,warehouse_id,allocation_id,lot_id,quantity) VALUES ($1,$2,$3,$4,$5,$6)",
        [
          shipment.shipment_id,
          order,
          wh,
          line.allocation_id,
          line.lot_id,
          line.outstanding,
        ],
      );
    await db.query(
      "INSERT INTO shipment_events(shipment_id,event_type,occurred_at,details) VALUES ($1,'packed',now(),jsonb_build_object('actor',$2::text))",
      [shipment.shipment_id, req.auth!.userId],
    );
    return shipment;
  });
  res.json({ data });
});

warehouseRouter.post(
  "/:warehouseId/shipments/:shipmentId/dispatch",
  async (req, res) => {
    const wh = positive(req.params.warehouseId),
      id = positive(req.params.shipmentId);
    await inTransaction(async (db) => {
      const scoped = await db.query(
        "SELECT order_id FROM shipments WHERE warehouse_id=$1 AND shipment_id=$2",
        [wh, id],
      );
      if (!scoped.rowCount)
        throw new ApiError(404, "NOT_FOUND", "Shipment not found");
      const order = scoped.rows[0].order_id;
      await db.query(
        "SELECT order_id FROM orders WHERE order_id=$1 FOR UPDATE",
        [order],
      );
      const shipment = (
        await db.query(
          "SELECT status FROM shipments WHERE shipment_id=$1 FOR UPDATE",
          [id],
        )
      ).rows[0];
      if (["shipped", "in_transit", "delivered"].includes(shipment.status))
        return;
      if (!["pending", "packed"].includes(shipment.status))
        throw conflict("Shipment cannot be dispatched");
      const lines = await db.query(
        "SELECT * FROM shipment_items WHERE shipment_id=$1 ORDER BY lot_id,allocation_id",
        [id],
      );
      if (!lines.rowCount) throw conflict("Shipment has no items");
      for (const line of lines.rows) {
        const qty = line.quantity;
        await requireDispatchableLot(db, line.lot_id);
        const allocation = await db.query(
          "UPDATE allocations SET shipped_quantity=shipped_quantity+$2,status=CASE WHEN shipped_quantity+released_quantity+$2=allocated_quantity THEN 'shipped' ELSE 'partially_shipped' END,updated_at=now() WHERE allocation_id=$1 AND allocated_quantity-released_quantity-shipped_quantity >= $2",
          [line.allocation_id, qty],
        );
        if (!allocation.rowCount)
          throw conflict("Reservation changed since packing");
        const balance = await db.query(
          "UPDATE inventory_balances SET on_hand=on_hand-$3,reserved=reserved-$3,updated_at=now() WHERE warehouse_id=$1 AND lot_id=$2 AND reserved >= $3",
          [wh, line.lot_id, qty],
        );
        if (!balance.rowCount)
          throw conflict("Reserved balance is insufficient");
        await db.query(
          "INSERT INTO stock_movements(warehouse_id,lot_id,event_type,on_hand_delta,reserved_delta,reference_type,reference_id,actor_user_id,idempotency_key) VALUES ($1,$2,'shipment_dispatched',$3,$3,'shipment',$4,$5,$6)",
          [
            wh,
            line.lot_id,
            -qty,
            id,
            req.auth!.userId,
            "shipment:" + line.shipment_item_id,
          ],
        );
      }
      await db.query(
        "UPDATE shipments SET status='shipped',shipped_at=now(),eta=$2,tracking_code=COALESCE(tracking_code,'SIM-'||shipment_id::text) WHERE shipment_id=$1",
        [
          id,
          await (async () => {
            const info = (
              await db.query(
                "SELECT w.region,o.destination_region,o.service_level FROM orders o CROSS JOIN warehouses w WHERE o.order_id=$1 AND w.warehouse_id=$2",
                [order, wh],
              )
            ).rows[0];
            return estimatedArrival(
              new Date(),
              shippingEstimate(
                info.region,
                info.destination_region,
                info.service_level,
              ).transit_days,
            );
          })(),
        ],
      );
      await db.query(
        "INSERT INTO shipment_events(shipment_id,event_type,occurred_at) VALUES ($1,'shipped',now())",
        [id],
      );
      await db.query(
        `UPDATE orders SET status=CASE WHEN EXISTS(SELECT 1 FROM order_items oi WHERE order_id=$1 AND quantity-cancelled_quantity>COALESCE((SELECT sum(shipped_quantity) FROM allocations WHERE order_item_id=oi.order_item_id),0)) THEN 'partially_shipped' ELSE 'shipped' END,updated_at=now() WHERE order_id=$1`,
        [order],
      );
    });
    res.json({ data: { shipment_id: id } });
  },
);

warehouseRouter.post(
  "/:warehouseId/returns/:itemId/:action",
  async (req, res) => {
    const wh = positive(req.params.warehouseId),
      id = positive(req.params.itemId);
    const inspect = req.params.action === "inspect";
    if (!inspect && req.params.action !== "receive")
      throw new ApiError(404, "NOT_FOUND", "Unknown return action");
    const outcome = z
      .enum(["restockable", "damaged", "quarantine"])
      .safeParse(req.body?.outcome);
    const key = z.string().uuid().safeParse(req.header("Idempotency-Key"));
    if (!key.success || (inspect && !outcome.success))
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Supply a UUID key and a valid inspection outcome",
      );
    await inTransaction(async (db) => {
      const result = await db.query(
        `SELECT i.*,r.status,s.lot_id,l.status AS lot_status,l.expires_on<CURRENT_DATE AS expired
      FROM return_items i JOIN returns r USING(return_id) JOIN shipment_items s USING(shipment_item_id)
      JOIN lots l ON l.lot_id=s.lot_id WHERE i.return_item_id=$1 AND s.warehouse_id=$2 FOR UPDATE OF r,i FOR SHARE OF l`,
        [id, wh],
      );
      const item = result.rows[0];
      if (!item)
        throw new ApiError(
          404,
          "NOT_FOUND",
          "Return item not found at this warehouse",
        );
      if (item.status === "rejected") throw conflict("Return was rejected");
      const qty = item.requested_quantity;
      let released = 0;
      if (inspect) {
        const prior = (
          await db.query(
            "SELECT outcome FROM return_inspections WHERE return_item_id=$1",
            [id],
          )
        ).rows[0];
        if (prior) {
          if (prior.outcome !== outcome.data)
            throw conflict("Item already inspected");
          return;
        }
        if (item.received_quantity !== qty || item.disposition)
          throw conflict(
            "Only fully received, uninspected items can be inspected",
          );
        if (
          outcome.data === "restockable" &&
          (item.lot_status !== "active" || item.expired)
        )
          throw conflict("This lot cannot be released for sale");
        released = outcome.data === "restockable" ? qty : 0;
        await db.query(
          "INSERT INTO return_inspections(return_item_id,request_id,inspector_user_id,outcome) VALUES ($1,$2,$3,$4)",
          [id, key.data, req.auth!.userId, outcome.data],
        );
        await db.query(
          "UPDATE return_items SET disposition=$2 WHERE return_item_id=$1",
          [
            id,
            released
              ? "restock"
              : outcome.data === "damaged"
                ? "damage"
                : "quarantine",
          ],
        );
      } else {
        if (item.received_quantity === qty) return;
        if (item.received_quantity !== 0)
          throw conflict("Existing partial receipt needs reconciliation");
        await db.query(
          "UPDATE return_items SET received_quantity=requested_quantity WHERE return_item_id=$1",
          [id],
        );
      }
      if (!inspect || released) {
        const physical = inspect ? 0 : qty,
          held = inspect ? -released : qty;
        const balance = await db.query(
          "UPDATE inventory_balances SET on_hand=on_hand+$3,unavailable=unavailable+$4,updated_at=now() WHERE warehouse_id=$1 AND lot_id=$2 AND unavailable+$4>=0",
          [wh, item.lot_id, physical, held],
        );
        if (!balance.rowCount)
          throw conflict("Return balance cannot be updated");
        await db.query(
          "INSERT INTO stock_movements(warehouse_id,lot_id,event_type,on_hand_delta,unavailable_delta,reference_type,reference_id,actor_user_id,idempotency_key) VALUES ($1,$2,$3,$4,$5,'return_item',$6,$7,$8)",
          [
            wh,
            item.lot_id,
            inspect ? "return_restocked" : "return_received",
            physical,
            held,
            id,
            req.auth!.userId,
            "warehouse-return:" + req.params.action + ":" + id,
          ],
        );
      }
      await db.query(
        `UPDATE returns SET status=CASE WHEN NOT EXISTS(SELECT 1 FROM return_items WHERE return_id=$1 AND disposition IS NULL) THEN 'inspected'
      WHEN NOT EXISTS(SELECT 1 FROM return_items WHERE return_id=$1 AND received_quantity<requested_quantity) THEN 'received' ELSE status END,
      received_at=CASE WHEN NOT EXISTS(SELECT 1 FROM return_items WHERE return_id=$1 AND received_quantity<requested_quantity) THEN COALESCE(received_at,now()) ELSE received_at END WHERE return_id=$1`,
        [item.return_id],
      );
    });
    res.json({ data: { return_item_id: id } });
  },
);

warehouseRouter.post(
  "/:warehouseId/shipments/:shipmentId/events",
  recordShipmentEvent,
);
