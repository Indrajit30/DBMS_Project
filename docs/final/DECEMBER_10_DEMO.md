# December 10 presentation: recent orders and storefront

## Current Shop and Warehouse presentation

The full team has **15 minutes maximum**: PPT 3, Indrajit Shop/Warehouse 7, Manager 4, contingency 1. Use the [final timed team run sheet](guides/TEAM_15_MINUTE_DEMO.md), [printable timed script](guides/TEAM_15_MINUTE_DEMO.pdf), and updated [one-page cue card](guides/SHOP_WAREHOUSE_CUE_CARD.pdf). The [longer reference guide](guides/SHOP_WAREHOUSE_DEMO_SCRIPT.md) is for rehearsal and questions, not a 12–15-minute slot for Indrajit alone.

## Final simplification approved December 10

Orders **400509–400523** were deleted at the user's explicit request. Orders through **400508** remain, with original placement dates. The cleanup saved a private, git-ignored restore snapshot and reversed the removed orders' inventory effects with compensating ledger entries; all six affected balances reconcile. Supplier purchases and transfers were retained.

**400508** is now delivered through two real simulated-workflow shipments: **12 Arc Wireless Mice from East and one from Central**. No return has been requested yet. Demonstrate split fulfillment, tracking and a one-unit return from its East shipment on this same page. After checkout, the newly placed order is first and 400508 is immediately below it in normal chronological history. No pinned shortcut is used. Do not reset the order sequence; deleted rehearsal IDs are not reused.

The active-workload manifest and queue counts below describe the earlier preparation, before this approved cleanup. Do not rerun `prepare-active-demo.mjs`: it would recreate the deleted rehearsal scenarios. Use `simplify-presentation-orders.mjs --apply` for the bounded, repeat-safe cleanup and `prepare-consolidated-demo.mjs --apply` to resume delivery of 400508 if necessary. The cleanup was exercised against isolated PostgreSQL reservations, dispatched shipments, received/inspected returns, history preservation, ledger reconciliation and repeat execution before applying to Azure.

## Explain three warehouses versus two employee assignments

The application has **three active warehouses: Local East, Local Central and Local West**. Start the demo in Manager → Overview to show all three network cards. Then sign into Warehouse as staff@demo.test: the employee is assigned only to East and Central. The staff page explicitly displays the network total, its two assigned locations and a selector labeled “Your assigned warehouses.” Manager access in Warehouse lists all three. These counts come from PostgreSQL, not hardcoded presentation text.

Suggested explanation: “Our retailer operates three warehouses. This employee is assigned to East and Central, so their workspace only exposes those two. Managers can oversee the entire network.” The hidden West option is a permissions boundary; the underlying third warehouse and its inventory remain present. Neither this clarification nor the demo refresh grants staff access to West.

## Active workload refreshed on December 10

The warehouse cards show outstanding work, not total historical orders. A read-only audit on December 10 found 400,507 orders, with the latest placed on December 9 in New York time; 380,970 were delivered, 19,489 partially cancelled and 46 cancelled, leaving only two allocated orders. The low task counts were principally a workflow-state issue rather than an old-dataset issue.

`scripts/prepare-active-demo.mjs --apply` appends a clearly labeled workload through the real application services and role-protected routes. It preserves the five-year history and creates no backdated or future events. It adds 15 customer orders across picking, packing, transit, delivered/return and partial-cancellation scenarios, two warehouse transfers, and five supplier POs (two fully received to replenish split-order stock; three pending/partially received).

The script uses deterministic per-day operation keys, refuses an unexpected production target, and does not reset inventory. All stock enters through normal supplier receipt and every order reservation, dispatch, return receipt and transfer writes the existing ledger. A local isolated trial ran twice with identical order/shipment/return/transfer/PO/movement counts and zero invalid balances, ledger mismatches or future orders. The application remains available during the append. A partial interruption can be resumed with the same command on the same day. Do not rerun the million-row generator on Azure.

After the refresh, open Warehouse, leave Order ID blank, select Local East or Local Central and click **Load queue**. Use the task tabs to pick/pack, dispatch, inspect returns, receive transfers and receive supplier stock. Open Customer → My orders and Order updates for the corresponding fresh customer-side states. Managers can see all three warehouses; the employee's original East/Central assignments stay intact.

