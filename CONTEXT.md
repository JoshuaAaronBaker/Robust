# Order Management

The shared language for a system that tracks the lifecycle of audio/visual
installation **Jobs** from client request through to payment collection.

## Brand

**RAVE** — **R**obust **A**udio **V**isual **E**ngineering — is the company brand
this app is presented under (bright-orange logo, light wordmark, black tagline).
The UI, login, and PDF letterheads carry the RAVE mark; the brand colour is the
RAVE orange. The design system (app shell + shadcn/ui + CSS-variable tokens) is
recorded in ADR 0015.

Note: "RAVE" is **also** the name of the legacy order/PO software this app
replaced (ADR 0004). The brand and the legacy software are distinct — adopting the
RAVE brand does not reopen ADR 0004, which still governs dropping references to
the old *software* in workflow step names.

## Language

**Job**:
The central aggregate — a single unit of installation work for one Client, also
called a **ticket**. One Job per ticket: it has its own Estimate, Proposal,
Purchase Orders, Deposit, Invoices, Merchandise, and Workflow, and is **invoiced
separately**. A Client may have several Jobs, but each stands alone — there is no
booking that groups multiple Jobs.
_Avoid_: Order, project, task, booking

**Ticket**:
Another name for a Job, used in the UI. One ticket = one Job.

**Project Type**:
The *technical* category of a Job — one of MATV, PA, Conference Room, Digital
Signage (admin-configurable). One of two independent type axes on a Job; every
Job has a Project Type.

**Production Type**:
The optional *event/production* category of a Job — e.g. Production, Live
Streaming, Chapel, Easter, Christmas (admin-configurable). The second type axis: a
Job may carry both a Project Type and a Production Type at once (e.g. a PA install
for the Easter service).
_Avoid_: Event type

**Workflow**:
The fixed, ordered sequence of Stages every Job moves through. Defined in code
and identical for all four Project Types — not admin-configurable.

**Stage**:
One step in the Workflow. Automatically date-stamped when updated, and may be
marked N/A on a Job that doesn't require it. The dropdown option values used
within a Stage are admin-configurable; the Stage itself and its position are not.
_Avoid_: Step, phase, status (as the system term for this)

**Robust**:
The A/V installation company that operates this system. Robust issues Proposals
to Clients and Purchase Orders to Vendors. Never referred to as a Client.
_Avoid_: The company, us, vendor

**Client**:
The customer organization a Job is for. A Client may have many Jobs, each a
separate ticket. Distinct from a User of the system and from Robust itself.
Carries a manual returning-customer flag — an indicator that prompts the estimator
to consider a discount; it stores no amount and applies nothing automatically.
_Avoid_: Customer, account

**Client Category**:
A classification assigned to each Job at intake (defaulting from the Client),
drawn from an admin-configurable list — e.g. LLUH Billable, LLUH non-Billable,
LLBN, RAVE internal, New Clients. Each Category is flagged billable or
non-billable, which forks the Job lifecycle: billable Jobs run the
deposit → invoice → collections flow; non-billable (internal) Jobs skip client
billing and route their costs to the Admin accounting reports.
_Avoid_: Client type, billing type

**Vendor**:
A supplier the company buys materials from. A Purchase Order is issued to a
Vendor. Distinct from a Client.
_Avoid_: Supplier, merchant

## Documents

**Catalog**:
The maintained list of materials Robust installs — each with a description, model
number, default wholesale cost, and default Vendor. Estimate material lines are
picked from the Catalog; off-Catalog items can be added inline and optionally
saved back. Admin maintains the Catalog.
_Avoid_: Inventory (which Robust does not track), product list

**Estimate Template**:
A reusable starter set of Estimate line items, typically tied to a Project Type or
Production Type, used to seed a new Estimate so common jobs aren't rebuilt from
scratch. (Compare PO Template, which saves Purchase Order lines for reuse.)

**Estimate**:
The internal cost-basis worksheet for a Job: material lines only, each with a
wholesale unit cost, model number, and Vendor. The single source of material
line items — both the Proposal and the Purchase Orders are derived from it. One
per Job.
_Avoid_: Internal PO, cost sheet, bill of materials, quote

**Proposal**:
The client-facing document for a Job, derived from the Estimate. Lists materials
at a manually-set client price (markup % derived for display, not entered) plus
Labor lines, with an optional discount entered at creation time. The Client signs
the Proposal to approve the work; this signature is the gate that releases the Job
into its work phase. One per Job.
_Avoid_: Quote, client PO, estimate (as the client-facing document)

