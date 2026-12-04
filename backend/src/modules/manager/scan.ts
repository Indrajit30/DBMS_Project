import type { PoolClient } from "pg";
import { readLotSignals } from "./lots.js";
import { lowStock, lowStockDays, recommend, slowMoving } from "./rules.js";
import { RULES } from "./settings.js";
import { daysBetween, readSnapshot, toProposal, type Product, type Snapshot } from "./snapshot.js";

export type Finding = {
  key: string; alert_type: string; severity: "info" | "warning" | "critical";
  product_id: number; warehouse_id: number | null; lot_id: number | null; evidence: Record<string, unknown>;
};
const round = (n: number) => Math.round(n * 10) / 10;
const word = (n: number) => `${round(n)} day${round(n) === 1 ? "" : "s"}`;

export async function findProductRisks(db: PoolClient, s: Snapshot, product: Product): Promise<Finding[]> {
  const found: Finding[] = [];
  const window = { from: s.from.toISOString(), to: s.asOf.toISOString(), days: RULES.demandWindowDays };
  const lowText = `Low below ${lowStockDays} days (${RULES.leadTimeDays} delivery + ${RULES.bufferDays} spare)`;
  for (const place of product.places) {
    const scope = { product_id: product.product_id, warehouse_id: place.warehouse_id, lot_id: null };
    const key = (type: string) => `manager:${type}:p${product.product_id}:w${place.warehouse_id}`;
    const level = lowStock(place);
    if (level) {
      const common = { window, sample_size: place.orders, sample_label: "orders delivered to this region", cover: product.places };
      found.push({ key: key("low_stock_risk"), alert_type: "low_stock_risk", severity: level, ...scope, evidence: {
        ...common, rule: "Low stock", threshold: lowText,
        headline: `${place.warehouse_name} has about ${word(place.days_cover!)} of stock left`,
        reason: `${place.available} units available ÷ ${round(place.daily_demand!)} units per day = ${word(place.days_cover!)} of stock.`,
      } });
      const math = recommend(product.places, place.warehouse_id);
      const proposal = math && await toProposal(db, product, math);
      if (math && proposal) {
        const source = product.places.find((p) => p.warehouse_id === math.source_warehouse_id)!;
        const has = source.days_cover === null ? `${source.available} units and no recent demand` : word(source.days_cover);
        found.push({ key: key("warehouse_imbalance"), alert_type: "warehouse_imbalance", severity: level, ...scope, evidence: {
          ...common, proposal, rule: "Imbalance", threshold: `${lowText}. Source keeps ${RULES.sourceProtectionDays} days.`,
          headline: `${place.warehouse_name} has ${word(place.days_cover!)} of stock while ${source.warehouse_name} has ${has}`,
          reason: `Customers in the ${place.region} region order ${round(place.daily_demand!)} units per day, but spare stock is at ${source.warehouse_name}.`,
        } });
      }
    }
    const oldest = product.oldest.get(place.warehouse_id), sale = product.lastSale.get(place.warehouse_id);
    const age = oldest ? daysBetween(oldest, s.asOf) : 0, idle = sale ? daysBetween(sale, s.asOf) : null;
    // Without this much recorded history we cannot know that nothing sold.
    if (s.historyDays > RULES.slowMovingDays && slowMoving({ available: place.available, oldest_received_days: age, days_since_sale: idle })) {
      found.push({ key: key("slow_moving"), alert_type: "slow_moving", severity: "info", ...scope, evidence: {
        rule: "Slow stock", threshold: `Received over ${RULES.slowMovingDays} days ago, and no sales in ${RULES.slowMovingDays} days`,
        window: { from: new Date(s.asOf.getTime() - RULES.slowMovingDays * 86_400_000).toISOString(), to: s.asOf.toISOString(), days: RULES.slowMovingDays },
        sample_size: place.available, sample_label: "units available",
        headline: `${place.warehouse_name}: ${place.available} units with no sales in ${idle === null ? `${RULES.slowMovingDays} days` : `${idle} days`}`,
        reason: `Oldest lot received ${age} days ago. ${idle === null ? "No sale is recorded from this warehouse." : `Last sale from this warehouse was ${idle} days ago.`}`,
      } });
    }
  }
  return found;
}

