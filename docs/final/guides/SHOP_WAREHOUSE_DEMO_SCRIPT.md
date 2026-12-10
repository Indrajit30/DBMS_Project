# Shop + warehouse: complete presentation script

**Presenter:** Indrajit. **Manager presenter:** your teammate. **Suggested duration:** 12–15 minutes, including clicks and sign-ins. A shorter route and backup examples are at the end.

**Demo story:** one customer order → atomic reservation → eligible cancellation → packing and dispatch → customer tracking and return request → warehouse inspection → transfers and supplier receiving → manager handoff.

Prepared records and prices below were checked read-only on December 10, 2026. No orders or stock were changed while preparing this guide. Actions you perform during rehearsal or the presentation do change the demo database, so pending counts and remaining quantities will change naturally.

## 1. Before the professor arrives

- Open https://multiwarehouse.onrender.com/shop/ in your single presentation window. Use roughly 90–100% browser zoom and a readable desktop window.
- Briefly visit the site a few minutes before presenting so the hosted service is awake. Start your actual sign-ins close to the demo: tokens last about 15 minutes.
- Keep this guide beside you or print its quick-reference page. Write down the new order ID and return reference as you create them.
- Your teammate handles the Manager portal, including network overview, risk decisions, lot quality, supplier approval/creation and the Gemini briefing. Your sections do not require opening Manager.
- The retailer has **three warehouses: Local East, Local Central and Local West**. The staff account is assigned to **East and Central only**. Show the three-location product availability and the staff page's explicit network/access banner. Your friend will show the full manager network view.
- Use **Wireless Mouse — SKU DEMO-MOUSE** and **USB-C Cable — SKU DEMO-CABLE** for the new checkout. Exact SKU searches avoid similarly named sample variants.
- Leave the prepared split order **400508** unchanged so it remains an easy example of split fulfillment. Do not try to reproduce its 13-unit purchase from today's remaining seven Arc Mice.
- Tell your friend which transfer or receipt you will process. After your handoff they should run **Run risk check** against the resulting stock before explaining current recommendations. Do not promise an old fixed transfer quantity.

| Portal | URL | Email | Password |
| --- | --- | --- | --- |
| Shop | https://multiwarehouse.onrender.com/shop/ | customer@demo.test | LocalDemo!2026 |
| Warehouse | https://multiwarehouse.onrender.com/warehouse/ | staff@demo.test | LocalDemo!2026 |
| Manager — teammate | https://multiwarehouse.onrender.com/manager/ | manager@demo.test | LocalDemo!2026 |

**Single-window behavior:** portal navigation and a full browser reload reset that portal's in-memory login. Sign in again when the next phase asks you to. Within Shop, use **Shop essentials**, **My orders** and **Order updates**. Within Warehouse, use its tabs and **Load queue**. Do not use browser reload to refresh stock or tracking, particularly while filling the bag/checkout.

Fill these in during the demonstration:

- NEW_ORDER_ID: ____________________
- FULFILLMENT_WAREHOUSE: ____________________ (normally Local East for the proposed basket)
- RETURN_ORDER_ID: ____________________ (normally the same NEW_ORDER_ID)
- RETURN_RMA: ____________________

## 2. Opening — 30 seconds

**Show:** Shop catalog.

**Say:**

> “I will demonstrate the customer and warehouse sides of our multiwarehouse fulfillment application. My teammate will then show the manager's network view and decision tools. We operate one retailer with three warehouses and use one shared PostgreSQL database. The key challenge is making the stock shown to customers agree with reservations, shipments and returns. Our products and business transactions are fictional, and payment and carrier events are simulated.”

## 3. Discover and compare products — about 90 seconds

**Click:**

1. Briefly show the category chips/dropdown. Select **Power & charging**, a price range, **In stock only**, and **Price: low to high**. Point to the result count.
2. Click **Clear filters** before the next searches. The sort choice may remain selected; that is fine for an exact SKU search.
3. Search **DEMO-MOUSE** and click **Compare product** on Wireless Mouse.
4. Search **DEMO-SPLIT-MOUSE** and click **Compare product** on Arc Wireless Mouse.
5. Scroll to **Compare your shortlist (2/3)**. Point to price, category, available units and SKU. You can compare up to three products.
6. Search **DEMO-MOUSE** again and open **Wireless Mouse**. Point to **Local East, Local Central and Local West** in availability. This visibly establishes the three-warehouse network before staff access is discussed.
7. Briefly point to the complementary products further down the detail page, then return to the quantity control.

