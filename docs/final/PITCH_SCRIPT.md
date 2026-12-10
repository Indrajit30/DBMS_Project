# Twelve-minute team presentation

**December 10 presenter update:** Indrajit is demonstrating Shop and Warehouse, followed by the manager presenter. Use [the current complete walkthrough](guides/SHOP_WAREHOUSE_DEMO_SCRIPT.md) and [one-page cue card](guides/SHOP_WAREHOUSE_CUE_CARD.pdf) for that arrangement. The original four-part outline below includes older resettable fixture examples; the current guide has verified live order IDs, prices and expanded operational features.

Four speaking parts, three minutes each, followed by three minutes of questions. Use the live application where available, with the committed screenshots as an offline fallback. These are timed speaking/demo cues; rehearse the handoffs and stop each part at its marked time. Do not claim public deployment until the team completes the deployment checklist.

## 0:00–3:00 — Member 4: problem, evidence and manager action

**0:00–0:40, slide 1: the problem.**

“Imagine one retailer with three warehouses. Warehouse A has sixty days of an item, B has two and C has fifteen. These are our fictional demonstration numbers. A network total can look healthy while one region is about to run short. A return spike can also be hidden when every lot is combined. Our application connects the risk, its evidence, an accountable decision and the resulting stock movement.”

**0:40–1:20, slides 2–3: people and solution.** Show the home page and three role links.

“Customers need a trustworthy availability and order view. Employees need work restricted to their assigned warehouses. Managers need the network picture and enough evidence to disagree with an alert. Our scope is one retailer, three locations and three server-enforced roles. The browser cannot grant itself a warehouse or another customer's order.”

**1:20–2:10, slide 4: investigate and decide.** Open the risk overview, the imbalance proposal and B17 quality evidence; pause while the audience reads the samples.

“The transfer limit accounts for source protection stock and destination need. Approval checks the limit again in the same transaction that reserves the lots. B17 has twelve defect-related units out of eighty in this scene, compared with eight out of four hundred in other lots. We show both samples. A signal is a reason to investigate, not proof of a defect. Quarantine blocks sale and dispatch; reallocation can preserve unshipped customer obligations.”

**2:10–2:45, slide 5: alternatives and limits.**

“Zoho Inventory supports batch-aware warehouse transfers and approvals. Odoo Inventory supports replenishment routes and lot traceability. Cin7 Core uses sales history to suggest replenishment, including transfers. A three-warehouse retailer could consider all three. Our course project focuses on making one risk-to-evidence-to-action workflow inspectable and testing its stock safety in PostgreSQL. We have not benchmarked these products or established commercial superiority.”

Use the replacement slide in `pitch/positioning/real-tools-slide.pdf`; its official-source research and interpretation limits are in `pitch/positioning/comparison.md`.

**2:45–3:00, handoff.** “Now Member 2 will show how the same stock supports a customer order.”

## 3:00–6:00 — Member 2: customer order and split fulfillment

**Live-data preparation note:** December 8 seeded presentation orders 400504–400506 are already reserved. Use order 400505 for the five-mouse split demonstration (3 from A, 2 from B). Its five Arc Mouse units are committed, so use another in-stock product if demonstrating a fresh checkout. The scripted five-unit purchase below remains valid in the disposable demo, which resets its sample stock. See DECEMBER_10_DEMO.md for live instructions.

**3:00–3:40, slide 6: discover.** Open `/shop/`, search Arc Wireless Mouse, open details, and point to availability.

“Search and filters use the shared catalog. These are fictional products and indicative availability. Stock is guaranteed only when the server commits the order. We prefer one eligible warehouse that can supply every line. Where that is impossible, allocations retain warehouse and lot identity.”

**3:40–4:40: split checkout demonstration.** Add five mice, sign into the demo account, show the bag and address form, and place the order. Allow time for each screen.

“This item costs thirty-nine dollars. A has three units and B has two, so five units total one hundred ninety-five dollars. The confirmation shows three reserved from ARC-EAST and two from ARC-CENTRAL. This is one order with two fulfillment plans. The server reserves every required line together. If one item is short, the entire transaction rolls back. An idempotency key makes a retry return the original order instead of charging stock twice. Payments are simulated.”

**4:40–5:25: order detail and tracking.** Show delivered screenshot 02 if staff have not yet dispatched the live order.

“The customer sees only their own order history and details. Reservations and actual shipments are distinct. Once staff dispatch, events appear here; shipping and carrier events are simulated. The cancellation action offers only unshipped units. A competing dispatch cannot allow us to cancel units that have already shipped.”

**5:25–5:50: return request.** Show the return item selector, remaining quantity and reason code.

