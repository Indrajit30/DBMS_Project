import type { PoolClient } from "pg";
import { pool } from "../../db/pool.js";
import { ApiError } from "../../shared/errors.js";
import type { CreateTransferRequest } from "../../shared/contracts.js";
import type { AuthenticatedUser } from "../../shared/types.js";
import { assignIfNone, lockAlert, moveAlert, notExecuting, readAlert } from "./alerts.js";
import { transferBetween } from "./rules.js";
import { chooseLots, readSnapshot, toProposal } from "./snapshot.js";
import { audit, conflict, once, transaction } from "./support.js";

/**
 * Port to the warehouse team's transfer service. This module never edits two warehouse balances itself.
 * Calling twice with the same key must return the first result.
 */
export interface TransferService {
  create(request: CreateTransferRequest, key: string, authorization: string): Promise<{ transfer_id: number; status: string }>;
}
/** Uses the existing POST /api/transfers with the manager's own token, so its checks and reservations apply unchanged. */
export class HttpTransferService implements TransferService {
  constructor(private readonly baseUrl: string) {}
  async create(request: CreateTransferRequest, key: string, authorization: string) {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/api/transfers`, {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": key, Authorization: authorization },
        body: JSON.stringify(request), signal: AbortSignal.timeout(15_000),
      });
    } catch { throw new ApiError(500, "INTERNAL_ERROR", "The transfer service did not answer. Approve again to finish safely."); }
    const body = await response.json().catch(() => null) as any;
    if (response.ok) return { transfer_id: Number(body.data.operation_id), status: String(body.data.status) };
    if (response.status >= 500) throw new ApiError(500, "INTERNAL_ERROR", "The transfer service failed. Approve again to finish safely.");
    throw new ApiError(response.status, body?.error?.code ?? "CONFLICT", body?.error?.message ?? "The transfer was refused");
  }
}

type Claim = { key: string; actor: string; request: CreateTransferRequest; quantity: number; note: string };

/** Checks today's stock against the same rules, then records the intent before anything is reserved. */
async function claim(db: PoolClient, auth: AuthenticatedUser, id: number, quantity: number, note: string, key: string): Promise<Claim | null> {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('manager:scan',0))");
  const alert = await lockAlert(db, id);
  if (alert.alert_type !== "warehouse_imbalance") throw conflict("This alert has no transfer to approve");
  const prior = alert.evidence.approval;
  if (prior?.state === "done" && prior.key === key) {
    if (prior.quantity !== quantity) throw conflict("This Idempotency-Key was already used for a different quantity");
    return null;
  }
  if (!["open", "acknowledged"].includes(alert.status) || alert.stage === "actioned") throw conflict(`This alert is already ${alert.stage}`);
  if (prior?.state === "executing") {
    if (prior.actor !== auth.userId) throw conflict("Another manager is approving this transfer");
    return prior as Claim; // Finish the interrupted attempt with its own key, so stock is reserved once.
  }
  const s = await readSnapshot(db, alert.product_id);
  const product = s.products[0];
  const shown = alert.evidence.proposal;
  const source = product?.places.find((p) => p.warehouse_id === shown?.source_warehouse_id);
  const destination = product?.places.find((p) => p.warehouse_id === alert.warehouse_id);
  const math = source && destination ? transferBetween(source, destination) : null;
  if (!math || quantity > math.quantity) {
    const current = math && product ? await toProposal(db, product, math) : null;
    throw conflict(math ? `Stock changed. The limit is now ${math.quantity} units.` : "Stock changed. This transfer is no longer safe.", { proposal: current });
  }
  const lots = await chooseLots(db, alert.product_id, math.source_warehouse_id, quantity);
  if (!lots) throw conflict("Stock changed. The source lots can no longer cover this amount.");
  const approval: Claim & { state: string } = {
    state: "executing", key, actor: auth.userId, quantity, note,
    request: { source_warehouse_id: math.source_warehouse_id, destination_warehouse_id: math.destination_warehouse_id, items: lots.map((l) => ({ lot_id: l.lot_id, quantity: l.quantity })) },
  };
  await db.query("UPDATE alerts SET evidence=evidence || jsonb_build_object('approval',$2::jsonb) WHERE alert_id=$1", [id, JSON.stringify(approval)]);
  await audit(db, auth.userId, "alert", id, "transfer_approval_started", key, { quantity, note, checked: math });
  return approval;
}

/**
 * 1. Recheck and record intent. 2. Ask the transfer service to reserve. 3. Record the result.
 * No connection or lock is held during step 2. If it fails part way, approving again resumes with the same key.
 */
export async function approveTransfer(service: TransferService, auth: AuthenticatedUser, authorization: string, id: number, quantity: number, note: string, key: string) {
  const work = await transaction((db) => claim(db, auth, id, quantity, note, key));
  if (!work) return readAlert(id);
  let result: Awaited<ReturnType<TransferService["create"]>>;
  try {
    result = await service.create(work.request, work.key, authorization);
  } catch (error) {
    // A definite refusal reserved nothing, so the alert can be tried again. Keep the claim for unknown outcomes.
    if (error instanceof ApiError && [400, 404, 409].includes(error.status)) {
      await transaction(async (db) => {
        const alert = await lockAlert(db, id);
        if (alert.evidence.approval?.key !== work.key || alert.evidence.approval.state !== "executing") return;
        await db.query("UPDATE alerts SET evidence=evidence - 'approval' WHERE alert_id=$1", [id]);
        await audit(db, auth.userId, "alert", id, "transfer_approval_failed", work.key, { reason: error.message });
      });
    }
    throw error;
  }
  await transaction(async (db) => {
    const alert = await lockAlert(db, id);
    if (alert.evidence.approval?.state === "done") return;
    await assignIfNone(db, id, auth.userId);
    await moveAlert(db, alert, "actioned", { approval: { ...work, state: "done", transfer_id: result.transfer_id } });
    await audit(db, auth.userId, "alert", id, "transfer_approved", work.key, { quantity: work.quantity, note: work.note, transfer_id: result.transfer_id, lots: work.request.items }, { stage: alert.stage });
  });
  return readAlert(id);
}

export async function rejectTransfer(auth: AuthenticatedUser, id: number, reason: string, key: string) {
  await transaction((db) => once(db, auth.userId, key, "reject", id, reason, async (fingerprint) => {
    const alert = await lockAlert(db, id);
    if (alert.alert_type !== "warehouse_imbalance") throw conflict("This alert has no transfer to reject");
    if (alert.stage === "actioned") throw conflict("This transfer was already approved");
    notExecuting(alert);
    await assignIfNone(db, id, auth.userId);
    await moveAlert(db, alert, "dismissed", { dismiss_reason: reason });
    await audit(db, auth.userId, "alert", id, "transfer_rejected", key, { reason, fingerprint }, { stage: alert.stage });
  }));
  return readAlert(id);
}

export async function listTransfers() {
  return (await pool.query(
    `SELECT t.transfer_id::float8 AS transfer_id,t.status,s.name||' → '||d.name AS route,sum(i.quantity)::int AS units,sum(i.received_quantity)::int AS received,t.created_at
       FROM transfers t JOIN transfer_items i USING(transfer_id) JOIN warehouses s ON s.warehouse_id=t.source_warehouse_id JOIN warehouses d ON d.warehouse_id=t.destination_warehouse_id
      GROUP BY t.transfer_id,s.name,d.name ORDER BY t.transfer_id DESC LIMIT 100`)).rows;
}
