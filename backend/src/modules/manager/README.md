# Manager module

Finds stock and quality risks, shows the evidence, and lets a manager act.

## Run it locally
Use an empty database named `manager_demo`. From `backend/`:
```sh
export DATABASE_URL=postgresql://USER@localhost:5432/manager_demo
export JWT_SECRET=any-random-text-of-at-least-32-characters
npm install && npm run db:migrate
node --import tsx src/modules/manager/fixtures/demo.ts
node --import tsx src/modules/manager/server.ts
```
Then, in `apps/web/src/features/manager`: `npm ci && npm run dev`. Sign in as `manager@demo.test` with `LocalDemo!2026`. All demo data is made up. Add `?mode=mock` to the page address to see the mockups without a database.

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
Demand is counted back from the latest order, or from `MANAGER_AS_OF` if set. With the generator's default settings, the last order is August 22, 2026. A single new order would move the date forward and make recent demand look close to zero. Set `MANAGER_AS_OF=2026-08-22T23:59:59Z` with that data.

## Measured at scale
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

## Known limits
- **Safety stock:** it is checked just before the reservation, not in the same transaction. Stock still cannot go below zero.
- **Quarantined orders:** swapping them to other stock needs Member 2's function.
- **Past stockouts:** they hide real demand, so days of stock can look too high.
- **A high return rate** is a reason to look. It is not proof of a defect.
