# Connected customer and operations upgrade

Implemented on the integration/final branch for the December 10 presentation. This expands the application beyond the storefront: a manager can submit a supplier order, warehouse staff can receive it in parts, and recorded stock becomes available to customer checkout. The existing risk/transfer/quality workflows remain connected.

## What changed

| Area | Implemented behavior |
| --- | --- |
| Warehouse workspace | Named, assigned warehouse selection; automatic initial queue load; task counts and task views; local task search; product names; clear instructions; completion/error feedback; manager links can preselect a warehouse and customer order. |
| Manager control center | Current fulfillment workload, overdue review signals, pending returns and transfers, recent exception examples and links to the appropriate task workspace. |
| Fulfillment | Prefer one eligible warehouse; rank eligible warehouses by a documented illustrative regional cost; preserve FIFO lots and atomic reservations; show current allocation explanations, planning arrivals and simulated dispatch ETAs. |
| Customer communications | An authenticated activity inbox combining shipment events and current return statuses; clearer return next steps and shipment delivery dates. No email or SMS is sent. |
| Discovery | Compare up to three products by recorded price, stock, category and SKU; explore in-stock products from complementary categories. No invented manufacturer specifications. |
| Replenishment | Manager submits supplier POs; scoped staff record partial receipts into a supplier batch; PO progress, inventory, ledger and audit commit together. Manager audit includes supplier actions. |
| Optional AI | A manager-requested Gemini operations briefing from aggregate counts, with an explicit factual fallback and no automated actions. |

The supplier form currently submits one product line at a time. The API atomically supports up to 50 distinct product lines. The existing schema links one supplier batch to each PO product line: use a separate PO for another batch. No schema migration or historical-date rewrite is needed.

## Demonstration

1. Sign into Manager, Overview. Review current workload and risk alerts. Generate a briefing; without Gemini it is explicitly labeled a factual summary.
2. Select Replenishment, search for a product, choose a warehouse, enter a fictional supplier and seven units, and submit the order. No supplier message/payment is sent.
3. Sign into Warehouse in another browser context. Select the named destination and Load queue, then Purchases. Record two units with a new supplier batch code.
4. The PO remains partially received. Record the remaining five with the same batch. The completed PO leaves the outstanding warehouse queue. In Manager, Refresh purchase orders to see 7/7 received; Audit trail shows the receipt.
5. In Shop, compare products and view complementary products. Place an in-stock order and explain its fulfillment plan. Dispatch/delivery remain simulated; customer Order updates shows the recorded events.

Use fictional data for all demonstrations. Existing pending customer presentation orders 400504–400506 remain available on Azure; this change does not recreate, fulfill or cancel them.

## API and shared contracts

Contracts live in backend/src/shared/operations.ts, replenishment.ts and fulfillment.ts. Existing customer OrderDetail adds optional fulfillment planning information and warehouse region; existing clients remain compatible.

| Endpoint | Access and purpose |
| --- | --- |
| GET /api/warehouse/locations | Employee's active assigned warehouses; managers see active warehouses. |
| GET /api/warehouse/:warehouseId/queue | Existing scope checks; adds named product/transfer information and outstanding supplier POs. |
| GET /api/manager/operations | Manager-only consistent workload snapshot. |
| POST /api/manager/briefing | Manager-only optional AI/factual briefing; read-only. |
| GET, POST /api/manager/purchases | Manager lists recent POs or submits a validated supplier order. POST requires a UUID Idempotency-Key. |
| GET /api/warehouse/:warehouseId/purchases | Scoped supplier history. |
| POST /api/warehouse/:warehouseId/purchases/:purchaseId/items/:itemId/receive | Scoped physical receipt; UUID Idempotency-Key required. |
| GET /api/orders/updates | Customer-only latest 50 updates across their 100 most recent orders. |

