# Speaker notes (about 2 minutes)

**0:00 – Problem.** "Picture a small shop with three warehouses. Warehouse B has two days of mice left. Warehouse A has sixty days. Both spreadsheets look fine. No one sees the problem until B runs out." *(Say: these numbers are made up.)*

**0:25 – Find and explain.** *Show 03-transfer-decision.png.* "We flag B because it is under eight days. You can see why: the rule, the dates, and how many orders we counted."

**0:45 – Act.** "B could use 84 units. A can spare 60 and still keep 30 days of stock. So we suggest at most 60. The manager decides. When they click approve, we check the stock again, because it may have just sold."

**1:10 – Second story.** *Show 05-lot-investigation.png.* "Lot B17 has 15 percent defect returns. Its other lots have 2 percent. That is a reason to look, not proof. The manager can quarantine it. Sales stop, shipping stops, and existing orders keep their place."

**1:35 – Compared with others.** "Zoho, Cin7 and Odoo already handle reordering and transfers, and they do far more than us. We focus on one thing: a clear path from risk to evidence to decision to record, for a shop with three warehouses."

**1:50 – Ask.** "Try it. Tell us which alert you would trust. Help us test it with real managers."

## Likely questions
- **Can it predict stockouts?** No. Days of stock is a simple guide.
- **Why not approve automatically?** A person should own the decision. Demand data can be wrong.
- **What if two managers approve together?** Only one approval goes through per alert, and stock is checked in the database.
- **What about orders that hold a quarantined lot?** They stay reserved, shipping is blocked, and they appear on a list that needs other stock.
