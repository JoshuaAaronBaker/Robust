# PRD: Robust Order Management

> Synthesized from `CONTEXT.md`, `docs/adr/0001–0014`, and `docs/workflow.md`.
> Uses the project glossary vocabulary throughout. To be published as a GitLab
> issue with the `ready-for-agent` label once `glab` is authenticated.

## Problem Statement

Robust, an A/V installation company, runs the full lifecycle of customer jobs —
from engineering proposal through installation to payment collection — across
spreadsheets and the legacy **RAVE** system. The process is manual and fragmented:

- Estimates and client quotes are rebuilt by hand, and pricing lives in
  spreadsheets where the internal cost basis and the client-facing numbers drift
  apart.
- Purchase Orders are created in a separate system (RAVE), so what was ordered,
  what was installed, and what was quoted are never reconciled in one place.
- There's no single board showing where every job stands, and no enforcement of
  the real process gates (e.g. management approval before a quote goes to a
  client; a deposit before work starts).
- Approvals, hand-offs, and client/staff notifications happen ad hoc.
- Billing status and the accounting classifications the business needs (billable
  vs non-billable, and capital vs expense) are hard to see.

There is no system of record for a Job's lifecycle, and no way to know — at a
glance — what is blocked, on whom, and why.

## Solution

A single web application that manages the entire **Job** lifecycle and **replaces
RAVE and the spreadsheets**. Each Job is its own ticket, invoiced separately
(ADR 0014). From the user's perspective it:

- Captures each incoming **Job** (a ticket), classified by **Client Category** at
  intake.
- Builds an internal **Estimate** (cost basis) from a maintained **Catalog**, then
  derives a client-facing **Proposal** (marked-up materials + labor + optional
  discount) — both rendered as branded PDFs from the same entered data.
- Enforces the process: management **approval** before the Proposal is sent, the
  client's **signature** as the approval gate, and a **Deposit** before a Project
  Manager is assigned (for billable Jobs).
- Generates **Purchase Orders** for vendors after approval, split one-per-Vendor,
  with their own Pending → Approved → Cancelled lifecycle, printable and emailable.
- Runs each Job through a fixed, **date-stamped workflow** shown on a Kanban board,
  records **Merchandise** installed per Job, and tracks **GM Collections**
  (deposit + balance **Invoices**, payment status).
- Notifies the right staff **in-app and by email**, and emails Clients (who have no
  login).
- Gives Admins configurable dropdowns/types/categories and the accounting reports
  (Billables / Non-billables; CIP / CapEx / OpEx — provisional).

## User Stories

**Intake & classification**

1. As an Admin, I want to record an incoming Job with the client's contact
   details (name, department, phone, email, notes), so that new work is captured
   in one place.
2. As an Admin, I want to assign a **Client Category** at intake, so that the Job
   is correctly marked billable or non-billable from the start.
3. As an Admin, I want each Job tracked as its own **ticket** (one job per ticket),
   so that a Client's separate jobs are invoiced independently (ADR 0014).
4. As an Admin, I want each Job to carry a **Project Type** (technical) and an
   optional **Production Type** (event), so that a job like "a PA install for the
   Easter service" is classified on both axes.
5. As an Admin, I want to select a responsible **VP** and **Project Manager** at
   intake, so that ownership is clear early.

**Estimate (internal cost basis)**

