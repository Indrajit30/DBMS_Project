// ILLUSTRATIVE DATA. Every name and number here is invented for mockups. Nothing is a measured result.
import type {
  AlertDetail,
  AlertSummary,
  AuditEntry,
  CoverRow,
  LotDetail,
  LotSignal,
  ManagerApi,
  Proposal,
  TransferRow,
} from "../types";

const NOW = "2026-10-22T14:00:00Z";
const window28 = { from: "2026-09-24T14:00:00Z", to: NOW, days: 28 };
const cohort = {
  from: "2026-03-11T14:00:00Z",
  to: "2026-09-07T14:00:00Z",
  days: 180,
};
let auditId = 10;
const entry = (
  action: string,
  entity_id: number,
  detail: Record<string, unknown> | null = null,
  actor: string | null = "manager@demo.test",
  occurred_at = NOW,
  entity_type = "alert",
): AuditEntry => ({
  audit_id: auditId++,
  action,
  actor,
  occurred_at,
  entity_type,
  entity_id,
  detail,
});

const row = (
  warehouse_id: number,
  warehouse_name: string,
  region: string,
  available: number,
  daily: number,
): CoverRow => ({
  warehouse_id,
  warehouse_name,
  region,
  available,
  inbound: 0,
  units: daily * 28,
  orders: daily * 22,
  daily_demand: daily,
  days_cover: available / daily,
  state: "ok",
});
const cover = [
  row(1, "Warehouse A", "east", 120, 2),
  row(2, "Warehouse B", "central", 12, 6),
  row(3, "Warehouse C", "west", 45, 3),
];
const proposal: Proposal = {
  source_warehouse_id: 1,
  source_name: "Warehouse A",
  destination_warehouse_id: 2,
  destination_name: "Warehouse B",
  quantity: 60,
  destination_need: 84,
  source_surplus: 60,
  source_protection: 60,
  destination_inbound: 0,
  transit_days: 2,
  lots: [{ lot_id: 101, lot_code: "M-101", quantity: 60 }],
  note: "Advisory upper limit from a simple rule. Stock is checked again when you approve.",
};
const signal: LotSignal = {
  lot_id: 17,
  lot_code: "B17",
  lot_status: "active",
  product_id: 2,
  product_name: "Travel Charger",
  delivered: 80,
  defects: 12,
  rate: 0.15,
  other_delivered: 400,
  other_defects: 8,
  other_rate: 0.02,
  verdict: "investigate",
  reason:
    "12 of 80 delivered units came back for a defect-related reason, against 8 of 400 in this product's other lots. This is a reason to investigate, not proof of a defect.",
};
const base = {
  owner: null,
  opened_at: "2026-10-22T13:40:00Z",
  evaluated_at: NOW,
  next_evaluation_at: "2026-10-23T14:00:00Z",
  condition_active: true,
  lot_id: null,
  lot_code: null,
} as const;
const mouse = {
  product_id: 1,
  product_name: "Wireless Mouse",
  sku: "DEMO-MOUSE",
};

