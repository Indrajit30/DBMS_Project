import type { PoolClient } from "pg";
import { z } from "zod";
import { ApiError } from "../shared/errors.js";
import type { CreateTransferRequest } from "../shared/contracts.js";
const id = z.number().int().positive().safe();
export const approvalSchema = z
  .object({
    source_warehouse_id: id,
    destination_warehouse_id: id,
    items: z
      .array(
        z
          .object({
            lot_id: id,
            quantity: z.number().int().positive().max(2147483647),
          })
          .strict(),
      )
      .nonempty(),
  })
  .strict();
const conflict = (message: string) => new ApiError(409, "CONFLICT", message);

/** Caller owns the transaction. Manager safety checks and this reservation can share its locks/commit. */
export async function createApprovedTransfer(
  db: PoolClient,
  manager: string,
  input: CreateTransferRequest,
  key: string,
): Promise<{
  operation_id: number;
  status: string;
  items: Array<{ lot_id: number; quantity: number; transfer_item_id: number }>;
}> {
  const checked = approvalSchema.safeParse(input),
    requestKey = z.string().uuid().safeParse(key);
  if (!checked.success || !requestKey.success)
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Supply a valid lot-specific transfer and UUID key",
    );
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    `transfer:${manager}:${requestKey.data.toLowerCase()}`,
  ]);
  const { source_warehouse_id: source, destination_warehouse_id: destination } =
    checked.data;
  const items = [...checked.data.items].sort((a, b) => a.lot_id - b.lot_id);
  if (
    source === destination ||
    new Set(items.map((i) => i.lot_id)).size !== items.length
  )
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Choose distinct warehouses and distinct lot items",
    );
  const payload = JSON.stringify({
    source_warehouse_id: source,
    destination_warehouse_id: destination,
    items,
  });
  const inserted = await db.query(
    `INSERT INTO transfers(source_warehouse_id,destination_warehouse_id,status,requested_by,approved_by,request_id) VALUES($1,$2,'approved',$3,$3,$4) ON CONFLICT(requested_by,request_id) DO NOTHING RETURNING transfer_id`,
    [source, destination, manager, requestKey.data.toLowerCase()],
  );
  if (!inserted.rowCount) {
    const prior = (
      await db.query(
        `SELECT e.details->'result' AS result,e.details->'request'=$3::jsonb AS matches FROM transfers t JOIN transfer_events e USING(transfer_id) WHERE t.requested_by=$1 AND t.request_id=$2 AND e.source_event_key='manager-approval'`,
        [manager, requestKey.data, payload],
      )
    ).rows[0];
    if (!prior?.matches)
      throw conflict("This key identifies a different transfer");
    return prior.result;
  }
  const transferId = Number(inserted.rows[0].transfer_id);
  const warehouses = await db.query(
    "SELECT warehouse_id,is_active FROM warehouses WHERE warehouse_id IN ($1,$2) ORDER BY warehouse_id FOR SHARE",
    [source, destination],
  );
  if (warehouses.rowCount !== 2)
    throw new ApiError(404, "NOT_FOUND", "Warehouse not found");
  if (warehouses.rows.some((w) => !w.is_active))
    throw conflict("Warehouse is inactive");
  const lots = await db.query(
    "SELECT lot_id FROM lots WHERE lot_id=ANY($1::bigint[]) AND status='active' AND (expires_on IS NULL OR expires_on>=CURRENT_DATE) ORDER BY lot_id FOR SHARE",
    [items.map((i) => i.lot_id)],
  );
  if (lots.rowCount !== items.length)
    throw conflict("Lot is unavailable for transfer");
  await db.query(
    "SELECT lot_id FROM inventory_balances WHERE warehouse_id=$1 AND lot_id=ANY($2::bigint[]) ORDER BY warehouse_id,lot_id FOR UPDATE",
    [source, items.map((i) => i.lot_id)],
  );
  const approved = [];
  for (const item of items) {
    const changed = await db.query(
      "UPDATE inventory_balances SET reserved=reserved+$3,updated_at=now() WHERE warehouse_id=$1 AND lot_id=$2 AND available>=$3",
      [source, item.lot_id, item.quantity],
    );
    if (!changed.rowCount)
      throw conflict("Insufficient available stock for this transfer");
    const line = await db.query(
      "INSERT INTO transfer_items(transfer_id,source_warehouse_id,destination_warehouse_id,lot_id,quantity) VALUES($1,$2,$3,$4,$5) RETURNING transfer_item_id",
      [transferId, source, destination, item.lot_id, item.quantity],
    );
    approved.push({
      ...item,
      transfer_item_id: Number(line.rows[0].transfer_item_id),
    });
    await db.query(
      `INSERT INTO stock_movements(lot_id,warehouse_id,reserved_delta,event_type,reference_type,reference_id,actor_user_id,idempotency_key) VALUES($1,$2,$3,'transfer_reserved','transfer',$4,$5,$6)`,
      [
        item.lot_id,
        source,
        item.quantity,
        transferId,
        manager,
        JSON.stringify(["approval", transferId, item.lot_id]),
      ],
    );
  }
  const result = {
    operation_id: transferId,
    status: "approved",
    items: approved,
  };
  await db.query(
    "INSERT INTO transfer_events(transfer_id,event_type,actor_user_id,source_event_key,details) VALUES($1,'approved',$2,'manager-approval',$3)",
    [
      transferId,
      manager,
      JSON.stringify({ request: JSON.parse(payload), result }),
    ],
  );
  return result;
}

