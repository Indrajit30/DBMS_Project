# Integration release checklist

## Merge and build

| Gate | Status | Evidence/remediation |
|---|---|---|
| All four source modules included | PASS | Each source branch is an ancestor of `integration/final`; heads are in VERIFICATION.md. |
| Shared schema preserved | PASS | No migration edits or new tables; existing transaction helpers/contracts extended additively. |
| Merge conflicts | PASS | No textual conflicts: Member 4's branch already contained the earlier integration. Behavioral conflicts are listed below. |
| One production API/build and role navigation | PASS | Root workspace, shared app mounting and four-page Vite build; browser check uses one origin. |
| Typecheck/build, all roles and race checks | PASS | Actual commands/results in VERIFICATION.md. |
| Independent Linux/Node 22 CI | PASS | Push and PR workflow runs passed; link in VERIFICATION.md. |
| Empty database setup and exactly three warehouses | PASS | Isolated migration/scenario runners and full scale evidence. |
| Million primary rows independently counted | PASS | performance.json and the later hosted azure-counts.json each independently count 1,000,503 order_items after planned scenarios. |
| Presentation screenshots and role guides | PASS | docs/final/screenshots and guides. |
| Docker image execution | NOT RUN | Compose configuration validates; local daemon unavailable. Source production server was exercised instead. |
| Public deployment with full data | PASS | https://multiwarehouse.onrender.com uses the full verified Azure PostgreSQL database. |
| External HTTPS access | PASS | Public API and browser role checks ran from a client outside Render. public-deployment.json records scope. |
| Team rehearsal/course submission | TEAM ACTION | Use PITCH_SCRIPT.md and the project-page checklist below. |

## Exact integration conflicts and fixes

- `backend/src/app.ts` and `modules/manager/server.ts`: manager previously required an extra server. Routes are now on the shared server; the old file exports only a compatibility alias.
- `modules/manager/transfers.ts` and `transfers/routes.ts`: source protection and reservation were separate transactions. Both now use `transfers/service.ts` on the same client.
- `modules/manager/quarantine.ts`, `modules/orders/service.ts`, `modules/orders/reallocation.ts` and `transfers/routes.ts`: held reservations, stale packed shipments, transfer cancellations and incoming held stock now reconcile in their workflow transactions.
- `shared/contracts.ts`, customer return UI and order read/write APIs: shared reason codes and the assumed 45-day delivery window replace divergent policy behavior.
- `fixtures/scenario.ts`, `db/seed-local.ts` and `data-generation/generate.py`: recent history, coherent operational events and reuse of three warehouses replace stale dates or duplicate location sets.
- Root workspace/Vite/production configuration: separate preview entrypoints become one application, while historical mockups stay available in their original folders.

## Project-page publication checklist

- [x] Product/team/scope and concrete split example: PROJECT_PAGE.md.
- [x] Real integrated screenshots with fictional data and role guides.
- [x] Schema/ER and role rules linked from root README.
- [x] Reproducible data generation, measured counts/storage/load times and actual plans.
- [x] Engineering setback, sustainability and future work below.
- [x] Four-part timed pitch: PITCH_SCRIPT.md.
- [x] Real public application URL and fictional role credentials published in the root README and PROJECT_PAGE.md after external verification.
- [x] Public application uses the Azure database with independently verified million-row counts.
- [ ] Review source/dependency notices and select a repository license before representing the source as open licensed.
- [ ] Each member rehearses their own implementation and verifies course submission requirements.

## Engineering setback

An early integration could approve a manager transfer after checking safety stock through a different transaction. Stock could remain nonnegative while violating the manager's protection rule. The fix was to extract the warehouse reservation code into a caller-owned transaction helper and lock the complete eligible source stock before rechecking the proposal. Rollback, concurrent-order and replay tests now cover the boundary. Another integration issue was the generator's old 60-day gap, which made a new live order shift the demand window away from most synthetic history; recent data and explicit as-of reporting fix that demonstration mismatch.

## Sustainability and future work

Single-warehouse preference can reduce unnecessary split shipments; transfers can rebalance existing stock before another replenishment decision. These are design intentions, not measured emissions or cost savings. Consolidation also trades off distance and delivery time, which this prototype does not optimize. Next steps are manager feedback, explicit shipping/carbon metrics, demand forecasting that accounts for lost sales, configurable return policy, hosted recovery/backup tests, and real integrations only after separate requirements. Payments, refunds and carrier systems remain outside this release.

## Source and license notes

Application/product examples and generated records are fictional; no public customer dataset was imported. Repository-native product illustrations and existing teammate assets are reused. The dependency lockfiles and Python project metadata identify the external packages; preserve their installed license/notice files when redistributing builds. No top-level source license was supplied, so this integration does not invent one or grant rights on teammates' behalf. Historical competitor research remains in pitch/positioning/comparison.md, with its access/verification limitations; this release makes no superiority claim.
