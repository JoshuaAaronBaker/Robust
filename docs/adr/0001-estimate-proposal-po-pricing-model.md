# Estimate, Proposal, and POs share one line-item set; prices are entered manually

An Order has one **Estimate** (the internal cost basis: material lines with
wholesale unit cost, model number, and Vendor). The Estimate is the single source
of material line items, and two things derive from it:

- One **Proposal** (client-facing). Its material lines are seeded from the
  Estimate; the estimator sets the client price on each line manually (markup %
  is *derived* for display, never an input) and adds **Labor lines, which exist
  only on the Proposal**. A per-Proposal **discount** is entered at creation
  time, prompted by a manual returning-customer flag on the Client — nothing is
  stored on the Client and nothing auto-applies. The Client signs the Proposal
  to approve.
- One or more **Purchase Orders** (vendor-facing), generated after approval by
  grouping the Estimate's material lines **by Vendor** — one PO per Vendor. A PO
  shows wholesale cost only, never labor, client prices, or discounts.

## Considered and rejected

- **Two independently-built documents** — rejected because the Estimate and
  Proposal could silently disagree on which materials a Job needs.
- **Computed markup (wholesale × %)** — rejected because Robust prices by
  judgment, not a formula; the % is shown but never the input.
- **A stored default discount per Client** — rejected as stale-prone; a manual
  flag plus per-Proposal entry is simpler and always current.
- **One PO per Order** — rejected because materials span multiple Vendors and
  each merchant needs its own PO to fulfill; POs are split by Vendor.
