import type { Pool, PoolClient } from "pg";
import { cover, splitLots, type Position, type TransferMath } from "./rules.js";
import { RULES, serviceRegion } from "./settings.js";

type Db = Pool | PoolClient;
export type Warehouse = { warehouse_id: number; code: string; name: string; region: string };
export type Place = Position & { warehouse_name: string; region: string; units: number; orders: number };
export type Product = { product_id: number; sku: string; name: string; places: Place[]; oldest: Map<number, Date>; lastSale: Map<number, Date> };
export type Snapshot = { asOf: Date; from: Date; historyDays: number; warehouses: Warehouse[]; products: Product[]; unmappedUnits: number };

const DAY = 86_400_000;
export const daysBetween = (a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / DAY);

/**
 * Demand is measured back from MANAGER_AS_OF when set, otherwise from the latest order.
 * Generated history can end before today, and today's clock would then show zero demand.
 */
export async function asOfDate(db: Db): Promise<Date> {
  const fixed = process.env.MANAGER_AS_OF;
  if (fixed) {
    const value = new Date(fixed);
    if (Number.isNaN(value.getTime())) throw new Error("MANAGER_AS_OF is not a valid date");
    return value;
  }
  // JavaScript dates drop microseconds. Round up so the newest order stays inside the window.
  const row = (await db.query("SELECT LEAST(max(placed_at), now()) + interval '1 millisecond' AS at FROM orders")).rows[0];
  return row.at ?? new Date();
}

export async function readWarehouses(db: Db): Promise<Warehouse[]> {
  return (await db.query("SELECT warehouse_id::float8 AS warehouse_id,code,name,region FROM warehouses WHERE is_active ORDER BY warehouse_id")).rows;
}