Operations covers unshipped reservations and pending returns from the last 30 days, plus all transfers in transit. Delay is a review signal: unshipped reservations older than 48 hours or a recent dispatched shipment past its recorded ETA. It is not proof of a carrier fault. At most 20 task examples are displayed; counts can exceed the examples. Warehouse lists cap at 100 rows per type and 50 stock events, so task counts describe loaded rows rather than the whole database. Order ID filtering applies to orders, shipments and returns; task search searches loaded rows.

## Shipping policy and limits

This is a fictional regional model, not real route optimization or carrier pricing. Recognized US state codes map to east/central/west. Standard transit is 2/3/4 calendar days within/one/two regions; expedited subtracts one day (minimum one). Unknown regions use a conservative five-day standard baseline. Illustrative standard cost is $6 plus $3 per regional step, or $15 for an unknown route; expedited adds $6. These amounts are never charged.

A single warehouse is preferred even when another warehouse offers a closer partial source. If splitting is necessary, the allocator uses greater available stock first, then regional preference and warehouse ID for ties. This is a deterministic heuristic, not a globally optimal shipping solver. Lots remain FIFO. Availability, locking, atomic rollback and idempotency still determine whether an order can commit. The original policy version is recorded in the order-placement audit. Historical orders and later reallocations display their recorded current assignments rather than pretending to have used this new ranking.

Planning arrival starts at placement plus one day of preparation and estimated transit. Dispatch persists its own simulated ETA from actual dispatch time, along with a SIM tracking reference. Delayed historical plans can be past due; the UI labels the estimate and shows actual recorded delivery separately.

## Receipt safety and error cases

- Only managers create supplier orders. Customers cannot access supplier or manager endpoints; staff cannot receive outside their assignments.
- PO row and line locks serialize receipts. Active warehouse/product and remaining quantity are rechecked within the transaction.
- An advisory lock plus audit fingerprint makes duplicate create/receipt requests repeat-safe. Reusing a key with a changed payload returns conflict.
- A failed multi-product order inserts no partial PO. Failed receipts add no partial lot, balance or ledger effect.
- One batch per line is enforced. A different batch or changed expiry conflicts. Existing product/batch code collisions conflict.
- Expired or non-active batches are received unavailable. New receipts into quarantined lots use the existing lot-quarantine hold ledger so manager release can safely release those units later; inspection/expired holds stay distinct.
- Concurrent receipts cannot exceed ordered quantity. Balances remain equal to their stock-movement totals.
- No automatic supplier email, real payment, refund or real carrier call is introduced.

## Gemini setup

The feature is complete without an API key. To enable the optional provider, open Render → multiwarehouse → Environment → Add variable:

- GEMINI_API_KEY: paste the private Gemini API key into Render's value field.
- GEMINI_MODEL: optional; defaults to gemini-2.5-flash. Select a model actually available to the account if that default is unavailable.

Save and deploy, then Manager → Overview → Generate briefing. Do not put the key in chat, frontend code, a VITE_ variable, a screenshot, or GitHub. Local development can set backend/.env; Docker Compose accepts the root .env variables. Real provider verification passed on December 10 after the user configured the key in Render: HTTP 200 with source=gemini, followed by confirmation of the AI-generated interpretation label in the live manager UI. The key was not read or saved in the repository.

The implementation follows Google's [generateContent API](https://aistudio.google.com/api-reference/generate-content). It sends only the aggregate window and four workload counts. It does not send customer names, addresses, emails, order IDs, raw database records, or arbitrary user prompts. It never runs SQL, adjusts stock, approves transfers or communicates externally. The UI presents generated text as an interpretation that must be checked against the live metrics.

Provider calls are explicitly requested by a manager, share an in-flight request for identical metrics, cache identical successful summaries for five minutes and permit at most one new provider attempt per minute per application process. A ten-second timeout, quota/provider errors or incomplete responses return the factual fallback. This process-local limit is suitable for the current single-instance demo; a multi-instance deployment would need shared rate limiting. Free-tier availability/quotas belong to the user's Gemini account and are not guaranteed by the application.