**Say:**

> “Customers can combine search, category, price, stock and sorting filters. The results come from the full catalog, with pagination, rather than filtering only the cards already visible. We can compare up to three products using their recorded prices and availability.”
>
> “This detail page shows availability across all three warehouses. The number excludes committed or unavailable stock and is rechecked when the order is placed. Viewing an item or adding it to a bag does not reserve it. We also suggest in-stock products from complementary categories. The product images illustrate fictional product families.”

**Point, rather than spend time clicking:** Load more products when a broad search has more results; an empty-results state when filters are too restrictive; customer account registration. Use the existing demo customer for this walkthrough so the prepared order history remains accessible.

## 4. Bag, checkout and atomic reservation — about 2 minutes

**Click:**

1. On **Wireless Mouse / DEMO-MOUSE**, set **Quantity = 2** and click **Add to bag**.
2. Use **Shop essentials**, search **DEMO-CABLE**, open **USB-C Cable**, set **Quantity = 1**, then **Add to bag**.
3. Click **View bag**. Show the quantity and Remove controls; keep the basket at two mice and one cable.
4. Click **Continue to checkout**. If asked, sign in as customer@demo.test.
5. Fill the fictional address below. Select **East** and **Standard**.
6. Click **Place order · Simulated payment** once and wait for **Every item, reserved.**
7. Write down **NEW_ORDER_ID** from the confirmation. Note its actual fulfillment warehouse(s). With the checked stock and East address, both products should be reserved from Local East.

| Checkout field | Enter |
| --- | --- |
| Recipient name | Professor Demo |
| Address line 1 | 10 Demo Avenue |
| Address line 2 | Leave empty |
| City | Newark |
| Postal code | 07102 |
| Region | East |
| Service level | Standard |

At the preflight check, both selected products cost **$20 each**, so the original merchandise total for this basket is **$60**. Read the actual confirmation if prices have changed. There is no real card payment, tax or carrier charge.

**Say:**

> “The bag lets a customer change quantities before checkout. The final prices and stock are confirmed by the server. I am buying two product lines so this is also a multi-item reservation.”
>
> “Order placement is atomic: either every required line is reserved or the transaction fails without keeping a partial reservation. PostgreSQL transactions and row locking prevent competing buyers from reserving the same last units. Request retries use an idempotency key so the same placement is not applied twice.”
>
> “The confirmation distinguishes reserved fulfillment plans from actual shipments. Our policy prefers a single eligible warehouse when it can supply the complete order. Regional planning cost ranks eligible choices, and older eligible lots are used first. The displayed shipping costs and arrival dates are simulated planning estimates.”

**Honest boundary:** this clickthrough shows the normal workflow. The competing-buyers and rollback guarantees were checked in isolated concurrency/integration tests; do not claim you have just stress-tested them in the browser. The allocator is a deterministic heuristic, not a globally optimal routing solver.

## 5. Cancel one eligible unit; show a genuine split — about 90 seconds

**Click:**

1. In NEW_ORDER_ID, scroll to **Manage your quantities**.
2. For **Wireless Mouse**, click **Cancel unshipped units (…)**.
3. Set **Quantity to cancel = 1**, then **Confirm cancellation**.
4. Point to **2 ordered · 0 shipped · 0 delivered · 1 canceled** for the mice. The cable remains ordered. One mouse and one cable still need fulfillment.
5. Open **My orders** and order **400508**. Use **Load older orders** if needed to find it. Show its two reserved fulfillment plans: **12 Arc Wireless Mice from Local East and 1 from Local Central**.
6. Keep NEW_ORDER_ID written down; it is the order you will fulfill next.

**Say:**

> “Customers can cancel only the quantities that have not shipped. This cancels one mouse, releases its reservation and keeps the remaining order active. It does not cancel the whole order.”
>
> “Here is a prepared split example. One order contains thirteen Arc Mice: twelve are reserved from East and one from Central because the allocation could not satisfy the entire quantity at one eligible warehouse. It remains one customer order, with warehouse- and lot-specific allocations that can become separate shipments.”

