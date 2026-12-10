// Shared read-only operations contracts. No customer addresses or credentials.
export interface OperationsSnapshot {
  as_of: string;
  window_days: number;
  waiting_orders: number;
  delayed_orders: number;
  open_returns: number;
  transfers_in_transit: number;
  exceptions: {
    kind: "order" | "return" | "transfer";
    id: number;
    label: string;
    detail: string;
    warehouse_id: number;
    warehouse_name: string;
  }[];
}
export interface OperationsBriefing {
  source: "rules" | "gemini";
  generated_at: string;
  snapshot_at: string;
  text: string;
  note: string;
}

export interface WarehouseLocationsResponse {
  data: { warehouse_id: number; name: string; region: string; code: string }[];
  network_warehouse_count: number;
  access_scope: "assigned" | "network";
}
