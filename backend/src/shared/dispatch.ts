import type { PoolClient } from "pg";
import { ApiError } from "./errors.js";

export async function requireDispatchableLot(db: PoolClient, lotId: string) {
  const eligible = await db.query(
    "SELECT lot_id FROM lots WHERE lot_id=$1 AND status='active' AND (expires_on IS NULL OR expires_on>=CURRENT_DATE) FOR SHARE",
    [lotId],
  );
  if (!eligible.rowCount) throw new ApiError(409, "CONFLICT", "This lot is on hold or expired");
}
