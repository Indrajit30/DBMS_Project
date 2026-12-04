# How we compare

Research date: December 2, 2026. Our column describes a class prototype, not a finished product.

| Job | Spreadsheets and messages | Established inventory systems | Our prototype |
|---|---|---|---|
| **Spot low stock** | Someone checks by hand | Low-stock lists and reorder rules [1][2][3] | Alert showing the rule, dates, sample size and limit |
| **Move stock between warehouses** | Agreed by message | Transfer orders or suggestions, in all three products we checked [1][2][4] | Suggested limit, with the math shown step by step |
| **Approve a transfer** | A message or email | Zoho offers approvals; Cin7 drafts need authorizing [5][6] | Approval rechecks stock, then reserves exact lots |
| **Trace a bad lot** | Search old files | Cin7 recall report, Odoo lot traceability [7][8] | Return rate next to the other lots, with sample sizes |
| **Act on a quality problem** | Tell people one by one | Odoo quality alerts with corrective actions [9] | Quarantine blocks sales and shipping, and lists affected orders |
| **See who decided what** | Often missing | Varies; we did not compare this | Evidence, decision and stock change kept on one record |

## What we can say
- Established products already do many of these jobs, and they do far more than we do.
- Our focus is narrow: **one small retailer, three warehouses, and one path from risk to evidence to approval to stock change to audit.**
- The math behind each suggestion is visible, so a manager can disagree with it.

## What we must not say
- That competitors lack a feature. We did not test their products.
- That we are the first, the only one, or better than them.
- That we save money or time. We have not measured it.

## Sources
| # | Source | How we checked it |
|---|---|---|
| 1 | [Zoho Inventory: Replenishments](https://www.zoho.com/us/inventory/help/items/replenishments.html) | Read the page |
| 2 | [Cin7 Core: Smart reorder](https://help.core.cin7.com/hc/en-us/articles/10955759303055-Smart-reorder) | Search summary only; page blocked us |
| 3 | [Odoo 19: Reordering rules](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/warehouses_storage/replenishment/reordering_rules.html) | Search summary only |
| 4 | [Odoo 19: Inter-warehouse replenishment](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/warehouses_storage/replenishment/resupply_warehouses.html) | Read most of the page |
| 5 | [Zoho Inventory: Transfer orders](https://www.zoho.com/us/inventory/help/warehouses/transfer-orders.html) | Read the page |
| 6 | [Cin7 Core: Generate reorder suggestions](https://help.core.cin7.com/hc/en-us/articles/10553610466575-Generate-reorder-suggestions) | Search summary only |
| 7 | [Cin7 Core: Batch/Lot Recall](https://help.core.cin7.com/hc/en-us/articles/9034450417167-Batch-Lot-Recall) | Search summary only; page blocked us |
| 8 | [Odoo 19: Lot numbers](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/product_management/product_tracking/lots.html) | Search summary only |
| 9 | [Odoo 19: Quality alerts](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/quality/quality_management/quality_alerts.html) | Read the page |

Before presenting, open sources 2, 3, 6, 7 and 8 in a browser. Features can depend on the plan or version.