**Purchase Order (PO)**:
A post-approval procurement document issued to one Vendor, listing that Vendor's
material lines from the approved Estimate at wholesale cost — never labor, client
prices, or discounts. One Job produces one PO per Vendor, so several POs when
materials span vendors. Owned by this app (replacing RAVE); see PO Status.
_Avoid_: Internal PO (as a distinct entity), bill of materials, dual PO

**PO Status**:
A Purchase Order's lifecycle state: Pending → Approved, or Cancelled. Pending POs
can be approved or deleted; Approved POs can be printed, forwarded by email, or
cancelled. Owned by this app, which replaces the legacy RAVE system.

**PO Template**:
A saved set of Purchase Order line items kept for reuse on future POs.
_Avoid_: Branch template (RAVE's term)

**Line Item**:
A priced row of materials or labor. A Material line originates on the Estimate
(wholesale unit cost, model number, Vendor); it appears on the Proposal at a
manually-set client price (markup % derived for display, not entered) and on its
Vendor's PO at wholesale. A Labor line exists only on the Proposal — client price
only, no wholesale cost and no markup.

**Merchandise**:
A record of the physical equipment that went into a Job (description, quantity,
optionally serial number). Allocated from the Job's Estimate material lines, with
off-Estimate items addable by hand. A record only — Robust does not track
warehouse stock levels, quantities-on-hand, or reorder points.
_Avoid_: Inventory (as a stock-management concept), stock, materials (those are
Estimate/Proposal Line Items)

## Payments

**Deposit**:
An upfront Payment against a Job, with an amount set per Job (typically to cover
material cost). Work cannot begin — no Project Manager may be assigned — until the
Deposit is recorded as paid.
_Avoid_: Down payment, retainer

**Payment**:
A recorded receipt of money against a Job. Either the Deposit (upfront) or the
Balance (invoiced at completion). GM Collections tracks Payments and the
outstanding balance per Job.
_Avoid_: Receipt, transaction

**Invoice**:
A branded document requesting payment from a Client, derived from the approved
Proposal's agreed amounts (never re-keyed). A billable Job has up to two: a
Deposit Invoice (the upfront amount gating PM assignment) and a Balance Invoice
(issued at completion), each linked to its Payment record. Non-billable Jobs have
no Invoices. Each Job is invoiced separately.
_Avoid_: Bill, statement

## People & Access

**User**:
A person who logs into the system. Has exactly one Role. Distinct from a Client
(an organization). The VP, Approver, PM, and Team-member pickers in the workflow
reference real Users who log in and act — not free-text names.
_Avoid_: Account, member

**Role**:
A User's coarse access tier. One of: Admin (full access; configures the system,
manages Users and dropdown options), General Manager (collections/billing),
Project Manager (manages assigned Jobs end-to-end), Employee/Technician
(read-only view of assigned Jobs). A User has exactly one Role.
_Avoid_: Permission, group

**Capability**:
A cross-cutting permission flag layered on top of a Role, held mainly by
management/Admin Users: Approver (may approve Estimates/Proposals) and Finance
(may approve Purchase Orders). Modeled as flags, not extra Roles, because the
same people (e.g. VPs) hold several at once.
_Avoid_: Role (a Capability is not a Role)

**Assignment**:
The link granting a non-Admin User authority over a specific Job: the PM assigned
to a Job owns its workflow; an Employee sees only Jobs they are a Team member on.
Authority to act on a Job comes from Assignment, not Role alone.

## Notifications

**Notification**:
An alert raised on a workflow Stage transition, targeted at the User(s)
referenced at that Stage. Internal Users receive Notifications in an in-app inbox
and, where relevant, by email. Clients are not Users and receive outbound email
only — there is no client portal or client login.
_Avoid_: Alert, message

## Reporting

**Accounting Classification (CIP / CapEx / OpEx)** _(provisional)_:
How a Job's cost is booked on the organization's accounts. Working model: cost
accrues as CIP (Construction In Progress) while work is underway, then is
reclassified at Completion to CapEx (a capitalized asset) or OpEx (an operating
expense). Admin-only reporting. Provisional pending Robust's finance team — do
not harden into schema or logic until confirmed.
