import type { PurchaseOrder } from "../../../../../backend/src/shared/replenishment";
import type {
  OperationsSnapshot,
  OperationsBriefing,
} from "../../../../../backend/src/shared/operations";
export type { OperationsSnapshot, OperationsBriefing };
// Response shapes for /api/manager. Keep in step with backend/src/modules/manager/dto.ts.
export type Stage =
  | "open"
  | "acknowledged"
  | "actioned"
  | "reassessed"
  | "resolved"
  | "dismissed";
export type AlertType =
  | "low_stock_risk"
  | "slow_moving"
  | "warehouse_imbalance"
  | "lot_quality_review";
export type CoverState = "ok" | "insufficient_history" | "no_recent_demand";

export type Session = { token: string; email: string };
export type AuditEntry = {
  audit_id: number;
  action: string;
  actor: string | null;
  occurred_at: string;
  entity_type: string;
  entity_id: number;
  detail: Record<string, unknown> | null;
};
export type WarehouseSummary = {
  warehouse_id: number;
  code: string;
  name: string;
  region: string;
  on_hand: number;
  reserved: number;
  unavailable: number;
  available: number;
  inbound: number;
  active_alerts: number;
};
export type Overview = {
  as_of: string;
  last_scan_at: string | null;
  warehouses: WarehouseSummary[];
  counts: { alert_type: AlertType; severity: string; count: number }[];
  actions_waiting: number;
};

export type AlertSummary = {
  alert_id: number;
  alert_type: AlertType;
  severity: "info" | "warning" | "critical";
  stage: Stage;
  headline: string;
  product_id: number | null;
  product_name: string | null;
  sku: string | null;
  warehouse_id: number | null;
  warehouse_name: string | null;
  lot_id: number | null;
  lot_code: string | null;
  owner: string | null;
  opened_at: string;
  evaluated_at: string | null;
  next_evaluation_at: string | null;
  condition_active: boolean;
};
export type CoverRow = {
  warehouse_id: number;
  warehouse_name: string;
  region: string;
  available: number;
  inbound: number;
  units: number;
  orders: number;
  daily_demand: number | null;
  days_cover: number | null;
  state: CoverState;
};
export type Proposal = {
  source_warehouse_id: number;
  source_name: string;
  destination_warehouse_id: number;
  destination_name: string;
  quantity: number;
  destination_need: number;
  source_surplus: number;
  source_protection: number;
  destination_inbound: number;
  transit_days: number;
  lots: { lot_id: number; lot_code: string; quantity: number }[];
  note: string;
};
export type Evidence = {
  rule: string;
  reason: string;
  window: { from: string; to: string; days: number };
  sample_size: number;
  sample_label: string;
  threshold: string;
  cover?: CoverRow[];
  proposal?: Proposal | null;
  quality?: LotSignal;
  approval?: { state: string; transfer_id?: number; quantity?: number };
};
export type AlertDetail = AlertSummary & {
  evidence: Evidence;
  history: AuditEntry[];
};
export type LotSignal = {
  lot_id: number;
  lot_code: string;
  lot_status: string;
  product_id: number;
  product_name: string;
  delivered: number;
  defects: number;
  rate: number | null;
  other_delivered: number;
  other_defects: number;
  other_rate: number | null;
  verdict: "investigate" | "normal" | "low_sample" | "no_comparison";
  reason: string;
};
export type LotDetail = {
  signal: LotSignal;
  window: { from: string; to: string; days: number };
  balances: {
    warehouse_id: number;
    warehouse_name: string;
    on_hand: number;
    reserved: number;
    unavailable: number;
    available: number;
  }[];
  returns: { reason: string; outcome: string | null; units: number }[];
  open_allocations: {
    order_id: number;
    warehouse_name: string;
    units: number;
    customer: string;
  }[];
  open_transfers: {
    transfer_id: number;
    status: string;
    units: number;
    route: string;
  }[];
  shipped: {
    shipment_id: number;
    order_id: number;
    customer: string;
    units: number;
    delivered_at: string | null;
  }[];
  shipped_total: number;
  case: {
    case_code: string;
    status: string;
    reason: string;
    opened_at: string;
  } | null;
  history: AuditEntry[];
};
export type TransferRow = {
  transfer_id: number;
  status: string;
  route: string;
  units: number;
  received: number;
  created_at: string;
};
export type Manager = { user_id: string; email: string };

export interface ManagerApi {
  readonly illustrative: boolean;
  login(email: string, password: string): Promise<Session>;
  purchases?(): Promise<PurchaseOrder[]>;
  submitPurchase?(input: {
    warehouse_id: number;
    supplier_name: string;
    expected_on?: string;
    items: { product_id: number; quantity: number }[];
  }): Promise<{ purchase_order_id: number }>;
  operations?(): Promise<OperationsSnapshot>;
  briefing?(): Promise<OperationsBriefing>;
  overview(): Promise<Overview>;
  scan(): Promise<{ opened: number; updated: number; cleared: number }>;
  alerts(filter: { type?: string; active?: boolean }): Promise<AlertSummary[]>;
  alert(id: number): Promise<AlertDetail>;
  managers(): Promise<Manager[]>;
  act(
    id: number,
    action: "acknowledge" | "assign" | "reassess" | "resolve" | "dismiss",
    body: Record<string, unknown>,
  ): Promise<AlertDetail>;
  approve(id: number, quantity: number, note: string): Promise<AlertDetail>;
  reject(id: number, reason: string): Promise<AlertDetail>;
  transfers(): Promise<TransferRow[]>;
  lots(): Promise<LotSignal[]>;
  lot(id: number): Promise<LotDetail>;
  quarantine(id: number, reason: string): Promise<LotDetail>;
  reallocate(id: number, reason: string): Promise<LotDetail>;
  release(id: number, reason: string): Promise<LotDetail>;
  audit(): Promise<AuditEntry[]>;
}
