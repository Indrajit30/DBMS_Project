import type { Pool, PoolClient } from "pg";
import { lotVerdict } from "./rules.js";
import { RULES } from "./settings.js";
import { asOfDate } from "./snapshot.js";

type Db = Pool | PoolClient;
const DAY = 86_400_000;

export async function qualityWindow(db: Db) {
  const asOf = await asOfDate(db), q = RULES.quality;
  const to = new Date(asOf.getTime() - q.returnWindowDays * DAY);
  return { from: new Date(to.getTime() - q.cohortDays * DAY), to, days: q.cohortDays };
}

/**
 * A returned unit counts as defect-related when it was physically received, the stated reason is not
 * "changed_mind" or "wrong_item", and it failed inspection. Before inspection, a defect reason code counts.
 */
export const DEFECT = `(CASE WHEN ri.reason IN ('changed_mind','wrong_item') THEN false
  WHEN i.outcome IS NOT NULL THEN i.outcome IN ('damaged','quarantine','discard')
  ELSE ri.reason IN ('damaged_on_arrival','defective') END)`;
// Reads the inspections table once. A LATERAL lookup per return took over 5 seconds on the full dataset.
export const LATEST_INSPECTION = `LEFT JOIN (SELECT DISTINCT ON (return_item_id) return_item_id,outcome FROM return_inspections ORDER BY return_item_id,inspection_id DESC) i ON i.return_item_id=ri.return_item_id`;

/** Same delivery dates and the same time to return for every lot. Comparator = the product's other lots. */
export async function readLotSignals(db: Db, only: { productId?: number } = {}) {
  const w = await qualityWindow(db);
  const rows = (await db.query(
    `WITH d AS (
        SELECT si.lot_id,sum(si.quantity)::int AS delivered FROM shipments s JOIN shipment_items si USING(shipment_id)
         WHERE s.status='delivered' AND s.delivered_at>$1 AND s.delivered_at<=$2 GROUP BY 1
      ), r AS (
        SELECT si.lot_id,sum(ri.received_quantity)::int AS defects
          FROM return_items ri JOIN returns t USING(return_id) JOIN shipment_items si ON si.shipment_item_id=ri.shipment_item_id
          JOIN shipments s ON s.shipment_id=si.shipment_id ${LATEST_INSPECTION}
         WHERE s.status='delivered' AND s.delivered_at>$1 AND s.delivered_at<=$2 AND t.status<>'rejected' AND ri.received_quantity>0
           AND COALESCE(t.received_at,t.created_at)<=s.delivered_at+make_interval(days => $3) AND ${DEFECT}
         GROUP BY 1
      )
      SELECT l.lot_id::float8 AS lot_id,l.lot_code,l.status AS lot_status,l.product_id::float8 AS product_id,p.name AS product_name,p.sku,
             COALESCE(d.delivered,0) AS delivered,COALESCE(r.defects,0) AS defects,
             (sum(COALESCE(d.delivered,0)) OVER w - COALESCE(d.delivered,0))::int AS other_delivered,
             (sum(COALESCE(r.defects,0)) OVER w - COALESCE(r.defects,0))::int AS other_defects
        FROM lots l JOIN products p USING(product_id) LEFT JOIN d ON d.lot_id=l.lot_id LEFT JOIN r ON r.lot_id=l.lot_id
       WHERE $4::bigint IS NULL OR l.product_id=$4
      WINDOW w AS (PARTITION BY l.product_id) ORDER BY l.lot_id`,
    [w.from, w.to, RULES.quality.returnWindowDays, only.productId ?? null],
  )).rows;
  return { window: w, signals: rows.map((r) => ({ ...r, ...lotVerdict(r) })) };
}
export type LotSignal = Awaited<ReturnType<typeof readLotSignals>>["signals"][number];
