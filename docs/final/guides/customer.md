# Customer guide

Open `/shop/`. For the fictional demo, sign in as `customer@demo.test` with the purpose-created local password `LocalDemo!2026` (or the team's configured DEMO_PASSWORD). Do not use personal credentials for the course demo.

1. Search products by name/SKU, choose a category or sort by price, and open a product to see warehouse availability. Availability is indicative until placement.
2. Choose a quantity, add to the bag, review quantities and proceed to checkout. Enter a US address/region. No real payment is collected.
3. Place the order once. The server reserves every line together or rejects the whole request without consuming stock. On a retry it uses the same request key. Confirmation shows fulfillment plans by warehouse; plans are distinct from dispatched shipments.
4. Open My orders and the order detail. Refresh tracking to read staff-recorded simulated packing, dispatch, transit and delivery events. Only your own orders are accessible.
5. Cancel only the offered unshipped quantities. Shipped units cannot be canceled.
6. Within 45 days of delivery, choose an eligible shipment item and a return quantity/reason code. Requested units cannot be requested again. Staff receipt/inspection is separate; merely requesting a return never restocks anything. Refund/replacement processing is outside scope.

Demo split: **Arc Wireless Mouse**, quantity 5, reserves 3 from Warehouse A / ARC-EAST and 2 from Warehouse B / ARC-CENTRAL. Screenshots: `docs/final/screenshots/` after running the browser check.

![Delivered split order with an inspected return](../screenshots/02-delivered-return.png)
