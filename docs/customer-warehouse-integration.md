# Customer + warehouse integration — November 29, 2026

Local branch: `integration/customer-warehouse` in `integration-repo/`. Combines customer commit c36369f with Member 3's `feature/warehouse` at 4f434e1. Both source branches are preserved. The API bootstrap conflict was resolved by retaining catalog, customer order/return, warehouse and transfer routes before the shared 404 handler. No migrations, auth implementation, shared request contracts, root package files, or data generator changed.

## Fixes and approved addition

Customer shipment-item reads now include `shipped_quantity` from actual dispatch evidence (`shipped_at`). The customer UI distinguishes packed, canceled-pack and shipped units, so Member 3's pre-dispatch shipment rows no longer falsely appear shipped. Old packs remain visible for traceability when staff rebuild stale packing after a cancellation.

Member 3's submitted branch stopped at dispatch. There was no application endpoint to record delivery, so correctly restricted customer returns could never become eligible. The user explicitly approved the minimal warehouse-owned tracking addition described in `docs/requests/customer.md`:

- POST `/api/warehouse/:warehouseId/shipments/:shipmentId/events`, body `{ "event_type": "in_transit" | "delivered" }`, UUID Idempotency-Key.
- Uses existing warehouse role/membership middleware. Locks parent order then shipment, matching real dispatch and cancellation.
- Allows shipped → in_transit → delivered or shipped → delivered. Rejects pre-dispatch, duplicate fresh-key, canceled and backward transitions. Same-key/payload replay returns the recorded result without altering current status; changed payload conflicts.
- Appends deduplicated, explicitly simulated events and an audit entry, sets delivered_at atomically, and marks an order delivered only when all non-canceled units are delivered. No stock change or real carrier connection.
- The staff queue includes shipped/in-transit work and offers “Simulate in transit” and “Simulate delivery.” Receiving/inspection remains Member 3's implementation.

## Verified application journey

A real customer reserves 5 mice, split 3 East / 2 Central. Staff pack both warehouses. The customer sees packed units as unshipped. Staff dispatch both, simulate transit and delivery, and the customer sees two delivered shipments and five delivered units. The customer requests a return of one East unit. Staff receive it into unavailable stock, inspect it as restockable, and the customer sees an inspected RMA; available inventory rises by exactly one.

The browser fixture creates only accounts/reference stock through the shared seed and a new product. It does not insert shipments, tracking events, delivery state or returns. Every subsequent transition uses the actual customer/staff browser controls and application APIs.

The separate database/HTTP suite verifies partial cancellation after packing, rejection of stale dispatch, real staff repacking, repeat dispatch, ownership and warehouse-scope denial, five real dispatch/cancellation races, tracking replay/validation, return eligibility, repeat receipt/inspection, damaged inspection and inventory/ledger reconciliation.

## Setup

Follow the root README for a development database and the existing migration/seed commands. Then run three terminals:

```sh
cd backend
npm install
npm run dev
```

```sh
cd docs/midterm/customer/prototype
npm ci
npm run dev -- --port 5174
```

```sh
cd apps/web/src/features/warehouse
npm ci
npm run dev -- --host 127.0.0.1 --port 5175
```

Customer: http://127.0.0.1:5174/?mode=live. Staff: http://127.0.0.1:5175. Both proxies use the shared API on localhost:3000. Use purpose-created seed customer/staff/manager credentials from the root README; a manager can act across warehouses. Tokens remain in browser memory. No payment or carrier is connected.

## Reproduce isolated checks

Use a dedicated empty database named customer_test; never use team/production data. Apply Member 1's unchanged migration first. The test URLs below are examples; supply the credentials and port of your own isolated test cluster.

```sh
# backend/
npm run typecheck
CUSTOMER_TEST_DATABASE_URL=postgresql://integration_test@127.0.0.1:55439/customer_test \
CUSTOMER_WAREHOUSE_TEST_URL=postgresql://integration_test@127.0.0.1:55439/customer_test \
WAREHOUSE_TRACKING_ENABLED=1 node --import tsx --test src/auth/*.test.ts src/modules/orders/*.test.ts

WAREHOUSE_TEST_URL=postgresql://integration_test@127.0.0.1:55439/customer_test \
WAREHOUSE_WITH_CUSTOMER=1 node --import tsx tests/warehouse.mjs
```

The new cross-module suite and Member 3's suite each create and remove their own temporary schemas. The original customer suite uses fresh fixture IDs in the isolated public test schema. Existing `npm test` directory handling on Node 25 is unchanged; explicit file commands above work.

For the two-role browser journey, run the shared local seed in that isolated database, then from backend/ with DATABASE_URL and JWT_SECRET set for the test database:

```sh
node --import tsx src/modules/orders/fixtures/warehouse-browser.ts
```

Keep the three local servers running, then from the customer prototype runner:

```sh
CUSTOMER_WAREHOUSE_BROWSER=1 npx playwright test tests/warehouse-journey.spec.ts
```

Reprepare the fixture before repeating this mutating browser journey. Its ignored `.customer-warehouse-fixture.json` contains only synthetic IDs. Screenshots are `docs/midterm/customer/screenshots/09-integrated-delivery.png` and `10-integrated-inspected-return.png`.

## Remaining team work

Review the integration branch and approved Member 3 tracking addition before merging into main. Member 4's manager risk/alert workflows and their global quarantine lock protocol need their own integration. Finish real-data scale measurements, final hosting, role credentials and deployment checks. Return windows, refunds/replacements and service-region policy still need team agreement. This verification establishes the customer/warehouse journey on an isolated local database; it does not claim deployment or million-row performance.

## Verification results from this integration session

- Backend TypeScript check: passed.
- Combined customer/auth/real-warehouse database and HTTP test run: **26 passed, zero failed or skipped**. Tracking checks include wrong-role/source denial, malformed requests, pre-dispatch rejection, replay after a later delivery without status regression, one event per successful operation, no tracking stock mutation, and no premature order-delivered aggregate.
- Member 3's original `tests/warehouse.mjs` with `WAREHOUSE_WITH_CUSTOMER=1`: passed.
- Customer frontend production build and warehouse frontend production build: passed.
- Original mock adapter tests: **6 passed**.
- Joint two-role Chrome browser journey: **1 passed**, without JavaScript page errors; screenshots inspected. Only initial reference stock/accounts were fixtures; all fulfillment, delivery, return and inspection transitions used actual UI/API operations.

Tests ran on a fresh isolated local PostgreSQL cluster under `/tmp/dbms-integration-20261129` on port 55439. No team/production data was accessed. A first integration-test assumption about which warehouse cancellation chooses was corrected to follow the module's existing deterministic allocation order; the final actual workflow and race assertions passed. The delivery-return scenario was initially skipped while approval was pending and ran successfully after the approved event endpoint was added.