export async function findLotRisks(db: PoolClient, productId?: number): Promise<Finding[]> {
  const { window, signals } = await readLotSignals(db, productId ? { productId } : {});
  const q = RULES.quality;
  return signals.filter((l) => l.verdict === "investigate").map((l) => ({
    key: `manager:lot_quality_review:l${l.lot_id}`, alert_type: "lot_quality_review", severity: "warning" as const,
    product_id: l.product_id, warehouse_id: null, lot_id: l.lot_id,
    evidence: {
      rule: "Possible bad lot", reason: l.reason, quality: l,
      threshold: `At least ${q.minDelivered} delivered and ${q.minDefects} defect returns, ${q.rateMultiple}× the other lots and ${q.rateGap * 100} points higher`,
      window: { from: window.from.toISOString(), to: window.to.toISOString(), days: window.days },
      sample_size: l.delivered, sample_label: "delivered units in this lot",
      headline: `Lot ${l.lot_code}: ${round(l.rate! * 100)}% defect-related returns, against ${round(l.other_rate! * 100)}% in other lots`,
    },
  }));
}

/** Inserts new alerts and refreshes existing ones. The partial unique index allows one active alert per key. */
export async function saveFindings(db: PoolClient, findings: Finding[], actor: string, asOf: Date) {
  const stamp = { condition_active: true, evaluated_at: new Date().toISOString(), data_as_of: asOf.toISOString(), next_evaluation_at: new Date(Date.now() + RULES.reevaluateHours * 3_600_000).toISOString() };
  const rows = findings.map((f) => ({ ...f, evidence: { ...f.evidence, ...stamp } }));
  const saved = await db.query(
    `INSERT INTO alerts(alert_type,severity,product_id,warehouse_id,lot_id,dedupe_key,evidence)
     SELECT f.alert_type,f.severity,f.product_id,f.warehouse_id,f.lot_id,f.key,f.evidence
       FROM jsonb_to_recordset($1::jsonb) AS f(key text,alert_type text,severity text,product_id bigint,warehouse_id bigint,lot_id bigint,evidence jsonb)
      WHERE EXISTS (SELECT 1 FROM alerts a WHERE a.dedupe_key=f.key AND a.status IN ('open','acknowledged'))
         OR NOT EXISTS (SELECT 1 FROM alerts a WHERE a.dedupe_key=f.key AND a.status='dismissed'
              AND a.resolved_at>now()-make_interval(days => $2) AND NOT (f.severity='critical' AND a.severity<>'critical'))
      ORDER BY f.key
     ON CONFLICT (dedupe_key) WHERE status IN ('open','acknowledged')
     DO UPDATE SET severity=EXCLUDED.severity, evidence=(alerts.evidence - 'proposal') || EXCLUDED.evidence
     RETURNING alert_id::float8 AS alert_id,(xmax=0) AS opened`, [JSON.stringify(rows), RULES.dismissQuietDays]);
  const opened = saved.rows.filter((r) => r.opened).map((r) => r.alert_id);
  await db.query(
    `INSERT INTO audit_log(actor_user_id,entity_type,entity_id,action,after_data)
     SELECT NULL,'alert',id,'alert_opened',jsonb_build_object('started_by',$2::text) FROM unnest($1::bigint[]) id`, [opened, actor]);
  return { opened: opened.length, updated: saved.rows.length - opened.length };
}

/** Marks active alerts whose problem is gone. A person still decides whether to resolve them. */
export async function clearMissing(db: PoolClient, keys: string[], productId: number | null = null) {
  const cleared = await db.query(
    `UPDATE alerts SET evidence=(evidence - 'proposal') || jsonb_build_object('condition_active',false,'evaluated_at',now())
      WHERE status IN ('open','acknowledged') AND dedupe_key LIKE 'manager:%' AND NOT (dedupe_key=ANY($1::text[])) AND ($2::bigint IS NULL OR product_id=$2)
        AND COALESCE((evidence->>'condition_active')::boolean,true)`, [keys, productId]);
  return cleared.rowCount ?? 0;
}

const lock = (db: PoolClient) => db.query("SELECT pg_advisory_xact_lock(hashtextextended('manager:scan',0))");
export async function runScan(db: PoolClient, actor: string) {
  await lock(db);
  const s = await readSnapshot(db);
  const findings: Finding[] = [];
  for (const p of s.products) findings.push(...await findProductRisks(db, s, p));
  findings.push(...await findLotRisks(db));
  const saved = await saveFindings(db, findings, actor, s.asOf);
  const cleared = await clearMissing(db, findings.map((f) => f.key));
  return { ...saved, cleared, as_of: s.asOf.toISOString(), unmapped_demand_units: s.unmappedUnits };
}
/** Same rules for one product, used when a manager reassesses or resolves an alert. */
export async function rescanProduct(db: PoolClient, productId: number, actor: string) {
  await lock(db);
  const s = await readSnapshot(db, productId);
  const findings = [...(s.products[0] ? await findProductRisks(db, s, s.products[0]) : []), ...await findLotRisks(db, productId)];
  await saveFindings(db, findings, actor, s.asOf);
  await clearMissing(db, findings.map((f) => f.key), productId);
}
