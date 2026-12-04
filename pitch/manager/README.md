# Manager mockups and flow

Every screen is labeled as illustrative. All names and numbers are made up.

| Screen | What the manager decides |
|---|---|
| [01 Overview](mockups/01-network-overview.png) | Which problem to handle first |
| [02 Action queue](mockups/02-action-queue.png) | Who owns each alert |
| [03 Transfer decision](mockups/03-transfer-decision.png) | Move stock or reject, and how much |
| [04 Transfer approved](mockups/04-transfer-approved.png) | Check that the approval was recorded |
| [05 Lot investigation](mockups/05-lot-investigation.png) | Whether the evidence is strong enough |
| [06 Lot quarantined](mockups/06-lot-quarantined.png) | Which orders need other stock |

**Path:** Overview → Action queue → Transfer decision → Approved → Lot quality → Quarantine.

## From alert to audit
```mermaid
flowchart LR
  A[Risk check finds a problem] --> B[One alert with evidence]
  B --> C[Manager reviews]
  C -->|Reject with reason| X[Dismissed]
  C -->|Approve| D[Check stock again]
  D -->|Stock changed| C
  D -->|Still safe| E[Reserve stock: movement + audit]
  E --> F[Staff ship and receive]
  F --> G[Reassess]
  G -->|Still at risk| C
  G -->|Fixed| H[Resolved]
```

## Quarantine
```mermaid
flowchart LR
  A[High defect-return rate] --> B{Enough units?}
  B -->|No| N[Show: too few units]
  B -->|Yes| C[Manager investigates]
  C --> D[Quarantine lot]
  D --> E[Free units go on hold]
  D --> F[New orders and shipping blocked]
  D --> G[Reserved units stay with their orders]
  G --> H[List orders that need other stock]
```

To see the mockups live, run `npm ci && npm run dev` in `apps/web/src/features/manager`, then open the page with `?mode=mock`.

## Screenshots of the working portal
These use the real API and a local database. The data is still made up.
[Overview](live/01-overview.png) · [Transfer approved](live/02-transfer-approved.png) · [Lot quarantined](live/03-lot-quarantined.png) · [Audit trail](live/04-audit-trail.png)
