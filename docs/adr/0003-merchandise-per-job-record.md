# Merchandise is a per-Job installed-equipment record, not an inventory system

Merchandise is a per-Job record of the physical equipment installed on a Job
(description, quantity, optionally serial number). When recording merchandise,
the PM allocates the Order's already-ordered PO material lines to the specific
Job they belong to, and may add off-PO items by hand for substitutions or
truck-stock extras. This preserves an ordered-vs-installed link for
reconciliation.

## Considered and rejected

- **A full inventory-management system** (stock-on-hand, reorder points,
  shrinkage, locations) — out of scope. Robust is an installer, not a
  distributor; nothing in the brief requires warehouse stock control.
- **A fresh hand-typed merchandise list with no link to the PO** — rejected
  because ordered-vs-installed quantities would silently diverge with no way to
  reconcile.
