# Final team run sheet — 15 minutes maximum

**This replaces the earlier 12–15-minute allocation for Shop/Warehouse alone.** Plan **14 minutes of content plus one minute of contingency**. All times below are elapsed from the start of the PPT, not from your own turn.

| Elapsed time | Presenter | Budget | Purpose |
| --- | --- | --- | --- |
| 0:00–3:00 | PPT presenter | 3 minutes maximum | Problem, three-warehouse scope, roles, architecture and evidence |
| 3:00–10:00 | Indrajit | 7 minutes maximum | Shop and Warehouse demo |
| 10:00–14:00 | Manager presenter | 4 minutes maximum | Network overview, one risk/decision, Gemini and audit |
| 14:00–15:00 | Team | 1 minute | Loading/transition contingency or a brief question; not another feature tour |

If the PPT ends at 2:00, keep the saved minute as contingency. Do not expand every subsequent section. Hand off to Manager by **10:00** and finish planned content by **14:00**. Use one visible timer, started with the first PPT slide.

## The time-saving change

Use **two explicitly different orders**:

- **NEW_ORDER_ID:** a new two-product purchase for reservation, cancellation and warehouse fulfillment.
- **SPLIT_AND_RETURN_ORDER_ID = 400508:** one prepared, delivered split order for both the allocation explanation and the customer return request/warehouse inspection.

This lets you complete **all Shop actions first, then all Warehouse actions**, with only one Shop → Warehouse portal switch. Do not present the prepared delivered order as the new order you have just placed. Order **400508** covers both the split example and the return; stay on its detail page for S4–S5.

You will **execute** checkout, eligible cancellation, packing/dispatch, and a return request/receipt/inspection. You will **show and explain** comparison, transfers, supplier receiving and history without processing every example. This covers the important features within seven minutes.

## Before the timer starts

- Open https://multiwarehouse.onrender.com/shop/ and make sure the service is awake. If the browser will remain on Shop while the slides run elsewhere, you can sign in beforehand. Do not rely on its memory login/cart surviving browser navigation to a slide deck.
- Have `customer@demo.test` and `staff@demo.test` ready. Both use **LocalDemo!2026**. Sign in near the relevant part; tokens last about 15 minutes.
- Keep the updated one-page cue card beside you. Write down **NEW_ORDER_ID**, the new **RMA**, and **RETURN_ORDER_ID**.
- Prepared examples were checked read-only on December 10: delivered split and return candidate **400508 = East 12 + Central 1**; rehearsal orders **400509–400523 were removed with user approval**; transfers **502/503**; partial supplier order **66**.
- Keep manager mutations until the handoff: agree not to quarantine the demo return batch or consume the prepared examples before your turn. A quarantined batch would correctly block a restockable inspection. Your friend should use a fresh manager session near their turn and refresh current risk evidence after your inventory changes. Do not use a fixed old transfer quantity in the spoken script.
- Use in-app refresh controls. A full browser reload or portal switch resets the portal's in-memory login. Wait for the warehouse loading panel rather than refreshing repeatedly.

## PPT presenter — 0:00–3:00

Aim for three or four concise slides. Do not also tour the application during this slot.

- **0:00–0:45:** the operational problem: one retailer, three warehouses, customers ordering while staff fulfill/receive/inspect stock.
- **0:45–1:20:** roles and scope: customer ownership, employee warehouse assignments, manager network access.
- **1:20–2:15:** architecture and database design: React/TypeScript, Express/TypeScript, shared PostgreSQL; order item → allocation → lot → shipment item → return item; balances plus ledger and transaction boundaries. Mention the real million-plus order-item dataset and fictional demo transactions.
- **2:15–3:00:** important safeguards and positioning. Name actual alternatives such as Zoho Inventory, Odoo Inventory and Cin7 Core using the existing positioning slide; do not claim superiority over commercial products. End with the live-demo handoff.

Suggested final line: “Indrajit will now demonstrate how the customer and warehouse workflows preserve these stock and access rules.”

## Indrajit — exact seven-minute click-and-say script

### 3:00–3:35 — Catalog, availability and three warehouses

**Click:** Show one category/stock filter, then clear it. Search **DEMO-MOUSE**, open **Wireless Mouse**, and point to East, Central and West availability. Briefly point to comparison/related-product support; do not build a full comparison table live.

