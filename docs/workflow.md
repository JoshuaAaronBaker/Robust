# Workflow Reference

The canonical stage list, formalized from Robust's process spreadsheet and
reconciled with the ADRs. Every stage runs on a single **Job** (a ticket — there
is no Order aggregate; ADR 0014) and is **date-stamped** when updated (ADR 0002).
Each stage's dropdown shows either an **admin-configurable option list** or a
**User-picker** (selects real Users — ADR 0006).

Legend: **[config]** = admin-editable option list · **[users]** = User-picker ·
**[gate]** = blocks progress until a condition is met.

---

## Phase 1 — Intake & Estimate

The spreadsheet's "Internal Steps" band. Creates the Job and builds its Estimate.

| # | Stage | What happens | Dropdown / input | Acts |
|---|---|---|---|---|
| 1 | Incoming Job | Intake: create the Job; capture contact (name, department, phone, email, notes) | free fields | Admin/PM |
| 2 | Select Category | Assign the Client Category (sets billable vs non-billable — ADR 0005) | **[config]** LLUH Billable, LLUH non-Billable, LLBN, Internal, New Clients | Admin |
| 3 | Select VP | Notify the responsible VP | **[users]** | Admin |
| 4 | Select P.M. | Designate the Project Manager | **[users]** | Admin |
| 5 | Project Assessment | Site survey work | **[config]** Schedule survey, Site walk, Pictures of room, Room measurements, Floor plan, rough IT design, rough AV design | PM |
| 6 | Develop Estimate Worksheet | Build the **Estimate** line items from the Catalog (item, cost, model #, vendor); add off-catalog items | Catalog picker + **[config]** (shipping, recycling fees, to be purchased…) | PM/Estimator |
| 7 | Production Proposal Template | Set the optional **Production Type**; optionally seed from its Estimate Template | **[config]** Production, Live Streaming, Chapel, WOR, Easter, Christmas | PM/Estimator |
| 8 | Engineering Proposal Template | Set the **Project Type**; optionally seed from its Estimate Template | **[config]** MATV, PA, Conference Room, Digital Signage | PM/Estimator |
| 9 | Management Review & Approval **[gate]** | Approver reviews and approves the Estimate before it becomes a client Proposal | **[users]** (Approver capability) | Approver |
| 10 | Convert Estimate to Proposal | Generate the client-facing **Proposal** (markup, labor, discount) | **[users]** approver sign-off | Approver |
| 11 | Combine Estimate with Proposal | Assemble final package; internal notification | **[config]** recipients | PM/Admin |
| 13 | Forward | Send the Proposal to recipients | **[config]** recipients (incl. Client) | PM/Admin |

## Phase 2 — Client Action

The spreadsheet's "Client Action" band. The Client approves the Proposal.

| # | Stage | What happens | Dropdown / input | Acts |
|---|---|---|---|---|
| 14 | Notify Client | Client signs & returns the Proposal (electronic approval) | — | → Client (email) |
| 15 | Receive From Client | Upload the Client's signed Proposal | file upload | PM/Admin |
| 16 | Record Client Response | Capture the client's decision *(renamed from "Notify RAVE" — ADR 0004)* | **[config]** Accepted/signed, Has questions, Awaiting response | PM/Admin |

> **Note (stage 16):** the spreadsheet's original options referenced a client
> "P.O." This is legacy language — the **signed Proposal is the approval**; there
> is no separate client PO. Options reframed accordingly.

### Deposit gate **[gate]**

For **billable** Jobs: a **Deposit** must be recorded as paid before a PM can be
authorized (stage 17). Non-billable Jobs skip this (ADR 0005). *(No spreadsheet
column — this is the payment gate from ADR 0001/0005.)*

## Phase 3 — Work & Installation

The spreadsheet's "Project Manager Initiate and Complete Projects" band. The
Kanban board shows **Jobs** moving through these stages.

| # | Stage | What happens | Dropdown / input | Acts |
|---|---|---|---|---|
| 17 | Authorizing Project Manager | Confirm PM; Job approved & started | **[config]** Acknowledge approval, Notes for start date | PM |
| 18 | Initiate Project | Status update to client re: materials/lead time | **[config]** Material ordered, Allow 2–4 weeks, Items on back order | PM |
| 19 | Generate Purchase Order(s) | Split the approved Estimate by **Vendor** into one or more POs *(renamed from "RAVE P.O." — ADR 0004)* | derived from Estimate (qty, description, price, vendor) | PM (Finance capability) |
| 20 | Assign Team Members | Build the install team | **[users]** | PM |
| 21 | Record Received Merchandise | Allocate Estimate items to this Job (ADR 0003) | item allocation | PM |
| 22 | Schedule Install & Pre-assemble | In-shop assembly/testing; prep for site | **[config]** In-shop assembly, In-shop testing, Prepare to install on site | PM |
| 23 | Notify Client of Progress | Schedule with client/team | **[config]** Schedule date with client, Schedule team, Preplan with team | PM |
| 24 | Conduct Installation | On-site install | **[config]** Prepare tools, Prepare merchandise, Preplan with team | PM/Team |
| 25 | Completion | Wrap-up with client | **[config]** Notify client, Schedule walk-through, Provide training | PM |
| 26 | Completed Job | Final sign-off & documents | **[config]** Survey, Walk-through, Client satisfaction survey, Collect client signature | PM |

## Phase 4 — Collections

Once the Job reaches **Completed**, it becomes ready to invoice. Billable Jobs
only — non-billable Jobs skip this entirely (ADR 0005). Each Job is invoiced
**separately** (ADR 0014).

### GM Collections (General Manager)

| Stage | What happens | Acts |
|---|---|---|
| Invoicing | Generate the **Balance Invoice** (Deposit Invoice issued earlier at the gate); collect all documents | GM |
| Pending Payments | Track outstanding balance | GM |
| Received Payment | Record Payment; close out the Job | GM |

### Admin Reports (Admin only)

Roll-ups, not workflow stages:

- **Billables / Non-billables** — by Client Category (ADR 0005)
- **Pending / Received Payments** — collections status
- **CIP / CapEx / OpEx** — _provisional, pending Robust's accountant (ADR 0005)_

---

## What an Admin can extend without a developer

Per ADR 0002 + 0006, these grow by **configuration**, supporting new services and
company growth out of the box:

- New **Project Types** and **Production Types** (new service offerings)
- New **Client Categories** (and their billable flag)
- New **dropdown option values** within any stage
- New **Catalog** items, **Estimate Templates**, **PO Templates**
- New **Users**, their **Role**, and **Capability** flags

## What still requires a code change (by design — ADR 0002 + 0013)

- Adding, removing, or reordering **workflow stages**
- Adding genuinely **new data fields** to an entity

> **Resolved (ADR 0013):** extensibility is **configuration-only**. "New jobs /
> services" = new admin-configured Project/Production Types and Client Categories;
> "add fields" = new dropdown option values. No admin-defined custom-field
> mechanism and no stage editing are built — growth is absorbed by configuration.
