# Multiwarehouse Order Fulfillment and Returns

A single retailer coordinates customer orders, lot-tracked warehouse stock, split shipments, customer returns and manager risk decisions across exactly three warehouses.

## Live application

**[Open the application](https://multiwarehouse.onrender.com)**. Direct portals: [Customer](https://multiwarehouse.onrender.com/shop/), [Warehouse employee](https://multiwarehouse.onrender.com/warehouse/), [Manager](https://multiwarehouse.onrender.com/manager/).

Fictional accounts: `customer@demo.test`, `staff@demo.test`, `manager@demo.test`; purpose-created demo password `LocalDemo!2026`. The free app may need time to wake after idle periods. PostgreSQL is hosted separately on Azure with the complete million-item history.

## Application and team

The integrated application has three portals: customer `/shop/`, warehouse employee `/warehouse/`, and manager `/manager/`. React/TypeScript/Vite provides the frontend; Express/TypeScript and PostgreSQL provide one shared authenticated API and database. SQL is parameterized and stock changes use transactions, explicit row locking/conditional updates and an append-only movement ledger.

Member 1 supplies shared schema, migrations, authentication, database infrastructure and synthetic generation. Member 2 supplies catalog, checkout, atomic allocation, customer order management/tracking and return requests. Member 3 supplies scoped warehouse fulfillment, transfer movement and return inspection. Member 4 supplies risk evidence, alerts, safe transfer decisions, lot quality and manager audit workflows. The final integration connects these through the shared contracts and transaction helpers.

## Concrete multiwarehouse example

A customer buys five Arc Wireless Mice at $39 each. Warehouse A has three eligible ARC-EAST units and Warehouse B has two eligible ARC-CENTRAL units; Warehouse C has none. No single warehouse can supply five, so one transaction reserves three from A and two from B. The total is $195 with no real payment processing. If either reservation fails, neither is committed. Retrying the same checkout key returns the same order.

Confirmation shows both fulfillment plans. Staff pack and dispatch two shipments, each linked to its source lot and allocation. Simulated transit/delivery events appear in the customer's order. Already shipped units cannot be canceled. Within 45 days of delivery, the customer may request eligible shipped units for return; receipt/inspection remains an employee action, and only eligible inspected stock is restocked.

![Customer storefront](screenshots/01-store.png)

![Delivered order and return](screenshots/02-delivered-return.png)

## Real alternatives and positioning

A three-warehouse retailer could consider Zoho Inventory, Odoo Inventory, or Cin7 Core. They document warehouse transfers/approvals, configurable replenishment/lot traceability, and sales-velocity replenishment suggestions respectively. Our project demonstrates a focused risk-to-evidence-to-action workflow and tested PostgreSQL safety; it does not claim these capabilities are unique. See the [official-source comparison](../../pitch/positioning/comparison.md) and [presentation slide](../../pitch/positioning/real-tools-slide.pdf).

## Manager intervention

The planned scene provides A=60, B=2 and C=15 days of stock, plus a lot B17 return signal of 12 defect-related units out of 80 versus 8/400 in other lots. A risk signal prompts review rather than proving a manufacturing defect. Managers acknowledge and assign alerts, approve transfers within rechecked protection stock, and reassess after staff receive the goods. Quarantine blocks sales and dispatch; transactional reallocation moves unshipped customer obligations to eligible lots without canceling demand. All actions record audit evidence.

![Manager risk overview](screenshots/03-manager-overview.png)

![Customer reservation reallocated](screenshots/04-reallocated.png)

![Transfer received and alert resolved](screenshots/05-transfer-resolved.png)

## December 10 demonstration

The store now has six correctly classified collections, original illustrative product imagery, and price/availability filters. Fresh pending presentation orders 400504–400506 demonstrate single-warehouse, split and multi-item reservations with actual December 8 New York timestamps; older history is preserved. See [the presentation walkthrough](DECEMBER_10_DEMO.md). Proposed scope extensions, led by cycle-count reconciliation, are clearly separated in [the roadmap](NEXT_LEVEL.md).

## Reproduction and evidence

Run `npm ci && npm run demo` with Node 22.18+ and PostgreSQL tools to start a disposable demonstration. Purpose-created fictional accounts and role-specific instructions are in the root README and [customer](guides/customer.md), [warehouse](guides/warehouse.md), and [manager](guides/manager.md) guides.

The real scale run loaded 1,000,000 order items; after planned history it contained 1,000,503. It used exactly three warehouses and a measured 2.68 GiB database. The [verification report](VERIFICATION.md) links actual row counts, load timings, SQL plans and test outcomes. Payments, shipping events and customer data are fictional.

## Publication status

The public HTTPS application is live on Render and connected to the full Azure PostgreSQL dataset. External-client API and browser checks passed for all three roles, including wrong-role, foreign-order and unassigned-warehouse denials. [Public verification evidence](evidence/public-deployment.json) records the check time and scope. This public smoke test does not mutate orders or stock; full transaction/race and workflow checks are documented separately in [verification](VERIFICATION.md).

The team should rehearse the presentation, review/merge the integration PR and submit this project page with the live URL and role guides. Follow the [deployment handoff](DEPLOYMENT.md) for future releases.
