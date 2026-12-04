# Manager module: requests to the team (historical handoff)

The requests below document the original `feature/manager` handoff. They are retained for traceability, not as outstanding blockers.

Final integration resolves route mounting, recent generator dates, planned risk scenarios, return reason codes, transactional customer reallocation, shared transfer approval, quarantine transfer cancellation and held-lot receipt. The 45-day return window is now shared and enforced by the customer API. No schema migration was required. Alert stages continue to use the existing `evidence.stage` convention. See [verification](../final/VERIFICATION.md), [deployment](../final/DEPLOYMENT.md), and the shared [integration contract](../INTEGRATION_CONTRACT.md).

## Member 1

**1. Mount the routes** in `backend/src/app.ts`, before the 404 handler:
```ts
import { managerRouter } from "./modules/manager/routes.js";
app.use("/api/manager", managerRouter);
```
Until then, run `node --import tsx src/modules/manager/server.ts` from `backend/`. It serves the shared API plus the manager routes. Delete that file after mounting.

**2. Load data for the final** with `--alerts 0` and a recent date:
```sh
python generate.py --alerts 0 --as-of 2026-12-08T23:59:59+00:00 ...
```
- The generated alerts are random, so the manager screens ignore them.
- With the default date of October 22, the last generated order is actually **August 22, 2026**. Demand is counted back from the latest order, so one new order in December would make recent demand look close to zero. Set `MANAGER_AS_OF` on the server to the last generated order date.
- **The full data took 2,746 MB here**, against the 256 MB the assignment recommends. The largest tables were `stock_movements` (909 MB) and `shipment_events` (434 MB). It will not fit a free host that allows about 500 MB.

**3. Add planned problems to the generator:** one region with more demand than its stock, and one lot with more `defective` returns. On the full data, the risk check found 21 slow-stock alerts and **no** low-stock, imbalance or bad-lot alerts, so the main demo would have nothing to show.

**4. No new index needed.** We tested two and neither helped. See `backend/src/modules/manager/README.md`.

**5. Alert stages:** the `alerts.status` list has no `actioned` or `reassessed`. They are stored in `evidence.stage` while the status stays `acknowledged`. A future migration could add both. The one-active-alert index must then include them.

## Member 2

**Swap stock for quarantined orders.** Quarantine keeps each order's reservation, blocks shipping and lists the order. Canceling still works. We need a function like this, which reserves other lots and releases the quarantined one in one transaction:
```ts
reallocate(client: PoolClient, allocationId: number, actorUserId: string): Promise<void>
```
Until it exists, staff must ask the customer to cancel, or the manager must release the lot.

**Return reasons:** the form takes free text. Please send codes: `defective`, `damaged_on_arrival`, `changed_mind`, `wrong_item`. Free text counts only after a failed inspection.

## Member 3

**1. Share the approval code.** Please move the body of `POST /api/transfers` into a function with the same behavior:
```ts
createApprovedTransfer(client: PoolClient, managerId: string, request: CreateTransferRequest, key: string): Promise<{ operation_id: number; status: string }>
```
- **Today:** the manager module checks the 30-day safety stock, then calls your route, which checks and reserves stock in its own transaction. Stock can never go below zero.
- **Gap:** an order placed between those two steps could use some of the safety stock. Sharing the function closes the gap.

**2. Cancel an approved transfer** that contains a quarantined lot. Dispatch is already blocked, but its units stay reserved.

**3. Receiving a quarantined lot:** units arrive as available. They still can't be sold. The next risk check moves them on hold.

**4. Agree on lock order:** orders → transfers → lot → balances by warehouse ID. Quarantine follows this and restarts if a new order appears.

## Routes to freeze

All need a manager. All POST routes need a UUID `Idempotency-Key`. Errors use the shared format.

| Route | Body |
|---|---|
| `GET /api/manager/overview`, `/managers`, `/transfers`, `/quality/lots`, `/quality/lots/:id`, `/alerts/:id` | |
| `GET /api/manager/alerts` | query: `type`, `active`, `limit`, `cursor` |
| `GET /api/manager/audit` | query: `limit`, `cursor` |
| `POST /api/manager/scan` | `{}` |
| `POST /api/manager/alerts/:id/acknowledge` | `{ note? }` |
| `POST /api/manager/alerts/:id/assign` | `{ user_id }` |
| `POST /api/manager/alerts/:id/reassess` | `{}` |
| `POST /api/manager/alerts/:id/resolve` | `{ note, accept_mitigation? }` |
| `POST /api/manager/alerts/:id/dismiss` | `{ reason }` |
| `POST /api/manager/transfers/:alertId/approve` | `{ quantity, note? }` |
| `POST /api/manager/transfers/:alertId/reject` | `{ reason }` |
| `POST /api/manager/quality/lots/:id/quarantine` | `{ reason, evidence_reviewed: true }` |
| `POST /api/manager/quality/lots/:id/release` | `{ reason }` |

The assignment PDF suggested a `{ data, error, meta }` envelope and `apps/api`. This module follows the repository's existing contract and `backend/` instead.

## Decisions for the team

Every number in `backend/src/modules/manager/settings.ts` is an assumption: lead time, spare days, transit time, safety stock, sample sizes and the 45-day return window.
