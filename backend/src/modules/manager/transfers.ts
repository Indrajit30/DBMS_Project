import { pool } from "../../db/pool.js";
import type { AuthenticatedUser } from "../../shared/types.js";
import { createApprovedTransfer } from "../../transfers/service.js";
import {
  assignIfNone,
  lockAlert,
  moveAlert,
  notExecuting,
  readAlert,
} from "./alerts.js";
import { transferBetween } from "./rules.js";
import { chooseLots, readSnapshot, toProposal } from "./snapshot.js";
import { audit, conflict, once, transaction } from "./support.js";

/** Safety check, lot reservation and alert/audit update share one client and one commit. */
export async function approveTransfer(
  auth: AuthenticatedUser,
  id: number,
  quantity: number,
  note: string,
  key: string,
) {
  await transaction((db) =>
    once(
      db,
      auth.userId,
      key,
      "approve-transfer",
      id,
      { quantity, note },
      async (fingerprint) => {
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          `transfer:${auth.userId}:${key.toLowerCase()}`,
        ]);
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('manager:scan',0))",
        );
        const alert = await lockAlert(db, id);
        if (alert.alert_type !== "warehouse_imbalance")
          throw conflict("This alert has no transfer to approve");
        if (
          !["open", "acknowledged"].includes(alert.status) ||
          alert.stage === "actioned"
        )
          throw conflict(`This alert is already ${alert.stage}`);
        const shown = alert.evidence.proposal;
        if (!shown)
          throw conflict("This alert has no current transfer proposal");
        // Lock the complete eligible product stock at the proposed source before checking its protection floor.
        await db.query(
          "SELECT warehouse_id FROM warehouses WHERE warehouse_id IN ($1,$2) ORDER BY warehouse_id FOR SHARE",
          [shown.source_warehouse_id, alert.warehouse_id],
        );
        const lots = await db.query(
          "SELECT lot_id FROM lots WHERE product_id=$1 AND status='active' AND (expires_on IS NULL OR expires_on>=CURRENT_DATE) ORDER BY lot_id FOR SHARE",
          [alert.product_id],
        );
        await db.query(
          "SELECT lot_id FROM inventory_balances WHERE warehouse_id=$1 AND lot_id=ANY($2::bigint[]) ORDER BY warehouse_id,lot_id FOR UPDATE",
          [shown.source_warehouse_id, lots.rows.map((l) => l.lot_id)],
        );
        const snapshot = await readSnapshot(db, alert.product_id),
          product = snapshot.products[0];
        const source = product?.places.find(
            (p) => p.warehouse_id === shown.source_warehouse_id,
          ),
          destination = product?.places.find(
            (p) => p.warehouse_id === alert.warehouse_id,
          );
        const math =
          source && destination ? transferBetween(source, destination) : null;
        if (!math || quantity > math.quantity)
          throw conflict(
            math
              ? `Stock changed. The limit is now ${math.quantity} units.`
              : "Stock changed. This transfer is no longer safe.",
            {
              proposal:
                math && product ? await toProposal(db, product, math) : null,
            },
          );
        const chosen = await chooseLots(
          db,
          alert.product_id,
          math.source_warehouse_id,
          quantity,
        );
        if (!chosen) throw conflict("Source lots cannot cover this amount");
        const request = {
          source_warehouse_id: math.source_warehouse_id,
          destination_warehouse_id: math.destination_warehouse_id,
          items: chosen.map((l) => ({
            lot_id: l.lot_id,
            quantity: l.quantity,
          })),
        };
        const result = await createApprovedTransfer(
          db,
          auth.userId,
          request,
          key,
        );
        await assignIfNone(db, id, auth.userId);
        await moveAlert(db, alert, "actioned", {
          approval: {
            state: "done",
            key,
            actor: auth.userId,
            quantity,
            note,
            request,
            transfer_id: result.operation_id,
          },
        });
        await audit(
          db,
          auth.userId,
          "alert",
          id,
          "transfer_approved",
          key,
          {
            fingerprint,
            quantity,
            note,
            transfer_id: result.operation_id,
            lots: request.items,
            checked: math,
          },
          { stage: alert.stage },
        );
      },
    ),
  );
  return readAlert(id);
}
export async function rejectTransfer(
  auth: AuthenticatedUser,
  id: number,
  reason: string,
  key: string,
) {
  await transaction((db) =>
    once(db, auth.userId, key, "reject", id, reason, async (fingerprint) => {
      const alert = await lockAlert(db, id);
      if (alert.alert_type !== "warehouse_imbalance")
        throw conflict("This alert has no transfer to reject");
      if (alert.stage === "actioned")
        throw conflict("This transfer was already approved");
      notExecuting(alert);
      await assignIfNone(db, id, auth.userId);
      await moveAlert(db, alert, "dismissed", { dismiss_reason: reason });
      await audit(
        db,
        auth.userId,
        "alert",
        id,
        "transfer_rejected",
        key,
        { reason, fingerprint },
        { stage: alert.stage },
      );
    }),
  );
  return readAlert(id);
}
export async function listTransfers() {
  return (
    await pool.query(
      `SELECT t.transfer_id::float8 AS transfer_id,t.status,s.name||' → '||d.name AS route,sum(i.quantity)::int AS units,sum(i.received_quantity)::int AS received,t.created_at FROM transfers t JOIN transfer_items i USING(transfer_id) JOIN warehouses s ON s.warehouse_id=t.source_warehouse_id JOIN warehouses d ON d.warehouse_id=t.destination_warehouse_id GROUP BY t.transfer_id,s.name,d.name ORDER BY t.transfer_id DESC LIMIT 100`,
    )
  ).rows;
}
