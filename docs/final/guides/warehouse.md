# Warehouse employee guide

**Live presentation timing:** the whole team has 15 minutes, with seven minutes for Shop and Warehouse together. Use [the current timed run sheet](TEAM_15_MINUTE_DEMO.md) and [one-page cue card](SHOP_WAREHOUSE_CUE_CARD.pdf). This page is a feature reference.

Open `/warehouse/`. Fictional demo account: `staff@demo.test`, local password `LocalDemo!2026` (or the team's DEMO_PASSWORD). This staff account is assigned to Local East and Local Central; requests for Local West are denied by the server. The network/access banner distinguishes three network warehouses from two employee assignments. The manager account can act across all three.

1. Select a named assigned warehouse and load its queue. To find a particular order, enter its Order ID in the optional filter and click Load queue. Clear the filter and reload to see up to 100 recent task rows per type. The order filter applies to orders, shipments and returns; transfers and supplier purchases remain warehouse-wide. Use task tabs/search and the named loading state.
2. Pick and pack an order. Packing creates a shipment plan but does not remove physical stock. If the customer cancels or the manager reallocates held stock, a stale pack cannot be dispatched; pack the current remainder again.
3. Dispatch a packed shipment. Its stock/reservation and movement ledger update together. Retrying a completed dispatch does not consume stock twice.
4. Use **Simulate in transit** and **Simulate delivery** after dispatch. These are fictional carrier updates, recorded in the customer timeline. They do not change inventory.
5. For an approved transfer, dispatch at its source and receive actual quantities at its destination. Partial receipt leaves the rest in transit. Receipt retries are deduplicated. Held-lot receipts enter unavailable stock.
6. Receive a requested return at its original shipment warehouse. Receipt raises physically present and unavailable quantities together. Inspect only after receipt. A restockable inspection releases sellable stock; damaged/quarantined goods stay unavailable. Retries do not restock again.

7. In Purchases, record physical supplier receipts against a submitted PO. Partial receipts leave outstanding quantities, preserve the product line's batch and reject over-receipt. Expired or held receipts stay unavailable.

For the current single-window presentation, use [the complete shop and warehouse script](SHOP_WAREHOUSE_DEMO_SCRIPT.md) and its verified December 10 backup IDs.

Never manually edit inventory to make an action pass. The queue/error identifies stale reservations, held lots or invalid quantities. Customer refunds/replacements and manager decisions are separate workflows.

![Scoped warehouse queue after packing a customer order](../screenshots/06-warehouse-queue.png)
