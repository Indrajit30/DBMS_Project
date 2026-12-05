# Warehouse employee guide

Open `/warehouse/`. Fictional demo account: `staff@demo.test`, local password `LocalDemo!2026` (or the team's DEMO_PASSWORD). This staff account is assigned to Warehouses A and B; requests for Warehouse C are denied by the server. The manager account can act across all three.

1. Enter an assigned Warehouse ID and load its queue. To find a new order among the full historical dataset, enter its Order ID in the optional filter. Clear the filter to return to the oldest 100 pending orders. Transfer/return queues remain warehouse-wide.
2. Pick and pack an order. Packing creates a shipment plan but does not remove physical stock. If the customer cancels or the manager reallocates held stock, a stale pack cannot be dispatched; pack the current remainder again.
3. Dispatch a packed shipment. Its stock/reservation and movement ledger update together. Retrying a completed dispatch does not consume stock twice.
4. Use **Simulate in transit** and **Simulate delivery** after dispatch. These are fictional carrier updates, recorded in the customer timeline. They do not change inventory.
5. For an approved transfer, dispatch at its source and receive actual quantities at its destination. Partial receipt leaves the rest in transit. Receipt retries are deduplicated. Held-lot receipts enter unavailable stock.
6. Receive a requested return at its original shipment warehouse. Receipt raises physically present and unavailable quantities together. Inspect only after receipt. A restockable inspection releases sellable stock; damaged/quarantined goods stay unavailable. Retries do not restock again.

Never manually edit inventory to make an action pass. The queue/error identifies stale reservations, held lots or invalid quantities. Customer refunds/replacements and manager decisions are separate workflows.

![Scoped warehouse queue after packing a customer order](../screenshots/06-warehouse-queue.png)
