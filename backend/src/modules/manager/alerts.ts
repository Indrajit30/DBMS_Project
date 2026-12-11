import type { Pool, PoolClient } from "pg";
import { pool } from "../../db/pool.js";
import { ApiError } from "../../shared/errors.js";
import type { AuthenticatedUser } from "../../shared/types.js";
import { canMove, statusFor, type Stage } from "./rules.js";
import { rescanProduct } from "./scan.js";
import { audit, conflict, notFound, once, transaction } from "./support.js";

type Db = Pool | PoolClient;
export const STAGE =
  "COALESCE(CASE WHEN a.status='acknowledged' THEN a.evidence->>'stage' END,a.status)";
const COLUMNS = `a.alert_id::float8 AS alert_id,a.alert_type,a.severity,${STAGE} AS stage,COALESCE(a.evidence->>'headline',a.alert_type) AS headline,
  a.product_id::float8 AS product_id,p.name AS product_name,p.sku,a.warehouse_id::float8 AS warehouse_id,w.name AS warehouse_name,
  a.lot_id::float8 AS lot_id,l.lot_code,u.email AS owner,a.opened_at,a.evidence->>'evaluated_at' AS evaluated_at,
  a.evidence->>'next_evaluation_at' AS next_evaluation_at,COALESCE((a.evidence->>'condition_active')::boolean,true) AS condition_active`;
const FROM = `FROM alerts a LEFT JOIN products p USING(product_id) LEFT JOIN warehouses w ON w.warehouse_id=a.warehouse_id
  LEFT JOIN lots l ON l.lot_id=a.lot_id LEFT JOIN users u ON u.user_id=a.assigned_to`;
const RANK =
  "CASE a.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END";

export async function listAlerts(f: {
  type?: string | undefined;
  active?: boolean | undefined;
  limit: number;
  cursor?: string | undefined;
}) {
  const at = f.cursor ? /^(\d):(\d+)$/.exec(f.cursor) : null;
  if (f.cursor && !at)
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid cursor");
  // Only alerts created by these rules. Randomly generated demo alerts carry no real evidence.
  const rows = (
    await pool.query(
      `SELECT ${COLUMNS},${RANK} AS rank ${FROM}
      WHERE a.dedupe_key LIKE 'manager:%' AND ($1::text IS NULL OR a.alert_type=$1)
        AND (NOT $2::boolean OR a.status IN ('open','acknowledged'))
        AND ($3::int IS NULL OR (${RANK},-a.alert_id)>($3::int,-$4::bigint))
      ORDER BY rank,a.alert_id DESC LIMIT $5`,
      [
        f.type ?? null,
        f.active ?? false,
        at ? Number(at[1]) : null,
        at ? at[2] : null,
        f.limit + 1,
      ],
    )
  ).rows;
  const more = rows.length > f.limit;
  const data = rows.slice(0, f.limit);
  const last = data.at(-1);
  return {
    data: data.map(({ rank: _rank, ...row }) => row),
    page: {
      limit: f.limit,
      next_cursor: more && last ? `${last.rank}:${last.alert_id}` : null,
    },
  };
}

const HISTORY = `SELECT g.audit_id::float8 AS audit_id,g.action,u.email AS actor,g.occurred_at,g.entity_type,g.entity_id::float8 AS entity_id,
  g.after_data - 'fingerprint' AS detail FROM audit_log g LEFT JOIN users u ON u.user_id=g.actor_user_id`;
export async function history(db: Db, entity: string, id: number) {
  return (
    await db.query(
      `${HISTORY} WHERE g.entity_type=$1 AND g.entity_id=$2 ORDER BY g.audit_id DESC LIMIT 50`,
      [entity, id],
    )
  ).rows;
}
export const MANAGER_ACTIONS = [
  "alert_opened",
  "alert_acknowledged",
  "alert_assigned",
  "alert_reassessed",
  "alert_resolved",
  "alert_dismissed",
  "transfer_approval_started",
  "transfer_approved",
  "transfer_approval_failed",
  "transfer_rejected",
  "lot_quarantined",
  "lot_quarantine_swept",
  "lot_released",
  "purchase_submitted",
  "purchase_received",
];
export async function auditTrail(limit: number, before: number | null) {
  const rows = (
    await pool.query(
      `${HISTORY} WHERE g.entity_type IN ('alert','lot','purchase_order') AND g.action=ANY($1) AND ($2::bigint IS NULL OR g.audit_id<$2) ORDER BY g.audit_id DESC LIMIT $3`,
      [MANAGER_ACTIONS, before, limit + 1],
    )
  ).rows;
  const data = rows.slice(0, limit);
  return {
    data,
    page: {
      limit,
      next_cursor: rows.length > limit ? String(data.at(-1)!.audit_id) : null,
    },
  };
}
export async function readAlert(id: number, db: Db = pool) {
  const row = (
    await db.query(
      `SELECT ${COLUMNS},a.evidence ${FROM} WHERE a.alert_id=$1 AND a.dedupe_key LIKE 'manager:%'`,
      [id],
    )
  ).rows[0];
  if (!row) throw notFound("Alert");
  return { ...row, history: await history(db, "alert", id) };
}