**Important:** the detail page preserves the original purchase-time merchandise total. Cancellation quantities are shown separately; do not describe the original $60 header as a current refund balance or claim a real $20 refund. For order 400508, the prepared merchandise amount is 13 × $39 = **$507**. Its stock was already reserved; do not add another thirteen Arc Mice to the bag.

## 6. Enter the warehouse and explain three versus two — about 45 seconds

**Click:** global **Warehouse** navigation, then sign in as staff@demo.test. Wait for the loading panel to finish.

**Show:** the **3 warehouses in the network** banner, **You are assigned to 2 warehouses**, and **Your assigned warehouses** selector.

**Say:**

> “We have three warehouses in the retailer's network. This particular employee is assigned to East and Central, so their operational selector exposes those two. Managers can oversee all three, including West. These permissions are enforced by the server, not just by hiding a menu option.”
>
> “The cards show pending work loaded for the selected warehouse, not the total number of historical orders. The tabs separate customer orders, shipments, returns, transfers, supplier purchases and the stock history.”

**Loading cue:** while the named loading panel is visible, explain the role boundary or the workflow. Wait for completion before clicking the next action. Use **Load queue**, not a browser reload, to refresh.

## 7. Pick, pack, dispatch and simulate delivery — about 90 seconds

**Click:**

1. Select the warehouse recorded for NEW_ORDER_ID, normally **Local East**.
2. Enter NEW_ORDER_ID in **Order ID (optional)**, then **Load queue**.
3. Open **Orders**. Locate the matching order and click **Pick and pack**. Wait for completion.
4. Open **Shipments**. Locate the matching order/shipment. It is now **packed**.
5. Click **Dispatch shipment**. Wait for it to become **shipped**, with a simulated tracking reference/ETA.
6. Click **Simulate in transit**, wait, then **Simulate delivery**.
7. The delivered shipment leaves the active shipment queue. This is expected: delivered shipments are visible in the customer's order history, not the active work list.

**Say:**

> “Picking and packing identifies the reserved contents of a shipment. Packing does not yet remove physical stock from the building. Dispatch rechecks the reservation and lot eligibility, then reduces physical stock and its reservation together, with matching ledger entries.”
>
> “The remaining mouse and cable now ship; the canceled mouse is excluded. Retrying an already completed dispatch cannot deduct stock again. These next buttons advance simulated carrier events so we can demonstrate transit and delivery without waiting several real days.”

**Things that can look surprising but are correct:**

- An order can remain under **Orders** while its quantities are packed, because the card counts unshipped orders, not only unpacked orders. Use **Shipments** for dispatch.
- The warehouse-filtered order row shows the warehouse's allocated quantities, not necessarily the full customer order when it is split.
- If you intentionally choose a split order for this phase, repeat packing/dispatch/delivery for **each allocated warehouse**. Delivering only the East part does not complete Central's part. The recommended new basket avoids that delay.

## 8. Return to Shop: tracking, ownership and a customer return — about 90 seconds

**Click:**

1. Use global **Shop** navigation. Sign back in as customer@demo.test.
2. Open **My orders**, then NEW_ORDER_ID. It should be near the top.
3. Show the shipment's packed → shipped → in transit → delivered timeline, tracking reference and actual delivery time. If needed, scroll to **Refresh order & tracking** at the bottom.
4. Point out that the shipped/delivered quantities no longer offer cancellation.
5. On the delivered **Wireless Mouse** line, click **Return delivered units (…)**.
6. Set **Return quantity = 1**, choose **changed mind**, then **Submit return request**. Record the new **RMA** reference and RETURN_ORDER_ID = NEW_ORDER_ID.
7. Briefly open **Order updates** to show shipment events and the return status together. It is an in-app activity inbox; it does not send email/SMS.

**Say:**

> “Customers can see their own order history and shipment events. Ownership is checked by the API, so changing an order ID does not grant access to another customer's order. After dispatch, those units can no longer be canceled.”
>
> “For delivered items, the application allows eligible remaining quantities to be requested for return within forty-five days. Previously requested quantities reduce what can be requested again. I am returning one delivered mouse. This creates an RMA; it does not yet restore saleable stock or process a real refund.”

