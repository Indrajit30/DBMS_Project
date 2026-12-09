import { managerPurchases } from "../replenishment/routes.js";
import { config } from "../../config.js";
import { readOperations } from "./operations.js";
import { createBriefingService } from "./briefing.js";
import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRoles } from "../../auth/middleware.js";
import { pool } from "../../db/pool.js";
import { actOnAlert, auditTrail, listAlerts, readAlert } from "./alerts.js";
import { readLotSignals } from "./lots.js";
import {
  quarantineLot,
  readLot,
  releaseLot,
  sweepQuarantined,
  reallocateQuarantined,
} from "./quarantine.js";
import { runScan } from "./scan.js";
import { asOfDate } from "./snapshot.js";
import { idempotencyKey, parse, positive, transaction } from "./support.js";
import { approveTransfer, listTransfers, rejectTransfer } from "./transfers.js";

const brief = createBriefingService({
  apiKey: config.GEMINI_API_KEY,
  model: config.GEMINI_MODEL,
});
const text = z.string().trim().min(1).max(500);
const limit = z.coerce.number().int().min(1).max(100).default(50);
const bodies = {
  acknowledge: z.object({ note: text.optional() }).strict(),
  assign: z.object({ user_id: z.string().uuid() }).strict(),
  reassess: z.object({}).strict(),
  resolve: z
    .object({ note: text, accept_mitigation: z.boolean().optional() })
    .strict(),
  dismiss: z.object({ reason: text }).strict(),
} as const;

