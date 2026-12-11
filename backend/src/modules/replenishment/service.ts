import type { PoolClient } from "pg";
import { pool } from "../../db/pool.js";
import { ApiError } from "../../shared/errors.js";
import type { AuthenticatedUser } from "../../shared/types.js";
import type { PurchaseOrder } from "../../shared/replenishment.js";
import { transaction, fingerprint, audit } from "../orders/transaction.js";

const conflict = (message: string) => new ApiError(409, "CONFLICT", message);
const scope = (auth: AuthenticatedUser, wh: number) => {
  if (
    auth.role !== "manager" &&
    (auth.role !== "warehouse_employee" || !auth.warehouseIds.includes(wh))
  )
    throw new ApiError(
      403,
      "FORBIDDEN",
      "This account is not assigned to that warehouse",
    );
};
async function replay(
  db: PoolClient,
  auth: AuthenticatedUser,
  key: string,
  action: string,
  input: unknown,
) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
    `replenishment:${auth.userId}:${key}`,
  ]);
  const hash = fingerprint([action, input]);
  const prior = (
    await db.query(
      "SELECT after_data FROM audit_log WHERE actor_user_id=$1 AND request_id=$2 AND action IN ('purchase_submitted','purchase_received') ORDER BY audit_id LIMIT 1",
      [auth.userId, key],
    )
  ).rows[0];
  if (prior && prior.after_data.fingerprint !== hash)
    throw conflict(
      "Idempotency key was used for a different replenishment request",
    );
  return { hash, result: prior?.after_data.result };
}
export async function listPurchases(
  warehouseId: number | null = null,
  openOnly = false,
): Promise<PurchaseOrder[]> {
  return (
    await pool.query(
      `SELECT po.purchase_order_id::float8 AS purchase_order_id,po.warehouse_id::float8 AS warehouse_id,w.name AS warehouse_name,po.supplier_name,po.status,po.expected_on::text,po.created_at,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('po_item_id',i.po_item_id::float8,'product_id',i.product_id::float8,'product_name',p.name,'ordered_quantity',i.ordered_quantity,'received_quantity',i.received_quantity,'lot_code',l.lot_code) ORDER BY i.po_item_id) FROM po_items i JOIN products p USING(product_id) LEFT JOIN lots l USING(lot_id) WHERE i.purchase_order_id=po.purchase_order_id),'[]'::jsonb) AS items
    FROM purchase_orders po JOIN warehouses w USING(warehouse_id) WHERE ($1::bigint IS NULL OR po.warehouse_id=$1) AND (NOT $2::boolean OR po.status IN ('submitted','partially_received')) ORDER BY po.purchase_order_id DESC LIMIT 100`,
      [warehouseId, openOnly],
    )
  ).rows;
}
export interface PurchaseInput {
  warehouse_id: number;
  supplier_name: string;
  expected_on?: string;
  items: { product_id: number; quantity: number }[];
}
export async function submitPurchase(
  auth: AuthenticatedUser,
  input: PurchaseInput,
  key: string,
) {
  if (auth.role !== "manager")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "A manager must submit supplier orders",
    );
  const normalized = {
    ...input,
    items: [...input.items].sort((a, b) => a.product_id - b.product_id),
  };
  return transaction(async (db) => {
    const old = await replay(db, auth, key, "purchase_submitted", normalized);
    if (old.result) return old.result as { purchase_order_id: number };
    const warehouse = await db.query(
      "SELECT 1 FROM warehouses WHERE warehouse_id=$1 AND is_active FOR SHARE",
      [input.warehouse_id],
    );
    if (!warehouse.rowCount) throw conflict("Warehouse is not active");
    const products = await db.query(
      "SELECT product_id FROM products WHERE product_id=ANY($1::bigint[]) AND is_active ORDER BY product_id FOR SHARE",
      [input.items.map((i) => i.product_id)],
    );
    if (products.rowCount !== input.items.length)
      throw conflict("Every line must refer to a distinct active product");
    const po = (
      await db.query(
        "INSERT INTO purchase_orders(warehouse_id,supplier_name,status,expected_on) VALUES($1,$2,'submitted',$3) RETURNING purchase_order_id::float8 AS purchase_order_id",
        [input.warehouse_id, input.supplier_name, input.expected_on ?? null],
      )
    ).rows[0];
    for (const i of normalized.items)
      await db.query(
        "INSERT INTO po_items(purchase_order_id,product_id,ordered_quantity) VALUES($1,$2,$3)",
        [po.purchase_order_id, i.product_id, i.quantity],
      );
    await audit(
      db,
      auth.userId,
      "purchase_order",
      po.purchase_order_id,
      "purchase_submitted",
      key,
      { fingerprint: old.hash, result: po, input: normalized },
    );
    return po as { purchase_order_id: number };
  });
}
export interface ReceiptInput {
  quantity: number;
  lot_code: string;
  expires_on?: string;
}
export async function receivePurchase(
  auth: AuthenticatedUser,
  wh: number,
  purchaseId: number,
  itemId: number,
  input: ReceiptInput,
  key: string,
) {
  scope(auth, wh);
  return transaction(async (db) => {
    const old = await replay(db, auth, key, "purchase_received", {
      wh,
      purchaseId,
      itemId,
      ...input,
    });
    if (old.result) return old.result;
    const po = (
      await db.query(
        "SELECT * FROM purchase_orders WHERE purchase_order_id=$1 AND warehouse_id=$2 FOR UPDATE",
        [purchaseId, wh],
      )
    ).rows[0];
    if (!po)
      throw new ApiError(
        404,
        "NOT_FOUND",
        "Purchase order not found at this warehouse",
      );
    if (!["submitted", "partially_received"].includes(po.status))
      throw conflict(
        "Only submitted outstanding purchase orders can be received",
      );
    const item = (
      await db.query(
        "SELECT * FROM po_items WHERE purchase_order_id=$1 AND po_item_id=$2 FOR UPDATE",
        [purchaseId, itemId],
      )
    ).rows[0];
    if (!item)
      throw new ApiError(404, "NOT_FOUND", "Purchase order line not found");
    if (input.quantity > item.ordered_quantity - item.received_quantity)
      throw conflict("Receipt exceeds outstanding quantity");
    const active = await db.query(
      "SELECT 1 FROM warehouses w CROSS JOIN products p WHERE w.warehouse_id=$1 AND p.product_id=$2 AND w.is_active AND p.is_active FOR SHARE",
      [wh, item.product_id],
    );
    if (!active.rowCount) throw conflict("Warehouse or product is inactive");
    let lot;
    if (item.lot_id) {
      lot = (
        await db.query(
          "SELECT *,expires_on<CURRENT_DATE AS expired FROM lots WHERE lot_id=$1 FOR SHARE",
          [item.lot_id],
        )
      ).rows[0];
      if (
        lot.lot_code !== input.lot_code ||
        (input.expires_on &&
          String(
            lot.expires_on?.toISOString?.().slice(0, 10) ?? lot.expires_on,
          ) !== input.expires_on)
      )
        throw conflict(
          "This line is already linked to a different supplier batch or expiry; create another purchase order for a different batch",
        );
    } else {
      const existing = await db.query(
        "SELECT 1 FROM lots WHERE product_id=$1 AND lot_code=$2",
        [item.product_id, input.lot_code],
      );
      if (existing.rowCount)
        throw conflict(
          "Batch code already exists for this product; use a new supplier batch code",
        );
      lot = (
        await db.query(
          "INSERT INTO lots(product_id,lot_code,received_at,expires_on) VALUES($1,$2,now(),$3) RETURNING *,expires_on<CURRENT_DATE AS expired",
          [item.product_id, input.lot_code, input.expires_on ?? null],
        )
      ).rows[0];
      await db.query("UPDATE po_items SET lot_id=$2 WHERE po_item_id=$1", [
        itemId,
        lot.lot_id,
      ]);
    }
    const quarantineHeld = lot.status === "quarantined" && !lot.expired;
    const held = lot.status !== "active" || lot.expired ? input.quantity : 0;
    await db.query(
      `INSERT INTO inventory_balances(lot_id,warehouse_id,on_hand,unavailable) VALUES($1,$2,$3,$4) ON CONFLICT(lot_id,warehouse_id) DO UPDATE SET on_hand=inventory_balances.on_hand+EXCLUDED.on_hand,unavailable=inventory_balances.unavailable+EXCLUDED.unavailable,updated_at=now()`,
      [lot.lot_id, wh, input.quantity, held],
    );
    await db.query(
      "UPDATE po_items SET received_quantity=received_quantity+$2 WHERE po_item_id=$1",
      [itemId, input.quantity],
    );
    const result = (
      await db.query(
        "UPDATE purchase_orders SET status=CASE WHEN EXISTS(SELECT 1 FROM po_items WHERE purchase_order_id=$1 AND received_quantity<ordered_quantity) THEN 'partially_received' ELSE 'received' END,updated_at=now() WHERE purchase_order_id=$1 RETURNING status",
        [purchaseId],
      )
    ).rows[0];
    await db.query(
      "INSERT INTO stock_movements(warehouse_id,lot_id,event_type,on_hand_delta,unavailable_delta,reference_type,reference_id,actor_user_id,idempotency_key) VALUES($1,$2,'purchase_received',$3,$4,'purchase_order',$5,$6,$7)",
      [
        wh,
        lot.lot_id,
        input.quantity,
        quarantineHeld ? 0 : held,
        purchaseId,
        auth.userId,
        `purchase-receipt:${auth.userId}:${key}`,
      ],
    );
    if (quarantineHeld && held)
      await db.query(
        "INSERT INTO stock_movements(warehouse_id,lot_id,event_type,unavailable_delta,reference_type,reference_id,actor_user_id,idempotency_key) VALUES($1,$2,'quarantine_hold',$3,'lot_quarantine',$2,$4,$5)",
        [
          wh,
          lot.lot_id,
          held,
          auth.userId,
          `purchase-quarantine:${auth.userId}:${key}`,
        ],
      );
    const receipt = {
      purchase_order_id: purchaseId,
      status: result.status,
      received_quantity: input.quantity,
      held_quantity: held,
    };
    await audit(
      db,
      auth.userId,
      "purchase_order",
      purchaseId,
      "purchase_received",
      key,
      {
        fingerprint: old.hash,
        result: receipt,
        po_item_id: itemId,
        lot_id: Number(lot.lot_id),
      },
    );
    return receipt;
  }).catch((error) => {
    if (error?.code === "23505")
      throw conflict(
        "Supplier batch already exists; use a distinct batch code",
      );
    throw error;
  });
}
