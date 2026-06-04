# Merchandise is a per-Job installed-equipment record, not an inventory system

Merchandise is a record of the physical equipment installed on a Job
(description, quantity, optionally serial number). When recording merchandise, the
PM allocates the Job's Estimate material lines, and may add off-Estimate items by
hand for substitutions or truck-stock extras. This preserves an
ordered-vs-installed link for reconciliation.

## Considered and rejected

- **A full inventory-management system** (stock-on-hand, reorder points,
  shrinkage, locations) — out of scope. Robust is an installer, not a
  distributor; nothing in the brief requires warehouse stock control.
- **A fresh hand-typed merchandise list with no link to the Estimate** — rejected
  because ordered-vs-installed quantities would silently diverge with no way to
  reconcile.