**If the new order is not delivered or its mouse has already been returned:** use prepared delivered order **400518**, which had one Travel Charger and no return at preflight. Request one eligible unit there and record **RETURN_ORDER_ID = 400518**. Always use the actual eligible action shown by the app.

## 9. Warehouse return receipt and inspection — about 90 seconds

**Click:**

1. Return to **Warehouse**, sign back in as staff@demo.test.
2. Select the shipment's original warehouse, normally **Local East**.
3. Enter RETURN_ORDER_ID, click **Load queue**, and open **Returns**.
4. Find the RMA you recorded. Click **Receive return**. Show **Ready for inspection** after the queue refresh.
5. Point to the three inspection outcomes: **restockable**, **damaged**, **quarantine**.
6. Say that the fictional item has passed inspection, then click **restockable**. Its row leaves the pending-return queue.
7. Open **History** and point to recent **return received** and **return restocked** events and their quantity deltas.

**Say:**

> “A customer return request and physical receipt are different events. Receipt adds the item back to physical stock but also puts it into unavailable stock, so another customer cannot immediately buy an unchecked return.”
>
> “Inspection determines the disposition. In this example it passes inspection, so we mark it restockable. Eligible stock becomes saleable only at this step. Damaged or quarantined returned units remain unavailable. The history records the stock changes; a repeat receipt or inspection does not add the same unit twice.”

Warehouse inspection's **quarantine** outcome holds the returned units. A manager's broader **lot quarantine** is a separate action affecting a lot's eligibility; your teammate covers that distinction if demonstrating quality management.

**Prepared fallbacks:** order **400519** already has a return awaiting receipt in East; order **400520** has one received cable awaiting inspection in East; order **400521** has a return awaiting receipt in Central. Their exact RMA references are in the backup table below. Do not submit another request just to receive an RMA that already exists.

## 10. Warehouse transfers — about 60 seconds

**First clear Order ID (optional), then click Load queue.** The filter applies to orders, shipments and returns. Transfers and supplier purchases remain warehouse-wide. Use Local East for the following examples.

**Click:**

1. Open **Transfers**.
2. Show **Transfer #502: Local East → Local Central**, approved for four units. If still approved, click **Dispatch transfer**.
3. Show **Transfer #503: Local Central → Local East**, already in transit with three units outstanding at preflight.
4. Under #503, enter **Received units = 1**, then **Record receipt**. It remains partially received, with two units outstanding after the first such receipt.
5. If rehearsed quantities have changed, use the displayed remaining quantity; receive only an allowed amount. Do not complete the whole transfer if you want your friend to show its in-transit remainder.

**Say:**

> “Transfers are different from customer shipments: they move stock between our own warehouses. A manager approves the movement. Source dispatch removes the goods from the source, and only actual receipt adds them to the destination. We do not count goods on the road as physically available at both sites.”
>
> “This receipt is deliberately partial. Only one arrived unit is recorded, while the rest remains outstanding. The system prevents over-receipt and makes retries safe.”

Optional extra: after dispatching #502, switch to **Local Central**, load its queue and receive part of that transfer. This is not necessary if you have already shown #503's destination receipt.

## 11. Supplier receiving and stock history — about 60 seconds

**Click:**

1. Select **Local East**, ensure Order ID is empty, then **Load queue** and **Purchases**.
2. Find **PO #66 — east partial charger receipt**. At preflight, **4 of 10** Travel Chargers had been received.
3. Enter **Units received = 2** and keep its existing supplier batch code. Click **Record supplier receipt**.
4. Point to **6/10 received** after this first additional receipt; the PO remains partially received, with four still outstanding.
5. Open **History**, showing **purchase received** and the physical-stock increase. Point to lot references and positive/negative deltas.

**Say:**

> “If stock needs to come from a supplier, a manager creates the purchase order and warehouse staff record what physically arrives. Here we receive two more chargers against a partly received order. The remaining quantity stays open.”
>
> “Receiving updates the purchase counter, inventory, stock ledger and audit together. It cannot exceed the ordered quantity. An existing product line retains its supplier batch, and expired or held batches remain unavailable. This history connects the customer's order to the physical lot and the stock changes.”

