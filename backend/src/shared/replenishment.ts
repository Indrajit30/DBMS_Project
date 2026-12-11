export interface PurchaseOrder {
  purchase_order_id: number;
  warehouse_id: number;
  warehouse_name: string;
  supplier_name: string;
  status: string;
  expected_on: string | null;
  created_at: string;
  items: {
    po_item_id: number;
    product_id: number;
    product_name: string;
    ordered_quantity: number;
    received_quantity: number;
    lot_code: string | null;
  }[];
}
