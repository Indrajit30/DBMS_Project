import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { inTransaction } from "../../db/transaction.js";
import { ApiError } from "../../shared/errors.js";

export const conflict = (message: string, details?: unknown) => new ApiError(409, "CONFLICT", message, details);
export const notFound = (what: string) => new ApiError(404, "NOT_FOUND", `${what} not found`);
export function positive(value: unknown): number {
  const id = z.coerce.number().int().positive().safe().safeParse(value);
  if (!id.success) throw new ApiError(400, "VALIDATION_ERROR", "Expected a positive ID");
  return id.data;
}
export function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value ?? {});
  if (!result.success) throw new ApiError(400, "VALIDATION_ERROR", "Check the request fields", result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return result.data;
}
export function idempotencyKey(value: string | undefined): string {
  const key = z.string().uuid().safeParse(value);
  if (!key.success) throw new ApiError(400, "VALIDATION_ERROR", "Supply a UUID Idempotency-Key");
  return key.data.toLowerCase();
}
export const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Signals that the locked set changed, so the work must start again from the first lock. */
export class Restart extends Error {}
export async function transaction<T>(work: (db: PoolClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await inTransaction(work); } catch (error) {
      const code = (error as { code?: string }).code;
      if (!(error instanceof Restart) && code !== "40001" && code !== "40P01") throw error;
      if (attempt === 5) throw conflict("Stock is busy. Try again.");
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
}
export async function audit(db: PoolClient, actor: string | null, entity: string, id: number, action: string, key: string | null, after: unknown, before: unknown = null) {
  await db.query(
    `INSERT INTO audit_log(actor_user_id,entity_type,entity_id,action,request_id,before_data,after_data)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)`,
    [actor, entity, id, action, key, before === null ? null : JSON.stringify(before), JSON.stringify(after)],
  );
}
/**
 * Runs an action once per manager and key. A repeat returns without running it again.
 * The same key with a different request is rejected.
 */
export async function once(db: PoolClient, actor: string, key: string, action: string, entityId: number, payload: unknown, work: (print: string) => Promise<void>) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`manager:${actor}:${key}`]);
  const print = fingerprint([action, entityId, payload]);
  const prior = await db.query("SELECT after_data->>'fingerprint' AS print FROM audit_log WHERE actor_user_id=$1 AND request_id=$2 AND after_data ? 'fingerprint' ORDER BY audit_id LIMIT 1", [actor, key]);
  if (prior.rowCount) {
    if (prior.rows[0].print !== print) throw conflict("This Idempotency-Key was already used for a different request");
    return;
  }
  await work(print);
}
