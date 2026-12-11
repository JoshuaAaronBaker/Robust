# Access control = 4 roles + assignment-based authority + capability flags

Every User has exactly one of four **Roles** (Admin, General Manager, Project
Manager, Employee) setting their coarse access tier. **Authority to act on a
specific Job comes from Assignment**, not Role alone: the assigned PM owns
their Job's workflow; an Employee sees only Jobs they're a Team member on. Two
cross-cutting **Capability** flags layer on top — **Approver** (approve
Estimates/Proposals) and **Finance** (approve Purchase Orders) — held mainly by
management/Admin Users.

ADR 0016 extends assignment-based visibility to the responsible VP and gives
that VP exclusive authority to select the initial PM for the Job. This uses
the existing per-Job VP assignment without adding a Role or capability flag.

The VP, Approver, PM, and Team-member dropdowns in the workflow reference real
Users who log in and act, not free-text names.

## Considered and rejected

- **Four rigid roles alone** — insufficient; the brief itself scopes Employees
  and PMs to *assigned* items, which roles can't express.
- **A full per-action permission matrix / configurable RBAC** — overkill for a
  single client with a known org structure. Capabilities are a bounded middle
  ground.
- **Modeling VP / Approver as extra login roles** — rejected because the same
  people hold several hats; these are capabilities, not tiers.
