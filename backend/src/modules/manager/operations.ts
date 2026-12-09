import { pool } from "../../db/pool.js";
import type { OperationsSnapshot } from "../../shared/operations.js";

export async function readOperations(): Promise<OperationsSnapshot> {
  // One statement gives counts and examples a consistent snapshot. Historical completed
  // orders are intentionally excluded from the current 30-day operations window.
  const result = await pool.query(`WITH waiting AS (
    SELECT DISTINCT o.order_id,o.placed_at,a.warehouse_id,w.name AS warehouse_name
    FROM orders o JOIN allocations a USING(order_id) JOIN warehouses w USING(warehouse_id)
    WHERE o.placed_at>=now()-interval '30 days'
      AND a.allocated_quantity>a.shipped_quantity+a.released_quantity
  ), late AS (
    SELECT order_id,warehouse_id,warehouse_name FROM waiting WHERE placed_at<now()-interval '48 hours'
    UNION
    SELECT s.order_id,s.warehouse_id,w.name FROM shipments s JOIN warehouses w USING(warehouse_id)
    WHERE s.status IN ('shipped','in_transit') AND s.eta<now()
      AND s.shipped_at>=now()-interval '30 days'
  ), pending_returns AS (
    SELECT DISTINCT r.return_id,r.rma_code,s.warehouse_id,w.name AS warehouse_name
    FROM returns r JOIN return_items ri USING(return_id) JOIN shipment_items si USING(shipment_item_id)
    JOIN shipments s USING(shipment_id) JOIN warehouses w ON w.warehouse_id=s.warehouse_id
    WHERE r.status IN ('requested','authorized','in_transit','received') AND ri.disposition IS NULL
      AND r.created_at>=now()-interval '30 days'
  ), moving AS (
    SELECT t.transfer_id,t.destination_warehouse_id AS warehouse_id,w.name AS warehouse_name
    FROM transfers t JOIN warehouses w ON w.warehouse_id=t.destination_warehouse_id
    WHERE t.status IN ('in_transit','partially_received')
  ), examples AS (
    (SELECT 'order' AS kind,order_id::float8 AS id,'Fulfillment overdue' AS label,
      'Unshipped after 48 hours or past recorded shipment ETA' AS detail,warehouse_id::float8 AS warehouse_id,warehouse_name FROM late ORDER BY order_id DESC LIMIT 8)
    UNION ALL
    (SELECT 'return',return_id::float8,'Return awaiting processing',rma_code,warehouse_id::float8,warehouse_name FROM pending_returns ORDER BY return_id DESC LIMIT 6)
    UNION ALL
    (SELECT 'transfer',transfer_id::float8,'Transfer awaiting receipt','Confirm physical receipt before adding saleable stock',warehouse_id::float8,warehouse_name FROM moving ORDER BY transfer_id DESC LIMIT 6)
  ) SELECT now() AS as_of,30 AS window_days,
    (SELECT count(DISTINCT order_id)::int FROM waiting) AS waiting_orders,
    (SELECT count(DISTINCT order_id)::int FROM late) AS delayed_orders,
    (SELECT count(DISTINCT return_id)::int FROM pending_returns) AS open_returns,
    (SELECT count(*)::int FROM moving) AS transfers_in_transit,
    COALESCE((SELECT jsonb_agg(examples) FROM examples),'[]'::jsonb) AS exceptions`);
  return result.rows[0];
}
