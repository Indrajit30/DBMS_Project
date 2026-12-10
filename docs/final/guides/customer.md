# Customer guide

**Live presentation timing:** the whole team has 15 minutes, with seven minutes for Shop and Warehouse together. Use [the current timed run sheet](TEAM_15_MINUTE_DEMO.md) and [one-page cue card](SHOP_WAREHOUSE_CUE_CARD.pdf). This page is a feature reference.

Open `/shop/`. For the fictional demo, sign in as `customer@demo.test` with the purpose-created local password `LocalDemo!2026` (or the team's configured DEMO_PASSWORD). Do not use personal credentials for the course demo.

1. Search products by name/SKU and combine category, price range, in-stock and sorting filters. Compare up to three products and open details to see warehouse availability and complementary products. Availability is indicative until placement.
2. Choose a quantity, add to the bag, review quantities and proceed to checkout. Enter a US address/region. No real payment is collected.
3. Place the order once. The server reserves every line together or rejects the whole request without consuming stock. On a retry it uses the same request key. Confirmation shows fulfillment plans by warehouse; plans are distinct from dispatched shipments.
4. Open My orders, the in-app Order updates inbox and the order detail. Refresh tracking to read staff-recorded simulated packing, dispatch, transit and delivery events. Only your own orders are accessible.
5. Cancel only the offered unshipped quantities. Shipped units cannot be canceled.
6. Within 45 days of delivery, choose an eligible shipment item and a return quantity/reason code. Requested units cannot be requested again. Staff receipt/inspection is separate; merely requesting a return never restocks anything. Refund/replacement processing is outside scope.

Current live split example: **order 400508**, thirteen Arc Wireless Mice reserved as twelve from Local East and one from Local Central. Those quantities are already committed. For a fresh checkout, use **Wireless Mouse / DEMO-MOUSE** and **USB-C Cable / DEMO-CABLE**, rechecking current availability. The older five-unit split example belongs to the resettable isolated browser fixture, not today's remaining live stock.

Use [the complete single-window shop and warehouse script](SHOP_WAREHOUSE_DEMO_SCRIPT.md) for exact clicks, speaking notes, cancellation/return steps and backup IDs.

![Delivered split order with an inspected return](../screenshots/02-delivered-return.png)