/** Stock and delivery-region demand for every product, or for one product. */
export async function readSnapshot(db: Db, productId: number | null = null): Promise<Snapshot> {
  const asOf = await asOfDate(db);
  const from = new Date(asOf.getTime() - RULES.demandWindowDays * DAY);
  const warehouses = await readWarehouses(db);
  const first = (await db.query("SELECT min(placed_at) AS at FROM orders")).rows[0].at as Date | null;
  const historyDays = first ? daysBetween(first, asOf) : 0;
  const products = new Map<number, Product>();
  for (const p of (await db.query("SELECT product_id::float8 AS product_id,sku,name FROM products WHERE is_active AND ($1::bigint IS NULL OR product_id=$1) ORDER BY product_id", [productId])).rows) {
    products.set(p.product_id, {
      ...p, oldest: new Map(), lastSale: new Map(),
      places: warehouses.map((w) => ({ warehouse_id: w.warehouse_id, warehouse_name: w.name, region: w.region, available: 0, inbound: 0, units: 0, orders: 0, daily_demand: null, days_cover: null, state: "insufficient_history" as const })),
    });
  }
  const place = (product: number, warehouse: number) => products.get(product)?.places.find((x) => x.warehouse_id === warehouse);

  // Only active, unexpired lots can be sold or moved.
  const stock = await db.query(
    `SELECT l.product_id::float8 AS product_id,b.warehouse_id::float8 AS warehouse_id,sum(b.available)::int AS available,
            min(l.received_at) FILTER (WHERE b.available>0) AS oldest
       FROM inventory_balances b JOIN lots l USING(lot_id)
      WHERE l.status='active' AND (l.expires_on IS NULL OR l.expires_on>=CURRENT_DATE) AND ($1::bigint IS NULL OR l.product_id=$1)
      GROUP BY 1,2`, [productId]);
  for (const r of stock.rows) {
    const p = place(r.product_id, r.warehouse_id);
    if (p) p.available = r.available;
    if (r.oldest) products.get(r.product_id)?.oldest.set(r.warehouse_id, r.oldest);
  }
  // Approved or moving transfers, plus supplier orders due inside the cover period.
  const inbound = await db.query(
    `SELECT product_id::float8 AS product_id,warehouse_id::float8 AS warehouse_id,sum(units)::int AS units FROM (
        SELECT l.product_id,t.destination_warehouse_id AS warehouse_id,i.quantity-i.received_quantity AS units
          FROM transfers t JOIN transfer_items i USING(transfer_id) JOIN lots l ON l.lot_id=i.lot_id
         WHERE t.status IN ('approved','picking','in_transit','partially_received') AND l.status='active'
        UNION ALL
        SELECT i.product_id,o.warehouse_id,i.ordered_quantity-i.received_quantity
          FROM purchase_orders o JOIN po_items i USING(purchase_order_id)
         WHERE o.status IN ('submitted','partially_received') AND o.expected_on BETWEEN $2::timestamptz::date AND ($2::timestamptz + make_interval(days => $3))::date
      ) x WHERE $1::bigint IS NULL OR product_id=$1 GROUP BY 1,2`, [productId, asOf, RULES.targetCoverDays]);
  for (const r of inbound.rows) { const p = place(r.product_id, r.warehouse_id); if (p) p.inbound = r.units; }

  // Demand follows where customers want delivery, not which warehouse happened to ship.
  const demand = await db.query(
    `SELECT oi.product_id::float8 AS product_id,o.destination_region AS region,sum(oi.quantity-oi.cancelled_quantity)::int AS units,count(*)::int AS orders
       FROM orders o JOIN order_items oi USING(order_id)
      WHERE o.placed_at>$2 AND o.placed_at<=$3 AND o.status<>'cancelled' AND oi.quantity>oi.cancelled_quantity AND ($1::bigint IS NULL OR oi.product_id=$1)
      GROUP BY 1,2`, [productId, from, asOf]);
  let unmappedUnits = 0;
  for (const r of demand.rows) {
    const region = serviceRegion(r.region);
    const p = region ? products.get(r.product_id)?.places.find((x) => x.region.toLowerCase() === region) : undefined;
    if (!p) { unmappedUnits += r.units; continue; }
    p.units += r.units; p.orders += r.orders;
  }
  const sales = await db.query(
    `SELECT product_id::float8 AS product_id,warehouse_id::float8 AS warehouse_id,max(created_at) AS at FROM allocations
      WHERE status<>'cancelled' AND created_at<=$2 AND ($1::bigint IS NULL OR product_id=$1) GROUP BY 1,2`, [productId, asOf]);
  for (const r of sales.rows) products.get(r.product_id)?.lastSale.set(r.warehouse_id, r.at);

  for (const p of products.values()) for (const x of p.places) Object.assign(x, cover(x.available, x.units, x.orders, historyDays));
  return { asOf, from, historyDays, warehouses, products: [...products.values()], unmappedUnits };
}

export async function chooseLots(db: Db, productId: number, warehouseId: number, quantity: number) {
  const lots = await db.query(
    `SELECT l.lot_id::float8 AS lot_id,l.lot_code,b.available FROM inventory_balances b JOIN lots l USING(lot_id)
      WHERE l.product_id=$1 AND b.warehouse_id=$2 AND b.available>0 AND l.status='active' AND (l.expires_on IS NULL OR l.expires_on>=CURRENT_DATE)
      ORDER BY l.received_at,l.lot_id`, [productId, warehouseId]);
  return splitLots(lots.rows, quantity);
}
export async function toProposal(db: Db, product: Product, math: TransferMath) {
  const lots = await chooseLots(db, product.product_id, math.source_warehouse_id, math.quantity);
  if (!lots) return null;
  const name = (id: number) => product.places.find((p) => p.warehouse_id === id)!.warehouse_name;
  return { ...math, source_name: name(math.source_warehouse_id), destination_name: name(math.destination_warehouse_id), lots, note: "Advisory upper limit from a simple rule. Stock is checked again when you approve." };
}