export function createManagerRouter(): Router {
  const router = Router();
  // Every route below needs an active manager, checked against the database on each request.
  router.use(requireAuth, requireRoles("manager"));

  router.use("/purchases", managerPurchases);
  router.get("/operations", async (_req, res) => {
    res.json({ data: await readOperations() });
  });
  router.post("/briefing", async (_req, res) => {
    res.json({ data: await brief(await readOperations()) });
  });

  router.get("/overview", async (_req, res) => {
    const [asOf, warehouses, counts, meta] = await Promise.all([
      asOfDate(pool),
      pool.query(`SELECT w.warehouse_id::float8 AS warehouse_id,w.code,w.name,w.region,COALESCE(b.on_hand,0)::int AS on_hand,COALESCE(b.reserved,0)::int AS reserved,
          COALESCE(b.unavailable,0)::int AS unavailable,COALESCE(b.available,0)::int AS available,
          COALESCE((SELECT sum(i.quantity-i.received_quantity) FROM transfers t JOIN transfer_items i USING(transfer_id) WHERE t.destination_warehouse_id=w.warehouse_id AND t.status IN ('in_transit','partially_received')),0)::int AS inbound,
          (SELECT count(*) FROM alerts a WHERE a.warehouse_id=w.warehouse_id AND a.status IN ('open','acknowledged') AND a.dedupe_key LIKE 'manager:%')::int AS active_alerts
        FROM warehouses w LEFT JOIN (SELECT b.warehouse_id,sum(b.on_hand) AS on_hand,sum(b.reserved) AS reserved,sum(b.unavailable) AS unavailable,
            sum(b.available) FILTER (WHERE l.status='active' AND (l.expires_on IS NULL OR l.expires_on>=CURRENT_DATE)) AS available
          FROM inventory_balances b JOIN lots l USING(lot_id) GROUP BY 1) b USING(warehouse_id) WHERE w.is_active ORDER BY 1`),
      pool.query(
        "SELECT alert_type,severity,count(*)::int AS count FROM alerts WHERE status IN ('open','acknowledged') AND dedupe_key LIKE 'manager:%' GROUP BY 1,2 ORDER BY 1,2",
      ),
      pool.query(`SELECT max(evidence->>'evaluated_at') AS last_scan_at,
          count(*) FILTER (WHERE status IN ('open','acknowledged') AND COALESCE(evidence->>'stage','')<>'actioned')::int AS waiting FROM alerts WHERE dedupe_key LIKE 'manager:%'`),
    ]);
    res.json({
      data: {
        as_of: asOf,
        warehouses: warehouses.rows,
        counts: counts.rows,
        last_scan_at: meta.rows[0].last_scan_at,
        actions_waiting: meta.rows[0].waiting,
      },
    });
  });
  router.post("/scan", async (req, res) => {
    const key = idempotencyKey(req.header("Idempotency-Key"));
    await sweepQuarantined(req.auth!, key);
    res.json({
      data: await transaction((db) => runScan(db, req.auth!.userId)),
      request_id: req.requestId,
    });
  });

  router.get("/alerts", async (req, res) => {
    const q = parse(
      z.object({
        type: z
          .enum([
            "low_stock_risk",
            "slow_moving",
            "warehouse_imbalance",
            "lot_quality_review",
          ])
          .optional(),
        active: z.enum(["true", "false"]).optional(),
        limit,
        cursor: z.string().max(40).optional(),
      }),
      req.query,
    );
    res.json(await listAlerts({ ...q, active: q.active === "true" }));
  });
  router.get("/alerts/:id", async (req, res) => {
    res.json({ data: await readAlert(positive(req.params.id)) });
  });
  for (const action of Object.keys(bodies) as (keyof typeof bodies)[]) {
    router.post(`/alerts/:id/${action}`, async (req, res) => {
      const id = positive(req.params.id),
        body = parse(bodies[action], req.body),
        key = idempotencyKey(req.header("Idempotency-Key"));
      res.json({
        data: await actOnAlert(req.auth!, id, action, body, key),
        request_id: req.requestId,
      });
    });
  }
  router.get("/managers", async (_req, res) => {
    res.json({
      data: (
        await pool.query(
          "SELECT user_id,email FROM users WHERE role='manager' AND status='active' ORDER BY email LIMIT 100",
        )
      ).rows,
    });
  });

  router.get("/transfers", async (_req, res) => {
    res.json({ data: await listTransfers() });
  });
  router.post("/transfers/:alertId/approve", async (req, res) => {
    const id = positive(req.params.alertId),
      key = idempotencyKey(req.header("Idempotency-Key"));
    const body = parse(
      z
        .object({
          quantity: z.number().int().positive().max(2147483647),
          note: z.string().trim().max(500).default(""),
        })
        .strict(),
      req.body,
    );
    res.json({
      data: await approveTransfer(req.auth!, id, body.quantity, body.note, key),
      request_id: req.requestId,
    });
  });
  router.post("/transfers/:alertId/reject", async (req, res) => {
    const id = positive(req.params.alertId),
      key = idempotencyKey(req.header("Idempotency-Key")),
      body = parse(z.object({ reason: text }).strict(), req.body);
    res.json({
      data: await rejectTransfer(req.auth!, id, body.reason, key),
      request_id: req.requestId,
    });
  });

  router.get("/quality/lots", async (_req, res) => {
    const { signals } = await readLotSignals(pool);
    const order = {
      investigate: 0,
      no_comparison: 1,
      low_sample: 2,
      normal: 3,
    } as Record<string, number>;
    const shown = signals
      .filter((s) => s.delivered > 0 || s.lot_status === "quarantined")
      .sort(
        (a, b) =>
          order[a.verdict]! - order[b.verdict]! ||
          (b.rate ?? 0) - (a.rate ?? 0) ||
          a.lot_id - b.lot_id,
      );
    res.json({ data: shown.slice(0, 100) });
  });
  router.get("/quality/lots/:id", async (req, res) => {
    res.json({ data: await readLot(positive(req.params.id)) });
  });
  router.post("/quality/lots/:id/quarantine", async (req, res) => {
    const id = positive(req.params.id),
      key = idempotencyKey(req.header("Idempotency-Key"));
    const body = parse(
      z.object({ reason: text, evidence_reviewed: z.literal(true) }).strict(),
      req.body,
    );
    res.json({
      data: await quarantineLot(req.auth!, id, body.reason, key),
      request_id: req.requestId,
    });
  });
  router.post("/quality/lots/:id/reallocate", async (req, res) => {
    const id = positive(req.params.id),
      key = idempotencyKey(req.header("Idempotency-Key")),
      body = parse(z.object({ reason: text }).strict(), req.body);
    res.json({
      data: await reallocateQuarantined(req.auth!, id, body.reason, key),
      request_id: req.requestId,
    });
  });
  router.post("/quality/lots/:id/release", async (req, res) => {
    const id = positive(req.params.id),
      key = idempotencyKey(req.header("Idempotency-Key")),
      body = parse(z.object({ reason: text }).strict(), req.body);
    res.json({
      data: await releaseLot(req.auth!, id, body.reason, key),
      request_id: req.requestId,
    });
  });
  router.get("/audit", async (req, res) => {
    const q = parse(
      z.object({
        limit,
        cursor: z.coerce.number().int().positive().optional(),
      }),
      req.query,
    );
    res.json(await auditTrail(q.limit, q.cursor ?? null));
  });
  return router;
}
export const managerRouter = createManagerRouter();
