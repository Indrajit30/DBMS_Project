# Warehouse operations handoff

Run the backend from backend/ with the repository's database migration, local seed and npm start instructions. From apps/web/src/features/warehouse run npm ci and npm run dev. Open the Vite URL, sign in with a seeded staff account, then load an assigned warehouse. The development proxy uses port 3000. Production hosting needs the same-origin /api proxy and the built dist directory.

## Staff journey
Load the queue. Pick and pack the outstanding reserved allocations for an order at this warehouse. Dispatch its shipment. Check the inventory history for the original lot and negative physical and reserved quantities. A split order produces separate warehouse shipments. For transfers, dispatch at the source, then enter each delivery quantity at the destination. A returned item increases physical and unavailable stock together. Inspect it as restockable, damaged or quarantined. Only a passing inspection releases sellable stock. Damaged and quarantined goods remain held. A held or expired lot cannot pass inspection.

## API
All paths below start with /api/warehouse/:warehouseId. Use a bearer token. Staff require membership in the warehouse. Managers have network access. GET /queue lists up to 100 operational rows per queue and 50 recent movements. POST /orders/:orderId/pack and /shipments/:shipmentId/dispatch take empty objects. POST /returns/:returnItemId/receive receives the full requested line. POST /returns/:returnItemId/inspect takes an outcome of restockable, damaged or quarantine. Return writes require a UUID Idempotency-Key. Item state prevents duplicate receipt and inspection. Inventory changes, event records and state updates commit or roll back together. Return inspections without a stock change are recorded in return_inspections.

## Integration dependencies
Member 2 creates the order allocations and customer return request linked to a delivered shipment item. Both cancellation and staff dispatch lock the parent order before changing allocations. If cancellation wins after packing, dispatch rejects the stale shipment. The schema has no designated return destination, so staff receive at the original shipment warehouse. Routing a return elsewhere needs an explicit receiving warehouse from Member 1/2. Member 4 supplies approved, lot-specific transfer reservations. The existing transfer implementation and this staff UI use /api/transfers. Confirm the shared route and approval ownership with the integration owner before merging. Lot-wide quarantine of active reservations requires coordination with the manager workflow: release or reallocate reservations before moving reserved units to unavailable. Receipt/inspection does not change the customer's refund or replacement.

## Checks
From backend/ run npm run typecheck. Set WAREHOUSE_TEST_URL to a local PostgreSQL test database and run node --import tsx tests/warehouse.mjs. The test creates and removes a dedicated schema. From the warehouse UI folder run npm run build.

Run the optional cancellation race with WAREHOUSE_WITH_CUSTOMER=1 when Member 2’s backend/src/modules/orders is present. The two screenshots use simulated queue records. To regenerate them, start the warehouse Vite app, make Playwright with Chromium available, then run node pitch/warehouse/screens.mjs from the repository root.
