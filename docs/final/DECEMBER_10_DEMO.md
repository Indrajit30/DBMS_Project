# December 10 presentation: recent orders and storefront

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