6. As a PM/Estimator, I want to build an Estimate by picking materials from the
   **Catalog** (description, model #, wholesale cost, vendor), so that I don't
   re-type known products.
7. As a PM/Estimator, I want to add off-Catalog items inline, so that new products
   can be quoted, and optionally save them back to the Catalog.
8. As a PM/Estimator, I want to seed an Estimate from an **Estimate Template** tied
   to a Project/Production Type, so that common jobs aren't rebuilt from scratch.
9. As a PM/Estimator, I want the Estimate to record per-item cost and model number,
   so that it serves as the single source of material line items.

**Proposal (client-facing)**

10. As a PM/Estimator, I want the Proposal's materials to be **seeded from the
    Estimate**, so that the two documents can't disagree on what the job needs.
11. As a PM/Estimator, I want to set the **client price** per line manually (with
    the markup % shown as a derived value), so that I price by judgment rather than
    a fixed formula.
12. As a PM/Estimator, I want to add **Labor** lines that appear only on the
    Proposal, so that labor is quoted without polluting the vendor-facing costs.
13. As a PM/Estimator, I want to enter a **discount** on the Proposal at creation
    time, prompted when the Client is flagged returning, so that loyalty pricing is
    a deliberate, per-Proposal choice.
14. As a PM/Estimator, I want to generate a branded **Proposal PDF** from the
    entered data, so that the client receives a professional document.

**Approval & client response**

15. As an Approver, I want to review and approve an Estimate before it becomes a
    client Proposal, so that nothing goes out unvetted.
16. As a PM/Admin, I want to send the Proposal to the Client and record that it was
    sent, so that the hand-off is tracked.
17. As a Client (by email), I want to sign and return the Proposal, so that I can
    approve the work.
18. As a PM/Admin, I want to upload the Client's signed Proposal and record their
    response (accepted / has questions / awaiting), so that approval is the gate
    that releases the Job into its work phase.

**Payments & collections**

19. As a GM, I want a **Deposit** amount set per Job, so that larger material
    costs are covered before work begins.
20. As the system, I want to block Project Manager authorization until the Deposit
    is recorded as paid (billable Jobs), so that work never starts unfunded.
21. As a GM, I want to generate a **Deposit Invoice** and a **Balance Invoice**
    derived from the approved Proposal, so that clients are billed without
    re-keying amounts.
22. As a GM, I want to track **pending vs received** payments and the outstanding
    balance per Job, so that I know who owes what.
23. As a GM, I want non-billable (internal) Jobs to skip deposit and invoicing
    entirely, so that internal work isn't billed.

**Purchase Orders (replacing RAVE)**

24. As a PM with Finance capability, I want to generate **Purchase Orders** from the
    approved Estimate, split **one per Vendor**, so that each merchant gets the PO
    they need to fulfill.
25. As a Finance user, I want a PO to move through **Pending → Approved**, with the
    ability to **Cancel**, so that PO status is controlled.
26. As a Finance user, I want to **print** a PO as a branded PDF and **forward it by
    email** to a vendor or colleague, so that orders can be placed.
27. As a Finance user, I want to **edit** a PO, create one from a **PO Template**, or
    **import** PO lines from CSV, so that PO creation is fast.
28. As a Finance user, I want each PO line to remember the Estimate line it came
    from, so that ordered-vs-quoted can be reconciled.

**Per-Job workflow & installation**

29. As a PM, I want each Job to move through a fixed sequence of **Stages**, each
    **date-stamped** when updated, so that progress is auditable.
30. As a PM, I want a **Kanban board of Jobs by Stage**, so that I can see the whole
    pipeline at a glance.
31. As a PM, I want to **assign team members** to a Job, so that the crew is set.
32. As a PM, I want to record **Merchandise** installed on a Job by allocating the
    Job's Estimate material lines (and adding off-Estimate items), so that we know
    what physically went in and can reconcile against what was ordered.
33. As a PM, I want to mark a Stage **N/A** when a particular Job doesn't need it, so
    that the shared workflow flexes per job without separate pipelines.
34. As a PM, I want to record install scheduling, pre-assembly, progress, and
    completion against the standard dropdown options, so that the process is
    consistent.
35. As an Employee/Technician, I want a **read-only view of the Jobs I'm assigned
    to**, so that I can see my tasks without changing anything.

**Notifications**

36. As a staff User, I want **in-app notifications** when a workflow stage involves
    me (assigned, asked to approve, etc.), so that I act promptly.
37. As a staff User, I want notifications **mirrored by email**, so that I'm reached
    when not in the app.
38. As a Client, I want **email** updates (proposal ready, progress, completion), so
    that I'm kept informed — without needing a login.

**Reporting & administration**

39. As an Admin, I want **Billables / Non-billables** reports rolled up by Client
    Category, so that I can see billable revenue vs internal work.
40. As an Admin, I want **pending / received payment** reporting, so that collections
    status is visible.
41. As an Admin, I want costs classified as **CIP / CapEx / OpEx** _(provisional)_,
    so that internal work is booked correctly — pending finance sign-off.
42. As an Admin, I want to manage **Users**, their **Role**, and **Capability** flags
    (Approver, Finance), so that access reflects the org.
43. As an Admin, I want to manage the configurable **dropdown options, Project/
    Production Types, Client Categories, Catalog, and Templates**, so that the
    company can offer new services without a developer.

**Access & auth**

44. As a User, I want to log in with email and password, so that access is
    controlled.
45. As an Admin, I want to provision and deactivate Users, so that staff turnover is
    handled and access can be revoked immediately.
46. As the system, I want authority over a specific Job to come from
    **assignment** (the assigned PM owns their Job; an Employee sees only Jobs
    they're on), not role alone, so that access is scoped correctly.

## Implementation Decisions

- **Single aggregate — the Job (ADR 0014).** The **Job** is the one ticket: it
  carries the Client, Category, contact, VP/PM, and accounting class, and runs one
  lifecycle (intake → estimate → proposal → approval → deposit → work →
  collections). A Client may have many independent Jobs, each invoiced separately;
  there is no Order aggregate. The Kanban board operates on Jobs.
- **Document model (ADR 0001).** One **Estimate** (internal cost basis) and one
  **Proposal** (client-facing) per Job share a single line-item set; the Proposal
  is seeded from the Estimate. Material lines carry a wholesale cost and a manually
  set client price (markup % is derived, never stored). Labor lines exist only on
  the Proposal. A per-Proposal discount is entered at creation, prompted by a
  returning-customer flag on the Client.
- **Purchase Orders (ADR 0001/0004).** Generated post-approval by splitting the
  Estimate's material lines **per Vendor** (Job → many POs). Each PO has a status
  (Pending → Approved → Cancelled), can be printed/emailed, created from a template
  or CSV import, and edited; lines link back to their source Estimate line. This app
  is the system of record — **RAVE is replaced, not integrated.**
- **Billable fork (ADR 0005).** Client Category carries a billable flag. Billable
  Jobs run deposit → invoice → collections; non-billable Jobs skip client
  billing and route costs to the accounting reports.
- **Workflow (ADR 0002).** ~26 fixed Stages defined in code, identical across types,
  each date-stamped; dropdown **option values** are admin-configurable; stages can
  be marked N/A. No admin-editable workflow engine.
- **Access control (ADR 0006).** Four Roles (Admin, General Manager, Project
  Manager, Employee) + cross-cutting Capability flags (Approver, Finance) +
  assignment-based authority on individual Jobs.
- **Auth (ADR 0007).** Auth.js (NextAuth v5) Credentials provider with database
  sessions; SSO-ready. Authorization (Role/Capability/Assignment) is enforced in
  our own layer, not the auth provider.
- **Stack (ADR 0008/0009/0010).** Next.js App Router with Route Handlers + Server
  Actions (no separate Express); Drizzle ORM over Postgres; branded PDFs via
  `@react-pdf/renderer` rendered from stored data; host-agnostic Docker deployment.
- **Notifications (ADR 0011).** In-app inbox for staff Users + email; Clients are
  email-only (no portal). Email via configurable SMTP.
- **Invoices (ADR 0012).** The app generates branded Deposit and Balance Invoices
  derived from the Proposal; billable Jobs only.
- **Extensibility (ADR 0013).** Growth is configuration-only — new types,
  categories, catalog items, templates, dropdown values. No custom-field mechanism
  and no stage editing.
- **Schema.** Implemented in Drizzle: 29 tables covering users/access,
  clients/vendors, configurable lists, catalog/templates, the Job aggregate,
  estimate/proposal/shared line items, per-vendor POs, merchandise,
  payments/invoices, workflow stage tracking, and notifications. Money is exact
  decimal; the markup % is derived, not stored.

## Testing Decisions

A good test asserts **external behavior** — given inputs, the observable outputs
and persisted state via the app's public surface — never implementation details.
Three seams (greenfield; these are newly established):

- **Primary — server boundary (integration).** Test Server Actions and Route
  Handlers against a **real, disposable Postgres** (the schema applied via
  migrations, reset between tests). The domain logic is data-centric, so mocking the
  database would verify nothing. Covers: the billable/non-billable fork, the deposit
  gate before PM assignment, Estimate→Proposal seeding, per-Vendor PO split, PO
  status transitions, Invoice generation, workflow stage date-stamping/N/A, and
  access control (Role + Capability + Assignment).
- **Secondary — pure domain calculations (unit).** Test deterministic logic in
  isolation with no DB: line totals, derived markup %, discount application (percent
  vs amount), Proposal totals, PO grouping-by-Vendor, the billable routing decision,
  and the deposit-gate predicate.
- **Tertiary — end-to-end smoke (thin).** A Playwright pass over one or two critical
  happy paths (intake → Proposal PDF → approval → deposit → Job → completion →
  Balance Invoice). Deliberately minimal.

Tooling: Vitest for the primary and secondary seams; Playwright for the tertiary.
No prior art exists yet — these tests establish the patterns the rest of the build
will follow.

## Out of Scope

- A **configurable workflow engine** (admins adding/removing/reordering Stages) —
  ADR 0002.
- A **warehouse inventory-management system** (stock levels, reorder points,
  shrinkage) — Merchandise is a per-Job record only — ADR 0003.
- A **client portal** — Clients have no login; all client contact is outbound email
  — ADR 0011.
- An **admin-defined custom-field mechanism** — extensibility is configuration-only
  — ADR 0013.
- **RAVE integration** of any kind — RAVE is being replaced — ADR 0004.
- **Managed auth SaaS** and **external accounting software as the system of record**
  for invoices — ADR 0007/0012.

## Further Notes

- **CIP / CapEx / OpEx is provisional** (ADR 0005), pending Robust's accountant.
  Do not harden it into schema or logic until confirmed; it is present as a nullable
  classification only.
- **SSO (Azure AD/OIDC)** is anticipated later; the auth foundation is structured to
  add it without a rewrite (ADR 0007).
- The **Credentials provider + database sessions** combination needs a custom Auth.js
  session callback (a known gotcha) — an implementation detail, not a schema one.
- The five **triage labels** must be created in the GitLab project before
  `triage`/`to-issues` can apply them.