“Within the assumed forty-five-day window after delivery, a customer can request eligible shipped items. Duplicate requests cannot claim the same units twice. A request does not restock inventory. Employees must receive and inspect the item.”

**5:50–6:00, handoff.** “Member 3 will show what happens to these allocations inside the warehouse.”

## 6:00–9:00 — Member 3: fulfillment, transfer and return inspection

**6:00–6:40, slide 7: assigned work.** Open `/warehouse/`, sign in and load Warehouse A.

“The API reloads employee warehouse membership on protected requests. This demo employee can use A and B, and cannot access C. Queues connect to the customer's actual allocations; we do not create a second inventory model.”

**6:40–7:25: pack and dispatch.** Pack one order, show its lot, dispatch, then record simulated transit/delivery. Switch warehouse for the second portion if time permits; otherwise show the saved customer screenshot.

“Packing identifies the shipment contents. Dispatch checks eligibility again and decreases physical stock and its reservation together. The movement ledger records the source lot. Repeated dispatch cannot subtract stock twice. A held lot cannot leave just because someone packed it earlier; reallocation invalidates that stale pack and staff rebuild it from the replacement allocations.”

**7:25–8:10: transfer movement.** Show a manager-approved transfer, dispatch and receipt views.

“Approval reserves source stock. Dispatch takes it out of the source. It is in transit until receipt, so we do not count it as physically present at both warehouses. Partial receipt records only the received quantity, and retrying the same receipt does not add it twice. A quarantined lot received in transit is unavailable immediately.”

**8:10–8:45: return inspection.** Receive a customer return, inspect as restockable or damaged and point to its lot and audit trail.

“Return receipt alone does not make goods sellable. Inspection decides the disposition. Only eligible inspected stock returns to availability. Damaged goods remain unavailable, and their lot evidence can feed the manager investigation. Customer returns, employee inspection and manager decisions are connected workflows with separate permissions.”

**8:45–9:00, handoff.** “Member 1 will explain the database safeguards and the full-scale evidence.”

## 9:00–12:00 — Member 1: database, concurrency, scale and release

**9:00–9:50, slide 8: data architecture.** Show the typed ER diagram and follow order item → allocation → lot → shipment item → return item.

“PostgreSQL is the common source of truth. Available equals physically on hand minus reserved minus unavailable. Nonnegative checks and transaction-level workflow checks protect that accounting. Each stock mutation and its ledger entries commit together. We use explicit parameterized SQL, row locks or guarded updates, and deterministic locking rather than maintaining parallel module stock tables.”

**9:50–10:25: the last-five-units question.** Show verification results.

“If ten buyers compete for the last five units, they do not each trust the displayed number. Database locking serializes competing reservations and the remaining requests fail safely. Multi-item failure rolls back earlier lines. Our final local integration suite passed fifty-five checks, plus separate warehouse and browser journeys covering cancellation races, authorization, retries and quarantine.”

**10:25–11:10: measured scale.** Show actual evidence counts and query comparison.

“The generator loaded one million order-item rows. With the planned scenario history, the measured total is one million five hundred and three, across exactly three warehouses. The load was real, not an estimate. The measured database was about 2.68 GiB on the reported local environment. Plans compare identical application SQL with existing indexes against forced sequential scans; they are not a new-index speedup claim or a load-test percentile.”

**11:10–11:45, slide 9: risks and release.**

“One integration setback was checking manager safety stock before a separate reservation transaction. We extracted a shared helper so the check and reservation now commit together. The app has reproducible setup, role guides and deployment configuration. The full database is hosted on Azure and the application is live on Render; external role checks passed. The team still needs to rehearse and submit. Single-warehouse preference may reduce unnecessary splits, but we have not measured environmental or cost savings. Payments and carriers remain simulated.”

**11:45–12:00: close and question transition.**

“Our next validation is manager feedback: can they understand the evidence and choose the right action? We can now trace that choice from a customer order through a physical lot and back to the audit record. We are ready for questions.”

## Three-minute question reserve

- **Why not a spreadsheet or ERP?** The course implementation demonstrates explicit transactions, role boundaries and traceable evidence; it does not establish commercial superiority.
- **What if replacement stock is short?** The whole reallocation action rolls back; obligations stay reserved and dispatch remains blocked until another valid action.
- **How are false quality alerts reduced?** Comparable delivery cohorts, reason/inspection evidence, minimum samples and a human decision; no automatic claim of defect certainty.
- **Can the full dataset fit a tiny free database?** Not this measured lot-level history. Use actual counts/storage plus operational headroom when selecting a host.
- **What is still missing?** See HANDOFF.md: public deployment, external access check, public role credential publication, license decision and team course submission.