## Verification

- Typecheck and production build passed.
- 72 isolated PostgreSQL/unit checks passed, zero failures/skips; existing standalone warehouse runner passed.
- Both production-browser journeys passed: existing customer/warehouse/manager workflow plus purchasing/partial receipt, comparison, factual briefing, inbox and mobile overflow checks.
- AI tests use mocked provider replies: no-key behavior, aggregate-only payload, concurrent request sharing/cache, quota fallback and incomplete-response fallback. The isolated tests continue to use mocked replies; a separate real Gemini API/UI check passed on December 10.
- Read-only Azure operations query passed on the complete dataset in about 2.5 seconds, including connection setup: three waiting presentation orders, zero current delay signals, zero pending returns and zero transfers in transit at verification. This is one observed run, not a latency guarantee.
- Supplier concurrency checks cover same-key duplication, changed-payload conflict, independent competing over-receipts, inactive/scope checks, one-batch constraints, expiry holds, quarantine receipt/release and ledger reconciliation.

Screenshots are in docs/final/screenshots; all browser mutations used a disposable local database. The Azure performance check only read records. Stock-history dates were preserved.

## Warehouse query follow-up

The first live smoke check passed once the timeout allowed the full dataset to load. Query-plan inspection then identified a full ledger scan and an order lookup using a non-leading index column. The queue now uses the existing order-item indexes for an order lookup and the existing per-balance ledger index to merge the newest 50 events. The stock-movement foreign key guarantees every event has a balance, so taking the newest 50 per balance preserves the global newest 50, including ties resolved by movement ID. A regression inserts interleaved, balanced ledger activity across lots and verifies the API against the complete ordered result.

Observed read-only Azure measurements: the original history query took 8,780.8 ms, followed by an indexed query at 240.8 ms with warmed pages. An earlier first indexed read took 5,351.9 ms; cache state matters, so these are examples rather than a speed or latency guarantee. The indexed single-order lookup executed in 1.2 ms, excluding network/connection setup. No index or schema migration was added. `/api/health` now includes Render's deployed Git revision (or null outside Render) to make release verification explicit.

## Live Gemini verification — December 10

The live Manager → Overview → Generate briefing request returned HTTP 200 with `source: gemini`. Its generated response described 11 waiting orders, zero delayed orders, three open returns and one transfer in transit at that snapshot. The first measured request took about 6.7 seconds including the database snapshot and provider call. The manager dashboard displayed “AI-generated interpretation”; this was not the factual fallback. Repeated identical metrics can reuse the five-minute cache. [Provider/UI evidence](evidence/gemini-live-2026-12-10.json) and [presentation screenshot](screenshots/gemini-briefing-2026-12-10.png) contain no API key.

## Warehouse loading polish — December 10

Initial queue loads, manual refreshes and the refresh following an action show a named loading panel with a spinner, animated metric/task placeholders and clear waiting text. Pending data is not displayed as zero and the initial empty-state prompt is hidden while fetching. The Load queue button shows its loading state; existing controls remain protected against overlapping actions. Animation respects reduced-motion preferences. Desktop/mobile previews, switching warehouse, failed-request recovery and both existing production browser journeys passed. See [desktop](screenshots/warehouse-loading-desktop.png) and [mobile](screenshots/warehouse-loading-mobile.png) previews.

## Warehouse network versus assigned access — December 10

The locations response adds a shared `WarehouseLocationsResponse` contract: `data` remains the role-scoped list, while `network_warehouse_count` reports the active network total and `access_scope` distinguishes manager network access from employee assignments. One aggregate query keeps those values in a consistent database snapshot. Authorized staff can see the overall count, but receive no additional location records or operational permissions. Customer access remains denied. The warehouse page explains the three-location network versus the employee's two assignments; managers see all three. Integration and browser checks cover these distinctions.
