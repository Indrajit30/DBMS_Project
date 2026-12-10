# Final integration and executed verification

Recorded December 4, 2026. This report describes checks actually run on the integrated source, rather than promised deployment results.

## Source integration

`integration/final` starts from Member 4's `feature/manager` (`e594cbe`), which includes the customer/warehouse integration (`9c04250`), Member 3's `feature/warehouse` (`4f434e1`), Member 2's customer module (`c36369f`), and Member 1's shared foundation. All source branches remain intact. No shared SQL migration was edited or added.

The final change adds one npm workspace, a multi-page React/Vite build, a shared production Express entry, manager route registration, role navigation, disposable demonstration/check runners, Docker/CI configuration and deployment/role guides. The previous separate manager process is no longer required.

## Closed integration gaps

| Gap | Implemented behavior |
|---|---|
| Manager checked protection stock before a separate HTTP transfer call | One PostgreSQL transaction now locks eligible source stock, rechecks protection/need, reserves lots and updates the alert/audit. A failed commit leaves no transfer or actioned alert. |
| Quarantined customer reservations could only wait or cancel | Manager reallocation plans all affected unshipped obligations, reserves replacement stock and releases held reservations atomically. Shortages roll back the whole action. Packed shipments containing the old allocation are invalidated and repacked. |
| Undispatched held-lot transfers retained reservations | Quarantine cancels affected approved/picking transfers and releases only their reservations. |
| Held goods arriving in transit appeared available until another scan | Receipt makes held/expired/inactive lot units unavailable immediately, with separate traceable hold ledger entries. |
| Cancellation freed held stock without an immediate hold | Freed quarantined units move to unavailable in the cancellation transaction. |
| Free-text returns and inconsistent eligibility assumptions | Shared reason codes and a 45-day delivery-based return window now drive UI, customer reads/writes and manager quality policy. Historical free text remains compatible. |
| Scale data stopped too far before the demonstration date | Generated orders now extend to three/four days before as-of; lot receipts precede allocation and return processing never occurs in the future. |
| Generator alone did not expose the intended manager risks | An idempotent, coherent scenario seed appends imbalance, quality and split-fulfillment scenes while reusing exactly three warehouses. |

## Executed checks