/** Releases only this undispatched transfer's reservations; never consumes an order's reserved stock. */
export async function cancelApprovedTransfer(
  db: PoolClient,
  transferId: number,
  actor: string,
  key: string,
  reason: string,
) {
  const transfer = (
    await db.query("SELECT * FROM transfers WHERE transfer_id=$1 FOR UPDATE", [
      transferId,
    ])
  ).rows[0];
  if (!transfer) throw new ApiError(404, "NOT_FOUND", "Transfer not found");
  if (transfer.status === "cancelled") return;
  if (!["approved", "picking"].includes(transfer.status))
    throw conflict("Only undispatched transfers can be cancelled");
  const items = (
    await db.query(
      "SELECT lot_id,quantity FROM transfer_items WHERE transfer_id=$1 ORDER BY lot_id FOR UPDATE",
      [transferId],
    )
  ).rows;
  const lots = (
    await db.query(
      "SELECT lot_id,status,expires_on<CURRENT_DATE AS expired FROM lots WHERE lot_id=ANY($1::bigint[]) ORDER BY lot_id FOR SHARE",
      [items.map((i) => i.lot_id)],
    )
  ).rows;
  for (const item of items) {
    const held = Number(
      (
        await db.query(
          "SELECT COALESCE(sum(reserved_delta),0) AS n FROM stock_movements WHERE reference_type='transfer' AND reference_id=$1 AND lot_id=$2 AND warehouse_id=$3",
          [transferId, item.lot_id, transfer.source_warehouse_id],
        )
      ).rows[0].n,
    );
    if (held !== item.quantity)
      throw conflict("Transfer reservation no longer matches its lot quantity");
    const updated = await db.query(
      "UPDATE inventory_balances SET reserved=reserved-$3,updated_at=now() WHERE warehouse_id=$1 AND lot_id=$2 AND reserved>=$3",
      [transfer.source_warehouse_id, item.lot_id, item.quantity],
    );
    if (!updated.rowCount) throw conflict("Transfer reserved balance changed");
    await db.query(
      `INSERT INTO stock_movements(lot_id,warehouse_id,reserved_delta,event_type,reference_type,reference_id,actor_user_id,idempotency_key) VALUES($1,$2,$3,'transfer_cancelled','transfer',$4,$5,$6)`,
      [
        item.lot_id,
        transfer.source_warehouse_id,
        -item.quantity,
        transferId,
        actor,
        `cancel-transfer:${transferId}:${item.lot_id}`,
      ],
    );
    const lot = lots.find((l) => String(l.lot_id) === String(item.lot_id))!;
    if (lot.status !== "active" || lot.expired) {
      await db.query(
        "UPDATE inventory_balances SET unavailable=unavailable+$3 WHERE warehouse_id=$1 AND lot_id=$2",
        [transfer.source_warehouse_id, item.lot_id, item.quantity],
      );
      await db.query(
        `INSERT INTO stock_movements(lot_id,warehouse_id,unavailable_delta,event_type,reference_type,reference_id,actor_user_id,idempotency_key) VALUES($1,$2,$3,'quarantine_hold',$4,$1,$5,$6)`,
        [
          item.lot_id,
          transfer.source_warehouse_id,
          item.quantity,
          lot.status === "quarantined" ? "lot_quarantine" : "lot_hold",
          actor,
          `hold-cancel-transfer:${transferId}:${item.lot_id}`,
        ],
      );
    }
  }
  await db.query(
    "UPDATE transfers SET status='cancelled' WHERE transfer_id=$1",
    [transferId],
  );
  await db.query(
    "INSERT INTO transfer_events(transfer_id,event_type,actor_user_id,source_event_key,details) VALUES($1,'cancelled',$2,$3,$4)",
    [transferId, actor, `cancel:${key}`, JSON.stringify({ reason })],
  );
}