**Say:**

> “The shop supports search, category, price and stock filters, sorting, product comparison and complementary products. This product shows availability across all three warehouses. These are fictional products. Availability is rechecked when we place the order; adding to the bag does not reserve stock.”

### 3:35–4:45 — New checkout and atomic reservation

**Click:** Add **2 Wireless Mice / DEMO-MOUSE**, then use Shop essentials and search **DEMO-CABLE** to add **1 USB-C Cable**. View bag, Continue to checkout, and sign in as the customer if prompted. Fill **Professor Demo / 10 Demo Avenue / Newark / 07102 / East / Standard**. Place once. Write down **NEW_ORDER_ID** and its source warehouse, normally East.

At preflight, both products were $20 each: original merchandise total **$60**. Use the actual prices displayed if they changed.

**Say:**

> “I am placing one order with two product lines. Either every line reserves successfully or the transaction rolls back. PostgreSQL locking and guarded updates prevent overselling; an idempotency key protects retries. The allocator prefers one eligible warehouse for the full order. Prices are captured at purchase time, and payment and delivery estimates are simulated.”

### 4:45–5:25 — Partial cancellation and a prepared split

**Click:** On NEW_ORDER_ID, cancel **one unshipped mouse**. One mouse and one cable remain. Then My orders → **400508**; show its two delivered shipments, **12 East + 1 Central**. It is the newest retained order, directly below the order created during the demo.

**Say:**

> “Only unshipped quantities can be canceled; this releases one reservation while the rest of the order continues. Here is a separate prepared split order: thirteen Arc Mice, twelve from East and one from Central. It remains one order with warehouse- and lot-specific allocations for separate fulfillment.”

Do not claim a real refund. The detail header retains the original purchase-time total; canceled quantities are shown separately.

### 5:25–6:10 — Delivered tracking and customer return

**Click:** Stay on order **400508**. Point briefly to its delivered timeline and eligible return action. **Return delivered units → quantity 1 → changed mind → Submit return request**. Record the RMA. RETURN_ORDER_ID is **400508**. Briefly show **Order updates** if on time.

**Say:**

> “The same split order has now been delivered, so I can request a return here without opening another order. Customers see only their own orders and shipment events. Shipped units cannot be canceled; eligible delivered units use a forty-five-day return window. This request creates an RMA, but does not make the item saleable or process a refund.”

Request just **one East-shipment unit** so staff can receive and inspect it at Local East. If a rehearsal already created the request, show that existing RMA; do not request the same unit again. Orders 400518–400520 no longer exist.

### 6:10–6:35 — Warehouse scope

**Click:** Warehouse → sign in as **staff@demo.test**. Show the network/access banner and select **Local East**.

**Say:**

> “Our network has three warehouses. This employee is assigned to East and Central, so the selector lists two. Managers can oversee all three. The API enforces these permissions. These cards count pending warehouse work, not all historical orders.”

### 6:35–7:50 — Fulfill the new order

**Click:** Enter **NEW_ORDER_ID**, Load queue. Orders → **Pick and pack**. Shipments → **Dispatch shipment** → **Simulate in transit**. Wait for each operation to finish. Point to tracking and the delivery simulation button. Click **Simulate delivery** only if comfortably on time; delivery is already demonstrated by the prepared return order.

**Say:**

> “Packing identifies the reserved contents but does not yet remove physical stock. Dispatch rechecks eligibility and updates physical stock, reservations and the movement ledger together. The canceled mouse is excluded, and a repeated completed dispatch cannot deduct stock twice. Carrier events are simulated for the demonstration.”

Do not return to Shop to prove the new timeline during this timed version. Its customer tracking behavior was already shown on the prepared delivered order.

### 7:50–8:40 — Receive and inspect the return

**Click:** Stay in Warehouse. Replace the order filter with **RETURN_ORDER_ID**, Load queue, Returns. Match the RMA → **Receive return** → explain the outcomes → **restockable** after assuming the fictional item passes inspection.

**Say:**

> “Receipt puts the returned unit into physical stock and unavailable stock together. Inspection determines whether it can be sold again. Only an eligible restockable outcome releases it for sale; damaged or quarantined returned units remain unavailable. Retries cannot add the same returned stock twice.”

