# Real alternatives for a three-warehouse retailer

Research checked December 8, 2026 against official product documentation. This is a documented-capability comparison, not a hands-on product benchmark or procurement recommendation. Plan, edition, configuration and add-on availability must be verified before buying.

| Real tool | Relevant documented capabilities | Why this retailer could consider it (our inference) |
|---|---|---|
| **Zoho Inventory** | Transfers between source/destination warehouses, selecting batches and quantities, and a manager approval workflow. [Transfer documentation](https://www.zoho.com/us/inventory/help/warehouses/transfer-orders.html) | A retailer that needs controlled warehouse transfers and batch identification can evaluate these documented workflows. |
| **Odoo Inventory** | Configurable inter-warehouse replenishment using make-to-order or reordering rules, plus lot tracking across receipts and deliveries. [Replenishment](https://github.com/odoo/documentation/blob/19.0/content/applications/inventory_and_mrp/inventory/warehouses_storage/replenishment/resupply_warehouses.rst), [lot traceability](https://github.com/odoo/documentation/blob/19.0/content/applications/inventory_and_mrp/inventory/product_management/product_tracking/lots.rst) | A retailer that wants configurable resupply routes and traceability can evaluate Odoo's configuration-based approach. |
| **Cin7 Core** | Inventory-velocity-based reorder suggestions and creation of proposed inter-location transfers that require authorization; stock availability and movement views by location. [Reorder suggestions](https://help.core.cin7.com/hc/en-us/articles/10553610466575-Generate-reorder-suggestions), [availability/movements](https://help.core.cin7.com/hc/en-us/articles/9034588181263-View-product-availability) | A retailer that wants replenishment decisions informed by sales history and stock across locations can evaluate these planning tools. |

The “why” column is our interpretation of the documented capabilities, not a claim about market share, adoption, suitability for every business or purchasing outcomes. Odoo's rendered website could not be retrieved in this check; its official 19.0 documentation source was read directly from the vendor's GitHub repository. The Zoho and Cin7 linked documentation pages were read successfully. Prices, supported location counts by plan, setup effort and feature gaps were not tested.

## Position our project fairly

Established tools already address important parts of this problem. Our course contribution is a focused demonstration for one retailer and three warehouses: **risk → evidence → accountable decision → safe stock change → audit**.

We expose assumptions and sample sizes, enforce server-side roles and warehouse/customer scope, revalidate lot reservations in PostgreSQL transactions, and preserve traceable stock/audit records. We can show our source, concurrency/retry tests, actual million-row evidence and live workflows. Those are claims about our implementation, not assertions that competitors lack equivalent safeguards.

The project still uses fictional products/customers and simulated payment/carrier events. Cycle-count approval, purchase-order receiving and recall-case expansion are proposals in docs/final/NEXT_LEVEL.md, not implemented differentiators.

## Replace the generic competitor slide

Use `real-tools-slide.html`, its one-page PDF, or its PNG in the team's existing deck. Keep the professor-praised Tuesday timeline, problem/screens/data/risks structure, balance-plus-ledger decision, role-access table and paired risks/tests. Replace the generic categories on the positioning slide with the three product names and their documented overlap.

Suggested 35-second narration:

“Zoho Inventory supports batch-aware warehouse transfers and approvals. Odoo Inventory supports replenishment routes and lot traceability. Cin7 Core uses sales history to suggest replenishment, including transfers. A three-warehouse retailer could consider all three. Our course project focuses on making one risk-to-evidence-to-action workflow inspectable and testing its stock safety in PostgreSQL. We have not benchmarked these products or established commercial superiority.”

Do not say “only we prevent overselling,” “competitors cannot quarantine,” “we are cheaper/easier,” or “we improve cost/delivery by X%.” These were not established by this research. No commercial trials or comparative performance measurements were conducted.
