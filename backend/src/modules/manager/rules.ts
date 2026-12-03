import { RULES } from "./settings.js";

/** Pure risk rules: no database and no clock, so each one can be tested on its own. */
export type CoverState = "ok" | "insufficient_history" | "no_recent_demand";
export type Cover = { daily_demand: number | null; days_cover: number | null; state: CoverState };

/** Days of stock is a planning guide. It is not a stockout probability. */
export function cover(available: number, units: number, orders: number, historyDays: number): Cover {
  if (historyDays < RULES.demandWindowDays) return { daily_demand: null, days_cover: null, state: "insufficient_history" };
  if (units <= 0) return { daily_demand: 0, days_cover: null, state: "no_recent_demand" };
  if (orders < RULES.minOrders) return { daily_demand: null, days_cover: null, state: "insufficient_history" };
  const daily = units / RULES.demandWindowDays;
  return { daily_demand: daily, days_cover: available / daily, state: "ok" };
}

export const lowStockDays = RULES.leadTimeDays + RULES.bufferDays;
export function lowStock(c: Cover): "critical" | "warning" | null {
  if (c.state !== "ok" || c.days_cover === null || c.days_cover >= lowStockDays) return null;
  return c.days_cover < RULES.leadTimeDays ? "critical" : "warning";
}

export type Position = Cover & { warehouse_id: number; available: number; inbound: number };
export type TransferMath = {
  source_warehouse_id: number; destination_warehouse_id: number; quantity: number;
  destination_need: number; source_surplus: number; source_protection: number; destination_inbound: number; transit_days: number;
};

/** Units a warehouse can give away. Zero when demand is unknown, so we never drain a place we cannot judge. */
export function surplus(p: Position): { protection: number; surplus: number } {
  if (p.state === "insufficient_history") return { protection: p.available, surplus: 0 };
  const protection = p.state === "no_recent_demand" ? RULES.sourceFloorUnits : Math.ceil(p.daily_demand! * RULES.sourceProtectionDays);
  return { protection, surplus: Math.max(0, p.available - protection) };
}

/** Advisory limit: min(destination need, source surplus). `available` already excludes reserved and unavailable units. */
export function transferBetween(source: Position, destination: Position): TransferMath | null {
  if (source.warehouse_id === destination.warehouse_id || destination.state !== "ok") return null;
  const target = destination.daily_demand! * (RULES.targetCoverDays + RULES.transitDays);
  const need = Math.max(0, Math.ceil(target - destination.available - destination.inbound));
  const spare = surplus(source);
  const quantity = Math.min(need, spare.surplus);
  if (quantity <= 0) return null;
  return {
    source_warehouse_id: source.warehouse_id, destination_warehouse_id: destination.warehouse_id, quantity,
    destination_need: need, source_surplus: spare.surplus, source_protection: spare.protection,
    destination_inbound: destination.inbound, transit_days: RULES.transitDays,
  };
}

/** Picks the source with the most spare stock. Ties go to the lowest warehouse ID. */
export function recommend(positions: Position[], destinationId: number): TransferMath | null {
  const destination = positions.find((p) => p.warehouse_id === destinationId);
  if (!destination || !lowStock(destination)) return null;
  return positions.map((p) => transferBetween(p, destination)).filter((t): t is TransferMath => t !== null)
    .sort((a, b) => b.source_surplus - a.source_surplus || a.source_warehouse_id - b.source_warehouse_id)[0] ?? null;
}

/** Oldest lots first, the same order the customer module uses. */
export function splitLots<T extends { lot_id: number; lot_code: string; available: number }>(lots: T[], quantity: number) {
  const chosen: { lot_id: number; lot_code: string; quantity: number }[] = [];
  let left = quantity;
  for (const lot of lots) {
    const take = Math.min(left, lot.available);
    if (take > 0) chosen.push({ lot_id: lot.lot_id, lot_code: lot.lot_code, quantity: take });
    left -= take;
    if (left <= 0) break;
  }
  return left <= 0 ? chosen : null;
}

export type SlowInput = { available: number; oldest_received_days: number; days_since_sale: number | null };
/** New stock with no sales yet is not slow stock. It must also be old enough. */
export function slowMoving(s: SlowInput): boolean {
  return s.available > 0 && s.oldest_received_days > RULES.slowMovingDays && (s.days_since_sale === null || s.days_since_sale > RULES.slowMovingDays);
}

export type LotCounts = { delivered: number; defects: number; other_delivered: number; other_defects: number };
export type Verdict = "investigate" | "normal" | "low_sample" | "no_comparison";
/** Flags a lot for a person to look at. It never says a lot is defective. */
export function lotVerdict(c: LotCounts): { verdict: Verdict; rate: number | null; other_rate: number | null; reason: string } {
  const q = RULES.quality;
  const rate = c.delivered > 0 ? c.defects / c.delivered : null;
  const other_rate = c.other_delivered > 0 ? c.other_defects / c.other_delivered : null;
  if (c.delivered < q.minDelivered) return { verdict: "low_sample", rate, other_rate, reason: `Only ${c.delivered} delivered units. At least ${q.minDelivered} are needed.` };
  if (c.other_delivered < q.minComparatorDelivered) return { verdict: "no_comparison", rate, other_rate, reason: `This product's other lots have only ${c.other_delivered} delivered units, so there is nothing fair to compare.` };
  const high = c.defects >= q.minDefects && rate! >= other_rate! * q.rateMultiple && rate! - other_rate! >= q.rateGap;
  return high
    ? { verdict: "investigate", rate, other_rate, reason: `${c.defects} of ${c.delivered} delivered units came back for a defect-related reason, against ${c.other_defects} of ${c.other_delivered} in this product's other lots. This is a reason to investigate, not proof of a defect.` }
    : { verdict: "normal", rate, other_rate, reason: "Close to this product's other lots, or too few defect-related returns to stand out." };
}

export type Stage = "open" | "acknowledged" | "actioned" | "reassessed" | "resolved" | "dismissed";
const NEXT: Record<Stage, Stage[]> = {
  open: ["acknowledged", "actioned", "reassessed", "resolved", "dismissed"],
  acknowledged: ["actioned", "reassessed", "resolved", "dismissed"],
  actioned: ["reassessed", "resolved", "dismissed"],
  reassessed: ["actioned", "reassessed", "resolved", "dismissed"],
  resolved: [], dismissed: [],
};
export const canMove = (from: Stage, to: Stage) => NEXT[from].includes(to);
/** The shared alerts table has four statuses, so the two extra stages are stored in evidence.stage. */
export const statusFor = (stage: Stage) => stage === "actioned" || stage === "reassessed" ? "acknowledged" : stage;