The return row disappearing after inspection is expected: it is no longer pending. If short on time, explain inspection after receiving the return; do not switch to a deleted rehearsal order.

### 8:40–9:25 — Transfers, supplier receiving and ledger

**Click:** Clear Order ID, Load queue. Use **Transfers**, **Purchases**, then **History**. Show transfer **503**'s incoming remainder, PO **66**'s partial receipt counter/batch, and recent stock movements. **Do not process additional transfer/supplier receipts in the baseline seven-minute script.** Your friend owns the corresponding manager decisions.

**Say:**

> “Warehouse staff can also receive interwarehouse transfers and supplier deliveries in parts. Stock on the road is not counted at both sites. The system rejects over-receipt, keeps held or expired goods unavailable and preserves batch identity. This history records the physical, reserved and unavailable changes.”

If at least 15 seconds ahead, perform **one** extra action: receive one currently outstanding unit on incoming transfer 503 **or** receive two chargers against PO 66 while keeping its batch. Use displayed current quantities, not the old preflight count. Do not attempt both.

### 9:25–10:00 — Handoff

**Say:**

> “We have demonstrated atomic order placement, eligible cancellation, fulfillment and return inspection, and shown the transfer and supplier workflows. They use one shared stock model with traceable movements. My teammate will now show all three warehouses, risk-based manager decisions and the Gemini operations briefing.”

**Hard stop:** hand over by **10:00**, even if an optional feature was not clicked. Do not restart Shop or add a second checkout.

## Manager presenter — 10:00–14:00

| Elapsed time | Show | Speaking focus |
| --- | --- | --- |
| 10:00–10:40 | Fresh manager sign-in; Overview | All three warehouse cards, workload and exception links. Refresh/check current state. |
| 10:40–12:10 | One risk and one decision | Evidence, threshold/sample/context, then one appropriate action: a safe transfer approval **or** a lot-quality decision. Explain rechecking and audit. Do not run both long workflows. |
| 12:10–12:50 | Operations briefing → Generate briefing | Actual Gemini interpretation of aggregate workload; show the AI-generated interpretation label. Decisions remain under application rules/human control. |
| 12:50–13:30 | Audit / related status | Show the resulting recorded action. Briefly point to other manager modules without opening every detail. |
| 13:30–14:00 | Close | Summarize shared database, atomicity, access control, lot traceability and the tested end-to-end application. |

Choose the risk/action to demonstrate before presenting. The lot-quarantine → reallocation → repack cycle is valuable but too long to add on top of transfer approval in this four-minute slot. Use saved evidence or explain the alternate path in one sentence if it is not the chosen live action.

If Gemini times out or returns the explicitly labeled factual fallback, say so and use the saved verified Gemini screenshot. Do not repeatedly press Generate briefing or call the fallback an AI response.

## What to cut first if the clock slips

1. Live comparison-table setup, extra filter combinations, pagination clicks and related-product browsing: mention them, do not tour them.
2. A second live checkout or trying to reproduce the prepared split.
3. Returning to Shop again after warehouse dispatch. This is why the timed route uses an already-delivered return order.
4. Additional transfer/supplier mutations. Show the current partial-receipt controls/counters instead.
5. A second manager risk workflow or a repeated AI generation.

Keep: **three-network/two-assigned clarity; atomic reservation/no overselling; single versus split fulfillment; cancellation versus returns; packing versus dispatch; inspection before restocking; the manager/AI handoff**.

Do not expand your slot if the PPT was short; retain that time for loading and questions. The one-minute contingency is the team's shared reserve, not a minute for each presenter.

## Quick working notes

- Shop: customer@demo.test; Warehouse: staff@demo.test; Manager: manager@demo.test. Password for all demo roles: **LocalDemo!2026**.
- NEW_ORDER_ID: __________________. Source: __________________.
- RETURN_ORDER_ID: **400508**, choose one unit from Local East. RMA: __________________.
- Split example: **400508**, thirteen Arc Mice, **East 12 + Central 1**.
- If rehearsing again, use the existing RMA for 400508 rather than creating duplicate returns.
- Transfers **502/503**, supplier PO **66** are demonstration references; quantities change when processed.
- The [full reference guide](SHOP_WAREHOUSE_DEMO_SCRIPT.md) contains deeper click instructions, professor Q&A and recovery steps. Do not read every paragraph of that reference during the timed demo.