export type LockedAlert = {
  alert_id: number;
  alert_type: string;
  stage: Stage;
  status: string;
  product_id: number;
  warehouse_id: number | null;
  lot_id: number | null;
  evidence: any;
  severity: string;
};
export async function lockAlert(
  db: PoolClient,
  id: number,
): Promise<LockedAlert> {
  const row = (
    await db.query(
      `SELECT a.alert_id::float8 AS alert_id,a.alert_type,a.status,a.severity,${STAGE} AS stage,a.product_id::float8 AS product_id,
            a.warehouse_id::float8 AS warehouse_id,a.lot_id::float8 AS lot_id,a.evidence
       FROM alerts a WHERE a.alert_id=$1 AND a.dedupe_key LIKE 'manager:%' FOR UPDATE`,
      [id],
    )
  ).rows[0];
  if (!row) throw notFound("Alert");
  return row;
}
export async function moveAlert(
  db: PoolClient,
  alert: LockedAlert,
  to: Stage,
  extra: Record<string, unknown> = {},
) {
  if (!canMove(alert.stage, to))
    throw conflict(`An alert that is ${alert.stage} cannot become ${to}`);
  const status = statusFor(to);
  await db.query(
    `UPDATE alerts SET status=$2, evidence=evidence || $3::jsonb,
        acknowledged_at=CASE WHEN $2 IN ('acknowledged','resolved','dismissed') THEN COALESCE(acknowledged_at,now()) ELSE acknowledged_at END,
        resolved_at=CASE WHEN $2 IN ('resolved','dismissed') THEN now() ELSE NULL END
      WHERE alert_id=$1`,
    [alert.alert_id, status, JSON.stringify({ ...extra, stage: to })],
  );
}
export const assignIfNone = (db: PoolClient, id: number, user: string) =>
  db.query(
    "UPDATE alerts SET assigned_to=COALESCE(assigned_to,$2) WHERE alert_id=$1",
    [id, user],
  );
export const notExecuting = (a: LockedAlert) => {
  if (a.evidence.approval?.state === "executing")
    throw conflict("A transfer approval is in progress for this alert");
};

type Action = "acknowledge" | "assign" | "reassess" | "resolve" | "dismiss";
export async function actOnAlert(
  auth: AuthenticatedUser,
  id: number,
  action: Action,
  body: {
    user_id?: string | undefined;
    reason?: string | undefined;
    note?: string | undefined;
    accept_mitigation?: boolean | undefined;
  },
  key: string,
) {
  await transaction((db) =>
    once(db, auth.userId, key, action, id, body, async (fingerprint) => {
      // The scan lock comes before the alert row lock, the same order a full scan uses.
      if (action === "reassess" || action === "resolve") {
        const scope = (
          await db.query(
            "SELECT product_id::float8 AS product_id FROM alerts WHERE alert_id=$1 AND dedupe_key LIKE 'manager:%'",
            [id],
          )
        ).rows[0];
        if (!scope) throw notFound("Alert");
        await rescanProduct(db, scope.product_id, auth.userId);
      }
      const alert = await lockAlert(db, id);
      const before = { stage: alert.stage };
      if (!["open", "acknowledged"].includes(alert.status))
        throw conflict(`This alert is already ${alert.stage}`);
      const record = (name: string, after: object) =>
        audit(
          db,
          auth.userId,
          "alert",
          id,
          name,
          key,
          { ...after, fingerprint },
          before,
        );
      const active = alert.evidence.condition_active !== false;
      if (action === "assign") {
        const manager = await db.query(
          "SELECT email FROM users WHERE user_id=$1 AND role='manager' AND status='active'",
          [body.user_id],
        );
        if (!manager.rowCount)
          throw new ApiError(
            400,
            "VALIDATION_ERROR",
            "Choose an active manager",
          );
        await db.query("UPDATE alerts SET assigned_to=$2 WHERE alert_id=$1", [
          id,
          body.user_id,
        ]);
        return record("alert_assigned", {
          reason: `Owner: ${manager.rows[0].email}`,
        });
      }
      notExecuting(alert);
      await assignIfNone(db, id, auth.userId);
      if (action === "acknowledge") {
        await moveAlert(db, alert, "acknowledged");
        return record("alert_acknowledged", { note: body.note ?? null });
      }
      if (action === "reassess") {
        await moveAlert(db, alert, "reassessed");
        return record("alert_reassessed", {
          note: active ? "Problem is still there" : "Problem no longer found",
        });
      }
      if (action === "dismiss") {
        await moveAlert(db, alert, "dismissed", {
          dismiss_reason: body.reason,
        });
        return record("alert_dismissed", { reason: body.reason });
      }
      if (active && !body.accept_mitigation)
        throw conflict(
          "The problem is still there. Accept the fix in place to resolve it.",
        );
      await moveAlert(db, alert, "resolved", { resolution: body.note });
      return record("alert_resolved", {
        note: body.note,
        problem_still_found: active,
      });
    }),
  );
  return readAlert(id);
}
