# Expanding the project beyond a shopping application

The professor's feedback in the supplied project summary asks for operational risk, evidence and corrective action beyond inventory/order CRUD. Existing implemented depth already includes atomic lot-level reservations, split shipment fulfillment, returns/inspection, manager risk detection, protected transfer approvals, quarantine/reallocation, audit and a real million-row deployment. Demonstrate these as one connected story rather than three disconnected portals.

The cycle-count and recall additions below remain proposals. Supplier purchasing and partial receiving have now been implemented; see [the connected operations upgrade](OPERATIONS_UPGRADE.md). Add one complete workflow with permissions, state transitions, ledger effects, retries and a measurable failure case before expanding further.

## Priority after the quoted professor feedback

The specific feedback shared on December 8 praises the Tuesday timeline, deck structure, balance-plus-ledger design decision, role-access table and risk/test pairing. Its explicit requested revision is to name two or three actual alternative products. Address that with `pitch/positioning/real-tools-slide.pdf` and the official-source comparison before treating the optional workflow proposals below as additional requirements. This does not rule out separate scope feedback, but these quoted comments do not themselves mandate more features.

## Recommended next: inventory cycle counts and discrepancy approval

Employee starts a count for an assigned warehouse, records physical quantities by lot, submits differences, and a manager reviews/approves adjustments with a reason. Existing tables already model the core: cycle_counts, cycle_count_items, inventory_balances, stock_movements, audit_log. The present application generates count history but does not expose this end-to-end workflow.

Concrete presentation: system expects 100 units; employee counts 97; manager reviews a variance of -3. Approval atomically changes on_hand by -3 and appends a stock movement and audit record. Available stock is recomputed by the database. Reservations and damaged/quarantined stock remain protected.

Proposed owned endpoints: staff `POST /api/warehouse/:warehouseId/counts`, `PUT .../counts/:id/items`, `POST .../counts/:id/submit`; manager `GET /api/manager/counts`, `POST .../counts/:id/approve`. Final DTOs and snapshot semantics should be agreed before coding. Reuse the existing status vocabulary open/submitted/approved/cancelled. Do not silently change shared schema.

Required tests: staff cannot count another warehouse or approve their own adjustment; concurrent stock changes invalidate a stale count; an adjustment cannot drive on_hand below reserved+unavailable; repeated approval applies exactly once; partial multi-lot failure rolls back the entire approval. Preserve a reliable started-at snapshot or movement watermark and revalidate under balance locks.

Why it strengthens the database scope: a new two-role approval workflow, snapshot consistency, derived variance, multi-row atomicity, authorization and immutable accounting. It is a concrete new business process, not another chart.

## Implemented: purchase orders and inbound receiving

The live module now lets a manager submit a supplier purchase order for a warehouse; staff receive partial quantities into identified lots; outstanding quantities and PO state update atomically. Reuse purchase_orders and po_items, which also retain their synthetic history. Connect a manager low-stock recommendation to a PO when no safe interwarehouse transfer is available.

Required rules: submitted POs only; never receive beyond ordered quantity; idempotent partial receipts; exact lot/product consistency; held/expired receipts remain unavailable; every receipt and audit entry commits with the PO counters. The existing one-product-per-PO item model supports only one lot_id per line, so multiple supplier batches on one line require an explicitly reviewed contract/schema extension rather than an incompatible shortcut.

## Next option: recall-case management with impact reporting

Extend the existing lot-quality investigation into a recall case lifecycle (investigating/confirmed/contained/closed/dismissed) using recalls. Show affected shipped units/orders, warehouse stock, in-transit transfers, unshipped reservations, return outcomes and an exportable impact report. The current lot page already provides some traceability, so the new contribution must be case ownership, containment verification and closure evidence rather than a duplicate list.

Customer communications should remain simulated unless explicitly authorized; a high return rate is still an investigation signal, not proof of a defect. Verify cohort/sample thresholds, ownership and joins from lot to shipment to customer without exposing personal data to ordinary customers.

## Presentation priorities for December 10

1. Use a single narrative: customer reserves a split order; staff fulfill it; a customer return adds quality evidence; manager contains the lot and safely reallocates unshipped obligations. Explain the database transaction boundary at each handoff.
2. Show a real failure/retry: competing last-stock reservations, a stale packed shipment after quarantine, or repeat receipt. State the actual tested result.
3. Show the measured million-row evidence and live URL. Historical data is necessary for demand/risk analysis; do not rewrite it to look recent.
4. If adding scope, implement the cycle-count workflow first. Demonstrate the implemented purchasing workflow; keep cycle counts and recall-case extensions labeled proposed. Avoid adding real payments/carriers or an unvalidated AI forecast just for a longer feature list.

No savings, emissions reductions, prediction accuracy or commercial superiority are claimed without measurements.