Prepared Local East queue: **8 unshipped orders, 3 active shipments, 2 return items, 2 transfer lines and 2 supplier orders**. Local Central: **4, 2, 1, 2 and 1** respectively. Counts change naturally as the team completes tasks.

Useful customer orders: **400508** shows split fulfillment; **400513–400515** are packed; **400516–400517** are in transit; **400519–400521** demonstrate returns; **400522** shows partial cancellation. All belong to customer@demo.test. The employee can act on East/Central tasks; use the manager role to inspect West order **400512**.

Exact prepared IDs, actual creation times, queue counts and stock/date verification are recorded in [the December 10 active-workload manifest](evidence/active-demo-2026-12-10.json). These are fictional presentation transactions, not evidence of real commercial activity. Preparing this data requires no frontend deployment.

## Actual date audit

Before the December 8 refresh, Azure contained 400,503 orders dated from December 6, 2021 through December 5, 2026. No orders were in the future. The five-year generated history is intentional and supports demand/quality evidence; it is not a date bug.

With the user's approval, three clearly labeled presentation orders were added through the existing atomic reservation service. They were created on **December 8, 2026 in America/New_York**. Their UTC timestamps appear as December 9 shortly after midnight, which is the same instant in another timezone. Previous orders were not backdated or shifted, and no future completed shipments/returns were fabricated. The presentation date is December 10; data created on December 8 is recent activity, not a claim the presentation already occurred.

| Order | Scenario | Fulfillment |
|---|---|---|
| 400504 | Presentation demo — single warehouse | 2 Wireless Mice from Warehouse 1 |
| 400505 | Presentation demo — split fulfillment | 5 Arc Wireless Mice: 3 from Warehouse 1, 2 from Warehouse 2 |
| 400506 | Presentation demo — multi-item order | 2 Travel Chargers and 1 USB-C Cable from Warehouse 1 |

These orders are intentionally unshipped, with real stock reservations. Sign in as customer@demo.test to see them in My orders. In the staff portal, select Warehouse 1 or 2 and use the Order ID filter to pick/pack and dispatch the corresponding portion. Do not re-buy five Arc Mice while the split order already reserves its five demonstration units; use another in-stock product for a fresh checkout demonstration or fulfill the existing split order.

`node scripts/refresh-presentation.mjs` uses the private ignored Azure configuration. It corrects only the known fictional catalog categories, never rewrites old order dates, uses actual creation times and deterministic per-day order keys, and calls the existing order reservation service. Repeating it on the same New York day reuses those orders instead of reserving twice. Do not rerun the full generator on the live database. A later-day run can legitimately find the limited split product already reserved; it reports a safe shortage rather than silently adding stock.

Evidence: `docs/final/evidence/presentation-refresh-2026-12-08.json` includes before/after timestamps, changed category metadata, fresh order allocations and inventory-bound verification. 440 categories were corrected; the six active category counts are audio 67, connectivity 68, input 68, power 101, storage 33, workspace 168.

The updated store is deployed at [the public shop](https://multiwarehouse.onrender.com/shop/). Public category/filter/image/mobile checks passed; see `docs/final/evidence/public-store-refresh.json`. The hosted database now has 1,000,507 order items after the four new presentation-order lines, with zero ledger mismatches.

## Store improvements

The old category formula multiplied the product ID by three modulo six, selecting only two categories; product type and category were unrelated. The generator now maps each product family to its actual category, and the existing Azure catalog was corrected transactionally with audit entries. IDs, SKUs, prices and inventory were preserved by that metadata correction.

The catalog now loads all categories/counts from a dedicated API rather than learning categories from the first product page. Search, category, price range, availability and sort compose together, result totals refer to the full filtered collection, and paging retains the active filters. The store uses original optimized product-family photographs and a new editorial hero. These are explicitly illustrative images of fictional products, not manufacturer photography or validated specifications.

## Scope discussion

See NEXT_LEVEL.md. The recommended additional complete workflow is stock counting → discrepancy submission → manager approval → safe stock adjustment and audit. Existing cycle-count tables can support the foundation, but this workflow is still proposed and must not be presented as implemented.

## Expanded operations demonstration

The [connected operations guide](OPERATIONS_UPGRADE.md) includes the new manager-to-warehouse supplier purchasing demonstration, partial receipt checks, customer comparison/inbox, and optional Gemini setup. This workflow uses existing tables and preserves the historical order dates. Use a fictional supplier and batch code; receipt records add actual demo inventory.