| Command/check | Actual result |
|---|---|
| GitHub Actions on `bfcaafa` | Push and PR checks passed on Linux/Node 22, including production build, isolated PostgreSQL integration, Python regression and browser journey. [PR run](https://github.com/Indrajit30/DBMS_Project/actions/runs/47343936430). |
| `npm run typecheck` | Both backend and frontend passed. |
| `npm test` | 20 backend unit checks and six customer adapter checks passed. Three database suites are deliberately skipped here and executed by the next command. |
| `npm run test:integration` | 54 PostgreSQL-backed/unit checks passed, zero skipped/failed, plus the warehouse queue/scope/pack/dispatch/return runner passed. Disposable databases were removed. |
| `npm run build` | All four web entry pages and compiled backend built successfully. |
| `npm run test:browser` | One complete production-server Playwright journey passed, exercising customer, scoped staff and manager contexts. |
| Python generator regression | One 5,000-line spool test passed: exact counts, three warehouses, recent orders, chronological lots and no future events. |
| `npm run test:scale` | Real million-line bulk load and actual application SQL/manager-scan reports completed. Temporary database removed afterward. |
| `docker compose config --quiet` | Configuration validated. Docker image build/start was not run because no Docker daemon was available. |

Database tests cover competing reservations, atomic multi-item failure, changed-payload idempotency conflicts, ownership and role boundaries, dispatch/cancel races, partial transfer receipts, replay/rollback of manager approval, quarantine races, replacement shortages, held-lot receipt/release and expired return rejection.

The browser test buys five Arc Wireless Mice across two warehouses, packs/dispatches/delivers both shipments, requests and inspects a return, quarantines and reallocates another packed order, then approves/dispatches/receives a 60-unit transfer and reassesses/resolves its alert. Screenshots are in [screenshots](screenshots/). Browser source: `tests/final.spec.ts`.

## Actual scale results

See [generator report](evidence/generator-load.json) and [query plans, counts and environment](evidence/performance.json). Seed: 20261022; fixed as-of: December 4, 2026 UTC. The generator loaded 400,000 orders and exactly 1,000,000 order items. Staging took 44.45 seconds; transactional load took 135.87 seconds; total 180.32 seconds.

After appending planned demonstration history, the measured database contained:

| Relation | Rows |
|---|---:|
| warehouses | 3 |
| customers | 50,001 |
| products | 505 |
| orders | 400,503 |
| order_items (primary scale target) | 1,000,503 |
| allocations | 1,000,504 |
| shipments | 571,532 |
| shipment_events | 1,713,590 |
| return_inspections | 58,695 |
| stock_movements | 2,111,438 |

Measured database size: 2,877,932,323 bytes (about 2.68 GiB), including indexes and other PostgreSQL storage. Provision substantially more room for WAL, backups and growth; the full history does not fit a 256 MB database.

Machine: Apple M3, arm64 macOS, Node 25.2.1, PostgreSQL 14.19. Deployment/CI uses Node 22; Docker targets PostgreSQL 17 and CI uses the runner's installed PostgreSQL package. Those environments are separate from this local performance measurement.

| Exact application SQL | Existing indexes, execution ms | Forced sequential comparison, execution ms |
|---|---|---|
| Customer order history | 3.194 / 0.100 / 0.086 | 1396.816 / 1384.751 / 1385.739 |
| Product-detail availability | 0.048 / 0.021 / 0.019 | 0.278 / 0.237 / 0.232 |

These are three successive runs per mode, not percentile latency, concurrency benchmarks or claims about a newly added index. Complete EXPLAIN ANALYZE BUFFERS plans are preserved. Three actual manager scans took 356.89 / 324.37 / 326.34 ms; each scan transaction was rolled back for repeatable comparison. No index migration was applied.

## Remaining external release work

A public host/database/domain and deployment credentials were not supplied. The complete application is locally verified and prepared for deployment, but no public URL or publicly hosted million-row database is claimed. The published implementation passed the new GitHub CI workflow. Container execution still needs a working Docker daemon. Select a host with adequate database capacity, deploy using [DEPLOYMENT.md](DEPLOYMENT.md), verify all roles externally, then publish purpose-created demo accounts and submit the course project page. Payment/carrier integrations remain intentionally simulated.

## December 5: actual Azure database load

The shared migration was applied to the team's newly created PostgreSQL 17.12 server. The full generator ran over a certificate-verified TLS connection with seed 20261022 and as-of `2026-12-05T00:00:00Z`. Actual staging took 44.12 seconds and database load/reporting took 815.02 seconds, 859.13 seconds total. These are cloud upload/load timings, not a query-latency comparison with the earlier local run.

After appending fictional scenarios, independent queries verified **1,000,503 order_items, 400,503 orders, 505 products, exactly three warehouses**, and **zero invalid inventory balances**. Measured database size was 2,879,428,275 bytes. Evidence: [Azure load report](evidence/azure-generator-load.json) and [Azure counts](evidence/azure-counts.json). Credentials remain in the private, ignored `.env.azure` file; no secrets are included in these reports.

For the full history, the staff queue now has an optional Order ID filter so a new order is discoverable beyond the oldest 100 queued records. Positive-ID validation and warehouse authorization still apply. The updated 54-check integration suite plus warehouse filter/scope assertions and full browser journey passed; the production build/typecheck also passed. The displayed queue screenshot was refreshed from that run.

The Render free-web-service blueprint validates against Render's published JSON Schema. The Azure database is hosted, but the public application URL and external web-client verification remain pending. See [Azure/Render setup](AZURE.md).

Production API checks against the full Azure database also passed: 13 health/portal/API status checks, actual customer/staff/manager logins, staff denial for Warehouse C, and zero full-ledger reconciliation mismatches. The production server for this verification ran locally against Azure; this is explicitly not an external public-web check. [API evidence](evidence/azure-api-checks.json).

## Public Render deployment verification

The deployed application is **[https://multiwarehouse.onrender.com](https://multiwarehouse.onrender.com)**, serving all three portals and API routes from the Docker production build. Render startup logs confirmed the existing shared migration and server listen on port 10000. The database is the separately verified full Azure instance.

External-client verification at `2026-12-05T20:46:02.959Z` passed 15 public HTTPS status checks, all three actual role-account logins, browser sign-in/navigation for customer/staff/manager, foreign-customer order denial, wrong-role denial and staff denial for Warehouse C. No browser JavaScript errors occurred. [Machine-readable public evidence](evidence/public-deployment.json); reproducible check: `node scripts/verify-deployment.mjs` with Google Chrome installed. Screenshots are written to ignored `artifacts/deployed/`.

This public check is deliberately read-only for operational data; it is not a concurrent load test or a claim that every mutation was rerun publicly. The full transaction/race and split/return/quarantine/transfer browser journeys passed separately as documented above. Render Docker build and startup are now verified by the actual hosted deployment; the earlier lack of a local Docker daemon remains a historical local limitation. The free web service may sleep when idle. PR review/merge, license selection, team rehearsal and course submission remain team actions.

## December 8: presentation dates and storefront

A read-only Azure audit found order dates from December 6, 2021 through December 5, 2026, with zero future orders. With explicit user approval, the presentation refresh added three new, labeled demo orders through the existing atomic reservation service, preserving all historical timestamps. Orders 400504/400505/400506 were created December 8 in America/New_York (December 9 shortly after midnight in UTC). The split order reserves three units from Warehouse 1 and two from Warehouse 2. Inventory-bound checks passed. [Date, allocation and category evidence](evidence/presentation-refresh-2026-12-08.json).

440 fictional product categories were corrected transactionally with audit entries. The generator's modulo-three category selection could reach only two of six categories, independently of product family. It now uses a product-type mapping; the Python regression checks all six categories and every product's mapping. The live catalog has audio 67, connectivity 68, input 68, power 101, storage 33 and workspace 168 active products.

The store now uses all-category metadata, exact filtered result totals, composable price/stock/category/search filters, stable filter-aware load-more handling, a new hero and 16 original illustrative product-family photographs. Web delivery assets total approximately 1.1 MB. The [image prompts/provenance](evidence/store-image-prompts.json) record built-in image generation and fictional-image limits. Original manufacturer imagery/specifications are not claimed.

Updated local checks: 55 database/unit integration checks passed with zero failures/skips, warehouse runner passed, generator regression passed, typecheck and production build passed, and the complete production browser journey passed including price/category filtering and mobile overflow. The first browser attempt identified an ambiguous implicit select label; explicit accessible labels fixed it, and the final run passed. Full stock/fulfillment workflows remain tested. See [December 10 guide](DECEMBER_10_DEMO.md) for the pending order walkthrough and [NEXT_LEVEL.md](NEXT_LEVEL.md) for clearly proposed cycle-count/purchasing/recall expansion.

Public release verification at `2026-12-09T00:24:14.758Z` passed against https://multiwarehouse.onrender.com/shop/: all six corrected category totals/filters, combined price/in-stock filtering, 17 image assets, Audio image/family consistency and desktop/mobile browser checks with zero JavaScript errors. Independent GitHub CI passed on `3685551`. [Live-store evidence](evidence/public-store-refresh.json). After the fresh order reservations, an independent Azure query verified 400,506 orders, 1,000,507 order items, exactly three warehouses, zero future orders and zero full-ledger mismatches. [Post-refresh integrity](evidence/presentation-validation.json).

## CI delivery-event synchronization correction

GitHub run 48195940477 on `b477f3f` passed build/typecheck, unit checks, PostgreSQL integration and Python checks, then failed the browser assertion for the reallocated charger's delivered quantity. The test clicked the asynchronous staff delivery action and immediately refreshed the separate customer page, which could read the previous shipment state before the delivery committed.

The shared dispatch test helper now waits for the exact delivered-event POST response, asserts HTTP 200 and the returned delivered state, and waits for the staff queue action to finish before returning. The same response-boundary check covers packing before customer refresh. Deliberate 250 ms packing/delivery-request delays exercise these boundaries; the full local production-browser journey passed with that delay. No test assertion was removed and no blanket retries or arbitrary sleep were substituted for the commit boundary.

GitHub action versions were updated to documented Node 24 runtime releases (checkout v5, setup-node v5, setup-python v6, upload-artifact v6); the application/toolchain remains Node 22 in CI. Failed browser runs now retain a trace and screenshot, and CI uploads test-results alongside the presentation screenshots for diagnosis.

## Connected operations upgrade

See [OPERATIONS_UPGRADE.md](OPERATIONS_UPGRADE.md) for implemented warehouse task views, manager workload/exception summaries, regional fulfillment explanations, customer activity inbox and product comparison, supplier POs and partial receipts, and optional Gemini briefings. The expanded isolated suite passes 72 checks with zero failures/skips, plus the standalone warehouse checks. Both production browser scenarios pass, including mobile layouts. Isolated provider tests use mocks. On December 10, real Gemini API/UI verification also passed after the user configured the Render key: HTTP 200, source=gemini and the AI-generated interpretation label. See [live evidence](evidence/gemini-live-2026-12-10.json). The operations summary was independently read against the full Azure dataset in about 2.5 seconds. Existing historical data was preserved.