const alerts: AlertDetail[] = [
  {
    ...base,
    ...mouse,
    alert_id: 1,
    alert_type: "warehouse_imbalance",
    severity: "critical",
    stage: "open",
    warehouse_id: 2,
    warehouse_name: "Warehouse B",
    headline: "Warehouse B has 2 days of stock while Warehouse A has 60",
    evidence: {
      rule: "Imbalance",
      reason:
        "Orders are being delivered mostly to the central region, but most of the stock is in the east.",
      window: window28,
      sample_size: 132,
      sample_label: "orders delivered to this region",
      threshold:
        "Low below 8 days (5 delivery + 3 spare). Source must hold more than 30 days.",
      cover,
      proposal,
    },
    history: [entry("alert_opened", 1, null, null, "2026-10-22T13:40:00Z")],
  },
  {
    ...base,
    ...mouse,
    alert_id: 2,
    alert_type: "low_stock_risk",
    severity: "critical",
    stage: "acknowledged",
    owner: "manager@demo.test",
    warehouse_id: 2,
    warehouse_name: "Warehouse B",
    headline: "Warehouse B has about 2 days of stock left",
    evidence: {
      rule: "Low stock",
      reason: "12 units available ÷ 6 units per day = 2 days of stock.",
      window: window28,
      sample_size: 132,
      sample_label: "orders delivered to this region",
      threshold: "Below 8 days (5 delivery + 3 spare)",
      cover,
    },
    history: [
      entry("alert_opened", 2, null, null, "2026-10-22T13:40:00Z"),
      entry("alert_acknowledged", 2),
    ],
  },
  {
    ...base,
    alert_id: 3,
    alert_type: "lot_quality_review",
    severity: "warning",
    stage: "open",
    product_id: 2,
    product_name: "Travel Charger",
    sku: "DEMO-CHARGER",
    warehouse_id: null,
    warehouse_name: null,
    lot_id: 17,
    lot_code: "B17",
    headline: "Lot B17: 15% defect-related returns, against 2% in other lots",
    evidence: {
      rule: "Possible bad lot",
      reason: signal.reason,
      window: cohort,
      sample_size: 80,
      sample_label: "delivered units in this lot",
      threshold:
        "At least 50 delivered and 5 defect returns, 3× the other lots and 5 points higher",
      quality: signal,
    },
    history: [entry("alert_opened", 3, null, null, "2026-10-22T13:40:00Z")],
  },
  {
    ...base,
    alert_id: 4,
    alert_type: "slow_moving",
    severity: "info",
    stage: "open",
    product_id: 3,
    product_name: "Monitor Light",
    sku: "DEMO-LIGHT",
    warehouse_id: 3,
    warehouse_name: "Warehouse C",
    headline: "Warehouse C: 34 units with no sales in 120 days",
    evidence: {
      rule: "Slow stock",
      reason:
        "Oldest lot received 210 days ago. Last sale from this warehouse was 120 days ago.",
      window: { from: "2026-07-24T14:00:00Z", to: NOW, days: 90 },
      sample_size: 34,
      sample_label: "units available",
      threshold: "Received over 90 days ago, and no sales in 90 days",
    },
    history: [entry("alert_opened", 4, null, null, "2026-10-22T13:40:00Z")],
  },
];
const lotDetail: LotDetail = {
  signal,
  window: cohort,
  case: null,
  history: [],
  balances: [
    {
      warehouse_id: 1,
      warehouse_name: "Warehouse A",
      on_hand: 40,
      reserved: 6,
      unavailable: 2,
      available: 32,
    },
    {
      warehouse_id: 2,
      warehouse_name: "Warehouse B",
      on_hand: 18,
      reserved: 3,
      unavailable: 1,
      available: 14,
    },
    {
      warehouse_id: 3,
      warehouse_name: "Warehouse C",
      on_hand: 0,
      reserved: 0,
      unavailable: 0,
      available: 0,
    },
  ],
  returns: [
    { reason: "damaged_on_arrival", outcome: "damaged", units: 8 },
    { reason: "defective", outcome: "quarantine", units: 4 },
  ],
  open_allocations: [
    {
      order_id: 5012,
      warehouse_name: "Warehouse A",
      units: 4,
      customer: "Sample Customer 1",
    },
    {
      order_id: 5019,
      warehouse_name: "Warehouse A",
      units: 2,
      customer: "Sample Customer 2",
    },
    {
      order_id: 5023,
      warehouse_name: "Warehouse B",
      units: 3,
      customer: "Sample Customer 3",
    },
  ],
  open_transfers: [],
  shipped: [
    {
      shipment_id: 880,
      order_id: 4711,
      customer: "Sample Customer 4",
      units: 2,
      delivered_at: "2026-08-30T15:00:00Z",
    },
    {
      shipment_id: 874,
      order_id: 4688,
      customer: "Sample Customer 5",
      units: 1,
      delivered_at: "2026-08-28T11:00:00Z",
    },
    {
      shipment_id: 861,
      order_id: 4640,
      customer: "Sample Customer 6",
      units: 3,
      delivered_at: "2026-08-21T09:00:00Z",
    },
  ],
  shipped_total: 51,
};
const transfers: TransferRow[] = [];
const clone = <T>(value: T): T => structuredClone(value);
const find = (id: number) => {
  const a = alerts.find((x) => x.alert_id === id);
  if (!a) throw new Error("Alert not found");
  return a;
};
const active = (a: AlertSummary) =>
  a.stage !== "resolved" && a.stage !== "dismissed";

