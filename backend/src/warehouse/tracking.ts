import type { RequestHandler } from "express";
import { z } from "zod";
import { inTransaction } from "../db/transaction.js";
import { ApiError } from "../shared/errors.js";

const eventSchema = z
  .object({ event_type: z.enum(["in_transit", "delivered"]) })
  .strict();
const pathId = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.number().int().positive().safe());

// Mounted after the existing warehouse role/membership middleware.
// Shipment tracking is simulated; it never changes physical inventory.
export const recordShipmentEvent: RequestHandler = async (req, res) => {
  const body = eventSchema.safeParse(req.body);
  const key = z
    .string()
    .uuid()
    .transform((value) => value.toLowerCase())
    .safeParse(req.header("Idempotency-Key"));
  const warehouseId = pathId.safeParse(req.params.warehouseId);
  const shipmentId = pathId.safeParse(req.params.shipmentId);
  if (
    !body.success ||
    !key.success ||
    !warehouseId.success ||
    !shipmentId.success
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Supply positive IDs, an in_transit/delivered event and a UUID Idempotency-Key",
    );
  }
  const actor = req.auth!.userId;
  const id = shipmentId.data;
  const event = body.data.event_type;
  const sourceKey = `simulated-tracking:${actor}:${key.data}`;
  const result = await inTransaction(async (db) => {
    const scoped = await db.query(
      "SELECT order_id FROM shipments WHERE shipment_id=$1 AND warehouse_id=$2",
      [id, warehouseId.data],
    );
    if (!scoped.rowCount)
      throw new ApiError(404, "NOT_FOUND", "Shipment not found");
    const orderId = scoped.rows[0].order_id;
    // Match dispatch/cancellation: parent order first, then shipment.
    await db.query("SELECT order_id FROM orders WHERE order_id=$1 FOR UPDATE", [
      orderId,
    ]);
    const shipment = (
      await db.query(
        "SELECT status,shipped_at FROM shipments WHERE shipment_id=$1 FOR UPDATE",
        [id],
      )
    ).rows[0];
    const prior = (
      await db.query(
        "SELECT event_type,details FROM shipment_events WHERE shipment_id=$1 AND source_event_key=$2",
        [id, sourceKey],
      )
    ).rows[0];
    if (prior) {
      if (prior.event_type !== event)
        throw new ApiError(
          409,
          "CONFLICT",
          "This key identifies another tracking event",
        );
      return prior.details.result;
    }
    if (
      !shipment.shipped_at ||
      !["shipped", "in_transit"].includes(shipment.status) ||
      (shipment.status === "in_transit" && event === "in_transit")
    ) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Tracking can only advance a dispatched shipment; duplicate or backward transitions are not allowed",
      );
    }
    const updated = (
      await db.query(
        `UPDATE shipments SET status=$2,delivered_at=CASE WHEN $2='delivered' THEN now() ELSE delivered_at END WHERE shipment_id=$1 RETURNING delivered_at`,
        [id, event],
      )
    ).rows[0];
    const now = (await db.query("SELECT now() AS occurred_at")).rows[0]
      .occurred_at;
    const data = {
      shipment_id: id,
      status: event,
      occurred_at: now.toISOString(),
      delivered_at: updated.delivered_at?.toISOString() ?? null,
      simulated: true,
    };
    await db.query(
      `INSERT INTO shipment_events(shipment_id,event_type,occurred_at,source_event_key,details) VALUES($1,$2,$3,$4,$5::jsonb)`,
      [
        id,
        event,
        now,
        sourceKey,
        JSON.stringify({ simulated: true, actor, result: data }),
      ],
    );
    if (event === "delivered") {
      await db.query(
        `UPDATE orders o SET status='delivered',updated_at=now() WHERE o.order_id=$1
        AND EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.order_id AND i.quantity>i.cancelled_quantity)
        AND NOT EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.order_id AND i.quantity-i.cancelled_quantity>
          COALESCE((SELECT sum(si.quantity) FROM shipment_items si JOIN shipments s ON s.shipment_id=si.shipment_id JOIN allocations a ON a.allocation_id=si.allocation_id
          WHERE a.order_item_id=i.order_item_id AND s.status='delivered' AND s.delivered_at IS NOT NULL),0))`,
        [orderId],
      );
    }
    await db.query(
      `INSERT INTO audit_log(actor_user_id,entity_type,entity_id,action,request_id,before_data,after_data) VALUES($1,'shipment',$2,'simulated_tracking_updated',$3,$4::jsonb,$5::jsonb)`,
      [
        actor,
        id,
        key.data,
        JSON.stringify({ status: shipment.status }),
        JSON.stringify(data),
      ],
    );
    return data;
  });
  res.json({ data: result });
};
