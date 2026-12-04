# Manager guide

Open `/manager/`. Fictional demo account: `manager@demo.test`, local password `LocalDemo!2026` (or the team's DEMO_PASSWORD). The manager sees the three-warehouse network; customer and staff accounts are denied manager API access.

1. Run a risk check from Overview. Review delivery-region demand, days of stock, low-stock/imbalance evidence, slow stock and lot return samples. Missing history is shown explicitly; high return rates are evidence to investigate, not defect certainty.
2. Open an alert. Acknowledge it, assign an owner and review its dates, sample and thresholds. Acknowledgment alone does not fix inventory.
3. Review a proposed transfer and approve a quantity within the rechecked surplus/need. The protection check, reservation and alert/audit update commit together. Warehouse staff dispatch and receive it. Reassess after receipt and resolve with a reason; dismissing also requires a reason.
4. Open Lot quality and investigate B17 in the fictional scenario. Review comparable delivery cohorts and failed inspections, enter a reason and confirm evidence review before quarantining.
5. Quarantine blocks new sales and dispatch. Free units go unavailable; undispatched transfers using the lot are canceled safely. Unshipped customer obligations remain recorded. To move them, enter a reason and choose **Reallocate unshipped orders**. It reserves eligible replacement lots and releases the old reservations atomically. If any obligation cannot be covered, nothing is partially moved.
6. Release a cleared lot with a reason. Only units held by quarantine are released; inspected damaged stock stays held. Review audit history for every action.

The synthetic scene demonstrates stock cover A=60 days, B=2 days, C=15 days and a B17 signal of 12 defect-related units/80 versus 8/400 in other lots. These are fictional examples, not measured business claims.

![Network evidence and actions after a risk check](../screenshots/03-manager-overview.png)
