# Pitch: from risk to action

**All numbers below are made up for illustration. They are not business results.**

## The problem
A small shop sells online from three warehouses. Warehouse B is about to run out of a wireless mouse. Warehouse A has plenty. Nobody notices, because each place looks fine in its own spreadsheet.

## Story 1: stock in the wrong place
| Warehouse | Available | Sold per day | Days left |
|---|---:|---:|---:|
| A | 120 | 2 | 60 |
| **B** | **12** | **6** | **2** |
| C | 45 | 3 | 15 |

1. **Find it.** B is below 8 days: 5 to restock plus 3 spare.
2. **Explain it.** The alert shows demand by delivery region, the dates and the sample size.
3. **Suggest a fix.** B needs 16 days of stock, counting 2 days in transit: 6 × 16 − 12 = 84 units. A keeps 30 days safe: 120 − 60 = 60 spare. So **at most 60 units** can move.
4. **Approve it.** The manager picks an amount. The system checks stock again, then reserves it.
5. **Follow up.** Staff ship and receive it. The manager reassesses the alert.

60 is a limit from a simple rule. It is not an optimized answer.

## Story 2: a lot that might be bad
| Lot | Delivered | Defect-related returns | Rate |
|---|---:|---:|---:|
| **B17** | 80 | 12 | **15%** |
| Other lots | 400 | 8 | 2% |

1. **Flag it.** The sample is big enough, and the rate is much higher.
2. **Investigate.** The manager sees return reasons, inspection results and who received the lot.
3. **Quarantine.** New sales and shipping stop. Customers who already reserved units keep their place.
4. **Decide later.** A high rate is a reason to look. It is not proof.

## Real tools a retailer could consider

- **Zoho Inventory:** batch-aware warehouse transfers and transfer approvals.
- **Odoo Inventory:** configurable inter-warehouse replenishment and lot traceability.
- **Cin7 Core:** inventory-velocity-based reorder suggestions and proposed transfers.

These capabilities are documented overlaps, not gaps we claim to have invented. Our course focus is an inspectable risk → evidence → decision → safe stock change → audit workflow with tested PostgreSQL safeguards. Official links and research limits are in [comparison.md](comparison.md). Use [the replacement comparison slide](real-tools-slide.pdf) in the existing deck.

## Why use it
Every alert leads to a decision, and every decision leaves a record.

## How we will prove it works
- Two approvals at once cannot reserve the same stock.
- A lot under quarantine cannot be sold or shipped.
- Repeat checks do not create duplicate alerts.
- Low samples do not raise quality alerts.

## What is hard
- Past stockouts hide real demand.
- Quarantine must not break orders that customers already placed.
- Stock can change between seeing a suggestion and approving it.

## Our ask
Try it with us. Tell us which alert you would trust, and which you would ignore. Help us test it with real warehouse managers.
