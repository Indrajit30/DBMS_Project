// Use the existing (lot_id, warehouse_id, occurred_at) ledger index. Taking 50
// per balance cannot omit any row from the globally latest 50 for a warehouse.
// The stock_movements foreign key guarantees a balance row for every event.
export const RECENT_WAREHOUSE_HISTORY = `SELECT recent.event_type,recent.lot_id,recent.on_hand_delta,recent.reserved_delta,recent.unavailable_delta,recent.occurred_at
  FROM inventory_balances b CROSS JOIN LATERAL (
    SELECT m.event_type,m.lot_id,m.on_hand_delta,m.reserved_delta,m.unavailable_delta,m.occurred_at,m.movement_id
    FROM stock_movements m WHERE m.warehouse_id=b.warehouse_id AND m.lot_id=b.lot_id
    ORDER BY m.occurred_at DESC,m.movement_id DESC LIMIT 50
  ) recent WHERE b.warehouse_id=$1 ORDER BY recent.occurred_at DESC,recent.movement_id DESC LIMIT 50`;

export function warehouseOrdersSql(filtered: boolean) {
  // An order lookup starts at order_items_by_order, then allocations_by_order_item;
  // order_id is not a leading column in the old allocations composite index.
  return `SELECT a.order_id::float8 AS order_id,min(o.placed_at) AS placed_at,sum(a.allocated_quantity-a.released_quantity-a.shipped_quantity)::int AS reserved_units,string_agg(DISTINCT p.name, ', ' ORDER BY p.name) AS products
    FROM allocations a ${filtered ? "JOIN order_items oi ON oi.order_item_id=a.order_item_id" : ""}
    JOIN orders o ON o.order_id=a.order_id JOIN products p ON p.product_id=a.product_id
    WHERE a.warehouse_id=$1 AND a.allocated_quantity>a.released_quantity+a.shipped_quantity
      ${filtered ? "AND oi.order_id=$2" : "AND ($2::bigint IS NULL)"}
    GROUP BY a.order_id ORDER BY a.order_id DESC LIMIT 100`;
}