For a **new batch** fallback, PO **64** has twenty Wireless Mice pending in East. Receive two units with a unique fictional batch code, such as `PROF-DEMO-20261210-A`; leave expiry blank for this fictional non-expiring batch. If a batch is already attached, keep the supplied code rather than inventing another batch for that line. PO **65** is a pending Central cable order. Choose one supplier example, not all three.

## 12. Close your part and hand off — 30 seconds

**Say:**

> “We have followed a customer order through reservation, eligible cancellation, physical fulfillment, tracking and a return, and shown warehouse transfers and supplier receiving. Each step updates the same stock model with traceable movements and role-specific permissions.”
>
> “I will hand over to [teammate's name], who will show the full three-warehouse network, current risk checks, manager decisions and the Gemini operations briefing. The manager's actions use the same stock and events you have just seen.”

Your teammate should refresh current operations/run the risk check after these mutations. Gemini is in **Manager → Overview → Operations briefing → Generate briefing**, and its real API/UI integration was verified. It summarizes aggregate workload; it does not allocate customer stock, approve transfers or inspect returns. Complementary product suggestions in Shop are category-based, not Gemini recommendations.

## 13. One-minute technical explanation, if the professor asks

> “The front end uses React and TypeScript, the API uses Node, Express and TypeScript, and PostgreSQL on Azure is the source of truth. The app is deployed on Render. The database contains more than a million order-item rows and retains the historical dataset as well as today's clearly labeled demo transactions.”
>
> “Available stock is physical on-hand minus reserved minus unavailable. Transactions, row locks, guarded updates and database constraints protect that balance. Stock changes and their ledger entries commit together. Idempotency keys protect repeated requests, and permissions and ownership are enforced on the API. Our current isolated suite passed 72 checks and both complete browser journeys; the normal clickthrough does not replace concurrency tests.”

Do not claim actual carrier integration, payment/refund processing, measured cost savings, forecast accuracy, global allocation optimality, or that the prepared transactions represent real sales.

## 14. Quick reference for your notebook

| Example | Prepared identifier | What to show |
| --- | --- | --- |
| New live checkout | Write down NEW_ORDER_ID | Two mice + one cable; cancel one mouse, then fulfill and return one delivered mouse |
| Genuine split | **400508** | Thirteen Arc Mice; East 12 + Central 1; reserved, not yet shipped at preflight |
| Ready to pick | **400509** | Two mice reserved at East |
| Already packed | **400513** | East packed shipment **571538** |
| Already in transit | **400516** | East charger shipment **571541** |
| Delivered, clean return fallback | **400518** | One delivered charger, no return at preflight |
| Return awaiting receipt — East | **400519** | RMA starts `RMA-6b94aebb`; one mouse requested |
| Return awaiting inspection — East | **400520** | RMA starts `RMA-c7def2c1`; one cable received |
| Return awaiting receipt — Central | **400521** | RMA starts `RMA-ba54d651` |
| Existing partial cancellation | **400522** | Three mice ordered, one canceled; two still reserved at East |
| West proof | **400512** | Manager-accessible West order; staff cannot operate West |
| Outgoing transfer — East | **502** | East → Central; four units approved at preflight |
| Incoming transfer — East | **503** | Central → East; three units in transit; receive one for partial receipt |
| Partial supplier receipt — East | **PO 66** | Ten chargers ordered, four received; receive two more |
| New supplier receipt fallback — East | **PO 64** | Twenty mice pending; new batch required on its first receipt |
| Supplier order — Central | **PO 65** | Twenty cables pending |

The records are live, so use the state shown now if a rehearsal or another teammate has already processed an example. Do not hardcode a new order ID in your speech or recreate a return that already exists.

## 15. Questions you should be ready for

**“Why only two warehouses in the employee selector?”** Three exist. The employee is assigned to two; managers can access all three. Point to the network/access banner and the three rows in product availability.

**“Does adding to the bag reserve stock?”** No. Reservation happens atomically on successful order placement. Availability on a browsing page can change before checkout.

**“What stops overselling?”** PostgreSQL transactions, balance row locks/conditional updates and stock constraints. The isolated competing-buyers test checked ten requests against five units; only five succeeded.

**“What if one product in a multi-item order is short?”** The entire reservation transaction fails; earlier lines are rolled back. There is no partly reserved accepted order from that request.

**“Why split an order?”** The policy first tries one eligible warehouse for all required lines. If unavailable, it allocates eligible stock across warehouses and keeps the lot/warehouse identities for separate shipments.

**“Do you always find the cheapest route?”** No. This is an explicit regional planning model and a deterministic allocation heuristic, not a measured globally optimal carrier-cost solver.

**“Why can a delivered order not be canceled?”** Cancellation releases only currently unshipped reserved quantities. Delivered goods use the return workflow instead.

**“When does a return become available again?”** After physical receipt and an eligible restockable inspection. Receipt alone adds physical and unavailable stock together.

**“Can return requests exceed what shipped?”** They are linked to owned delivered shipment items and limited by delivery window and remaining eligible quantity, including previous requests.

**“What happens if a dispatch or receipt is retried?”** The operation's status/idempotency protections prevent applying the stock effect twice. A changed payload under the same key conflicts where payload-bound idempotency is used.

**“Can a customer see another customer's order?”** The API enforces ownership and does not disclose another customer's order through an ID change.

**“Where is the AI?”** In your friend's manager briefing. Real Gemini responses are labeled AI-generated interpretation. The inventory and fulfillment decisions still follow the transaction-protected application rules.

**“Why so much historical data?”** It supports meaningful demand/quality analysis and scale/query checks. The prepared current workload is appended to that history; old records were not shifted to fake today's activity.

**“Are the images and commercial integrations real?”** Images illustrate fictional product families; payments, shipping costs/ETAs and carrier updates are simulated. No real supplier message or refund is sent.

## 16. If something takes too long or a record has already been processed

| Situation | Recovery |
| --- | --- |
| Warehouse is loading | Let the named loading panel finish. Explain role scoping or packing versus dispatch. Click Load queue once if it reports an error. |
| Need another portal in the same window | Use the global Shop/Warehouse link and sign into the relevant demo role again. |
| Sign-in expired | Sign back in. Before placing another order after an uncertain result, check My orders for the original request. |
| New order not found in Warehouse | Use its recorded fulfillment warehouse, exact Order ID, Load queue, and Orders/Shipments. A split order needs each source warehouse. |
| No matching return row | Use the recorded RETURN_ORDER_ID, original shipment warehouse, Load queue and Returns; match the RMA. Clear a stale filter before using a prepared fallback. |
| Delivered shipment disappears from active queue | Expected. Verify it in Customer → My orders → order detail. |
| Return row disappears after inspection | Expected. It is no longer pending; inspect History for the movement. |
| Transfer or PO has fewer remaining units | It was partly processed. Use the current permitted remaining quantity or another prepared example. |
| A screenshot is needed | Use `docs/final/screenshots/`: current warehouse access, loading previews, supplier receiving, delivered/return and product comparison examples. Clearly call it a saved demonstration, not a live action. |
| Campus Wi-Fi/service fails | Use the saved screenshots and narrate the expected transitions. Do not repeatedly create orders or manually alter inventory to force the presentation. |

## 17. Shorter route if you have only 6–8 minutes

1. **45 seconds:** catalog search, filters and detail; point to all three warehouses. Mention comparison and related products rather than doing every click.
2. **75 seconds:** place one new two-product order, note ID, explain atomic reservation and single-warehouse preference. Show prepared split order 400508 and partial-cancellation order 400522 instead of creating extra transactions.
3. **90 seconds:** staff scope banner, order filter, pack → dispatch → simulated delivery.
4. **60 seconds:** return to Shop, show tracking and request one eligible return.
5. **75 seconds:** Warehouse receives and inspects that return; point to transfers, supplier receiving and history, using one prepared partial receipt if time permits.
6. **15 seconds:** hand off to the manager presenter and mention the Gemini briefing there.

If time is cut unexpectedly, prioritize **three-versus-two access clarity, atomic reservation, actual split fulfillment, cancellation versus return, packing versus dispatch, and inspection before restocking**. Transfers and supplier receipts are the next operational scope to show. Keep the detailed full guide for questions.