export const mockApi: ManagerApi = {
  illustrative: true,
  login: async (email) => ({ token: "mock", email }),
  async overview() {
    const units = [
      [1, "A", "east", 520, 48, 14],
      [2, "B", "central", 310, 92, 9],
      [3, "C", "west", 405, 37, 6],
    ] as const;
    const live = alerts.filter(active);
    return clone({
      as_of: NOW,
      last_scan_at: NOW,
      actions_waiting: live.filter((a) => a.stage !== "actioned").length,
      warehouses: units.map(
        ([id, code, region, on_hand, reserved, unavailable]) => ({
          warehouse_id: id,
          code,
          name: `Warehouse ${code}`,
          region,
          on_hand,
          reserved,
          unavailable,
          available: on_hand - reserved - unavailable,
          inbound: transfers
            .filter(() => id === 2)
            .reduce((n, t) => n + t.units, 0),
          active_alerts: live.filter((a) => a.warehouse_id === id).length,
        }),
      ),
      counts: live.map((a) => ({
        alert_type: a.alert_type,
        severity: a.severity,
        count: 1,
      })),
    });
  },
  scan: async () => ({
    opened: 0,
    updated: alerts.filter(active).length,
    cleared: 0,
  }),
  alerts: async (f) =>
    clone(
      alerts.filter(
        (a) => (!f.type || a.alert_type === f.type) && (!f.active || active(a)),
      ),
    ),
  alert: async (id) => clone(find(id)),
  managers: async () => [
    { user_id: "m1", email: "manager@demo.test" },
    { user_id: "m2", email: "manager2@demo.test" },
  ],
  async act(id, action, body) {
    const a = find(id);
    if (action === "acknowledge") {
      a.stage = "acknowledged";
      a.owner = "manager@demo.test";
    }
    if (action === "assign")
      a.owner =
        body.user_id === "m2" ? "manager2@demo.test" : "manager@demo.test";
    if (action === "reassess") a.stage = "reassessed";
    if (action === "resolve") {
      if (!body.accept_mitigation)
        throw new Error(
          "The condition is still active. Accept the fix in place to resolve it.",
        );
      a.stage = "resolved";
    }
    if (action === "dismiss") a.stage = "dismissed";
    a.history.push(
      entry(
        `alert_${action === "assign" ? "assigned" : action === "resolve" ? "resolved" : action === "dismiss" ? "dismissed" : action === "reassess" ? "reassessed" : "acknowledged"}`,
        id,
        body,
      ),
    );
    return clone(a);
  },
  async approve(id, quantity, note) {
    const a = find(id);
    const p = a.evidence.proposal;
    if (
      !p ||
      quantity < 1 ||
      quantity > Math.min(p.destination_need, p.source_surplus)
    )
      throw new Error("Choose a quantity within the current limit.");
    a.stage = "actioned";
    a.owner = "manager@demo.test";
    a.evidence.approval = { state: "done", transfer_id: 301, quantity };
    a.history.push(
      entry("transfer_approved", id, { quantity, note, transfer_id: 301 }),
    );
    transfers.push({
      transfer_id: 301,
      status: "approved",
      route: "Warehouse A → Warehouse B",
      units: quantity,
      received: 0,
      created_at: NOW,
    });
    return clone(a);
  },
  async reject(id, reason) {
    const a = find(id);
    a.stage = "dismissed";
    a.history.push(entry("transfer_rejected", id, { reason }));
    return clone(a);
  },
  transfers: async () => clone(transfers),
  lots: async () =>
    clone([
      signal,
      {
        ...signal,
        lot_id: 18,
        lot_code: "B18",
        lot_status: "active",
        delivered: 22,
        defects: 3,
        rate: 3 / 22,
        verdict: "low_sample",
        reason:
          "Only 22 delivered units. At least 50 are needed before comparing.",
      },
      {
        ...signal,
        lot_id: 16,
        lot_code: "B16",
        lot_status: "active",
        delivered: 210,
        defects: 4,
        rate: 4 / 210,
        verdict: "normal",
        reason: "Close to this product's other lots.",
      },
    ]),
  async lot(id) {
    if (id !== 17) throw new Error("The mockup only includes lot B17.");
    return clone(lotDetail);
  },
  async quarantine(id, reason) {
    for (const b of lotDetail.balances) {
      b.unavailable += b.available;
      b.available = 0;
    }
    signal.lot_status = lotDetail.signal.lot_status = "quarantined";
    lotDetail.case = {
      case_code: "Q-17-DEMO",
      status: "contained",
      reason,
      opened_at: NOW,
    };
    lotDetail.history.push(
      entry(
        "lot_quarantined",
        id,
        { reason, held_units: 46, reserved_units: 9 },
        "manager@demo.test",
        NOW,
        "lot",
      ),
    );
    const a = find(3);
    a.stage = "actioned";
    a.history.push(entry("lot_quarantined", 3, { reason }));
    return clone(lotDetail);
  },
  async reallocate(id, reason) {
    throw new Error("Use live mode to reallocate real reservations.");
  },
  async release() {
    throw new Error("Not part of the mockup.");
  },
  audit: async () =>
    clone(
      [...alerts.flatMap((a) => a.history), ...lotDetail.history].sort(
        (x, y) => y.audit_id - x.audit_id,
      ),
    ),
};
