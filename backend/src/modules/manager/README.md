# Manager module

Finds stock and quality risks, shows the evidence, and lets a manager act.

## Run it locally

The final application mounts this module in the shared Express server. From the repository root, run `npm ci` then `npm run demo` for a disposable, seeded demonstration. Open `/manager/` and sign in as `manager@demo.test` with the fictional demo password `LocalDemo!2026`. See [the root README](../../../../README.md) for persistent development and deployment. The former standalone `server.ts` now only exports a compatibility app alias.

## Test it
Use a local database named `manager_test`. The tests make and remove their own schema.
```sh
MANAGER_TEST_DATABASE_URL=postgresql://USER@localhost:5432/manager_test \
  node --import tsx --test src/modules/manager/*.test.ts
```

| Required check | Covered by |
|---|---|
| No duplicate alerts | Four scans at once, plus the database index |
| Recheck stock at approval | An order placed after the alert lowers the limit |
| No negative surplus | 800 stock and demand combinations |
| Small samples do not raise quality alerts | Lot C1: 3 of 22 units |
| Managers only | Every route, with staff, customer and no sign-in |
| Quarantine does not harm orders | Reserved units kept, cancel works, shipping blocked, five races |

## Files
| File | Job |
|---|---|
| `settings.ts` | Every assumed number |
| `rules.ts` | Risk math, with no database |
| `snapshot.ts`, `lots.ts` | Read stock, demand and return rates |
| `scan.ts` | Turn findings into alerts |
| `alerts.ts` | Stages, owners and audit history |
| `transfers.ts` | Approve or reject, through the warehouse team's service |
| `quarantine.ts` | Hold and release a lot |
| `routes.ts`, `server.ts` | API routes, and a temporary way to run them |

## How dates work

Demand is counted back from the latest order, or from `MANAGER_AS_OF` if set. The integrated generator now includes orders up to three or four days before `--as-of`; use a current explicit date when generating a final dataset. The separately appended scenario seed supplies coherent shipments, inspections and stock movements for the planned manager demonstrations.

## Earlier member measurement (retained history)
December 2, 2026. Full generated data: 1,000,000 order items. Apple M5, 16 GB, PostgreSQL 19, warm cache, four runs each, local machine.

| Action | First version | Now |
|---|---:|---:|
| Full risk check | 5,344–5,550 ms | 151–207 ms |
| Lot list | 5,239–5,704 ms | 71–74 ms |
| Lot detail | 1,515–1,577 ms | 163–192 ms |

- **What was slow:** the query reread all 58,994 inspections once for each of 5,499 returns.
- **What fixed it:** read that table once and join. No new index.
- **What did not help:** an index on order date (9 MB) and one on last sale (39 MB). Each query took the same time with and without it: 25 ms and 39 ms. We do not recommend adding them.
- **Plans:** see `evidence/`.

In this data the risk check found 21 slow-stock alerts and nothing else. The generator needs planned problems (see `docs/requests/manager.md`).

## Final integration

Safety-stock validation, alert updates and transfer reservations now commit on one checked-out PostgreSQL client. The shared transfer helper is in `backend/src/transfers/service.ts`. Quarantined customer allocations can be reallocated atomically through the manager UI without canceling customer demand. Approved affected transfers are canceled and their reservations released. Held goods received in transit are immediately unavailable.

Current independently rerun evidence is in [the final verification report](../../../../docs/final/VERIFICATION.md); it supersedes the historical machine-specific measurements above for this integration.

## Known limits
- **Past stockouts:** they hide real demand, so days of stock can look too high.
- **A high return rate** is a reason to look. It is not proof of a defect.
