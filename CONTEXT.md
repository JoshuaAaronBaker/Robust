# Order Management

The shared language for a system that tracks the lifecycle of audio/visual
installation **Jobs** from client request through to payment collection.

## Controlled pilot terminology

The current behavior is defined by [workflow.md](docs/workflow.md) and
[ADR 0020](docs/adr/0020-controlled-azure-pilot.md); these supersede older deposit
and checklist-advancement descriptions below.

- **Project**: the project workflow of a Job, distinct from a service ticket.
- **Worksheet**: editable materials, labor, both discounts, tax, shipping and notes.
- **Proposal version**: immutable approved client document and financial snapshot.
- **Review revision**: correction request with baseline, prior approvals and reason.
- **Work status**: explicit business state; independent from invoice/payment state.
- **Progress invoice**: an installment of the approved total before completion.
- **Final invoice**: the remaining uninvoiced approved amount after completion.
- **Payment reversal**: appended negative receipt correcting a previous payment.
- **Client PO**: authorization reference/document, separate from signed approval.
- **Delivery outcome**: pending, accepted by provider, failed or uncertain; accepted
  does not prove the recipient received the email.
- **Pilot identity**: approved staff user linked by Entra tenant/object IDs.

## Non-billable service tickets

A **Service ticket** is a Job with the service workflow: employee-submitted
maintenance, warranty, prior-agreement, or included ongoing work. The original
project's active PM (or an admin) confirms coverage before work begins. The
responsible employee and assigned team record actual hours, materials, and notes;
the responsible employee can complete the ticket. Service work has its own
progress and does not enter estimates, proposals, or billing. Existing Jobs
remain in the project workflow. See [ADR 0019](docs/adr/0019-non-billable-service-tickets.md).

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
Purchase Orders, Client PO, Invoices, Merchandise, and Workflow, and is **invoiced
separately**. A Client may have several Jobs, but each stands alone — there is no
booking that groups multiple Jobs.
_Avoid_: Order aggregate, task, booking (Project is the project workflow of a Job).

**Ticket**:
Another name for a Job, used in the UI. One ticket = one Job.

**Project Category**:
The *technical* category of a Job — one of MATV, PA, Conference Room, Digital
Signage (admin-configurable). One of two independent type axes on a Job; every
Job identifies its Project Category during assessment; it may be unset at intake.

**Production Type**:
The optional *event/production* category of a Job — e.g. Production, Live
Streaming, Chapel, Easter, Christmas (admin-configurable). The second type axis: a
Job may carry both a Project Category and a Production Type at once (e.g. a PA install
for the Easter service).
_Avoid_: Event type

**Workflow**:
The explicit project or service lifecycle. Project stages are supporting evidence,
not independent status transitions; service tickets have their own lifecycle.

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
Client PO → invoice → collections flow; non-billable Jobs skip client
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
A reusable starter set of Estimate line items, typically tied to a Project Category or
Production Type, used to seed a new Estimate so common jobs aren't rebuilt from
scratch. (Compare PO Template, which saves Purchase Order lines for reuse.)

**Estimate**:
The internal worksheet for a Job. Material lines carry a wholesale unit cost,
model number, and Vendor; Labor lines carry hours and client rates. The single source of material
line items — both the Proposal and the Purchase Orders are derived from it. One
per Job. Its UI has separate Materials and Labor tabs; labor remains priced as hours × rate, not a percentage. Tax and shipping are explicit currency amounts included in the client total after discounts.
_Avoid_: Internal PO, cost sheet, bill of materials, quote

**Proposal**:
The client-facing document for a Job, derived from the Estimate. Lists materials
at a manually-set client price (markup % derived for display, not entered) plus
Labor lines, with an optional discount entered at creation time. The Client signs
the Proposal to approve the work; client approval precedes Client PO confirmation and work authorization. One per Job.
_Avoid_: Quote, client PO, estimate (as the client-facing document)

**Purchase Order (PO)**:
A procurement document available only after management approval and recorded
client acceptance of the released proposal, issued to one Vendor and listing that Vendor's
material lines from the approved Estimate at wholesale cost — never labor, client
prices, or discounts. One Job produces one PO per Vendor, so several POs when
materials span vendors. Owned by this app (replacing RAVE); see PO Status.
Template-created orders share the client-acceptance gate. Client PO confirmation
is a separate requirement for billing and work authorization, not vendor ordering.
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
Vendor's PO at wholesale. A Labor line is edited on the worksheet or Proposal — client price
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
material cost). On a billable Job, work cannot be authorized until the Deposit
is recorded as paid. The responsible VP selects the PM earlier for assessment
and estimating; early PM selection does not authorize installation (ADR 0016).
_Avoid_: Down payment, retainer

**Payment**:
A recorded receipt of money against a Job. Either the Deposit (upfront) or the
Balance (invoiced at completion). GM Collections tracks Payments and the
outstanding balance per Job.
_Avoid_: Receipt, transaction

**Invoice**:
A branded document requesting payment from a Client, derived from the approved
Proposal's agreed amounts (never re-keyed). A billable Job has up to two: a
historical Deposit Invoice (no longer a work gate) and a Balance Invoice
(issued at completion), each linked to its Payment record. Non-billable Jobs have
no Invoices. Each Job is invoiced separately.
_Avoid_: Bill, statement

## People & Access

**User**:
A person who logs into the system. Has exactly one Role. Distinct from a Client
(an organization). The VP, PM, Team-member pickers and Admin approval-account mapping
reference real Users who log in and act — not free-text names.
_Avoid_: Account, member

**Role**:
A User's coarse access tier. One of: Admin (full access; configures the system,
manages Users and dropdown options), General Manager (collections/billing),
Project Manager (manages assigned Jobs end-to-end), Employee/Technician
(may create non-billable tickets and view created/assigned Jobs). A User has exactly one Role.
_Avoid_: Permission, group

**Capability**:
A cross-cutting permission flag layered on top of a Role, held mainly by
management/Admin Users: Approver (may approve their assigned step in the fixed Oscar → Ricardo → Tim → Ganim review chain) and Finance
(may approve Purchase Orders). Modeled as flags, not extra Roles, because the
same people (e.g. VPs) hold several at once.
_Avoid_: Role (a Capability is not a Role)

**Assignment**:
The link granting a non-Admin User authority over a specific Job: the responsible
VP sees the Job and selects its PM; the assigned PM owns its workflow. An Employee
sees Jobs they created, Jobs they are a Team member on, and Jobs where they are the responsible VP.
Non-billable intake uses Service Category → Service: Patient & Staff TV,
Conference Rooms, or TV channels. These service classifications are independent
of the technical Project Category and the Client Category that determines billing.
Customer support, User error, and Incidents not RAVE related are shared service
options. Legacy generic reasons remain readable without reclassifying old Jobs
(ADR 0017, service-list clarification).
Authority to act on a Job comes from Assignment, not Role alone. Initial PM
selection belongs exclusively to the selected VP (ADR 0016).

## Notifications

**Notification**:
An alert raised on a workflow Stage transition, targeted at the User(s)
referenced at that Stage. Internal Users receive Notifications in an in-app inbox
and, where relevant, by email. Clients are not Users and receive outbound email
only — there is no client portal or client login.
_Avoid_: Alert, message

## Reporting

**CIP contractual job**: non-billable service work under an agreement, with a
shared hours allowance per job and dated (normally annual) periods. Employees
record actual hours and material quantities; managers maintain allowances and
material costs. No client invoices or labor dollar costs. See ADR 0021. This
business meaning is distinct from the provisional accounting concept below.

**Accounting Classification (Construction In Progress / CapEx / OpEx)** _(provisional)_:
How a Job's cost is booked on the organization's accounts. Working model: cost
accrues as CIP (Construction In Progress) while work is underway, then is
reclassified at Completion to CapEx (a capitalized asset) or OpEx (an operating
expense). Admin-only reporting. Provisional pending Robust's finance team — do
not harden into schema or logic until confirmed.

## Management review

Every Estimate and draft Proposal follows Oscar → Ricardo → Tim → Ganim (CEO),
in sequence (ADR 0018). Admin configures four distinct active Approver accounts;
submissions snapshot these assignments. No one, including Admin, can skip a step.
Materials, labor, pricing, tax, shipping, and discounts are locked on submission.
Only the fourth approval clears client sending, including outbound email.


## Admin intake and employee preparation (ADR 0022)

New billable jobs enter Admin intake. Admin assigns the PM and assessment employee;
the employee records a provisional checklist and drafts material quantities,
estimated labor hours and notes. Ready for PM review locks that draft. PM/Admin
checks scope and pricing, optionally returns it with a reason, and submits to the
unchanged four approvals. This supersedes VP-led assignment for new jobs only.
Historical jobs keep their prior workflow. Job billability is captured per job.

**Materials profit** compares material cost with client material price, before and
after its proportional share of project discount. It excludes tax, shipping, and
labor cost; missing cost/pricing produces an incomplete comparison. Employees do
not see financial fields, financial audit values, or priced documents merely
because they are assigned to the job. Explicit reviewer/Finance capabilities have
separate financial access rules.

## Combined client proposal

The client proposal is one PDF: job-specific project/labor scope, system details, timeline and terms, followed by worksheet pricing and client acceptance. PM/Admin edit optional narrative sections in the worksheet. Both discounts, tax and shipping appear separately; internal costs, profit and review notes stay internal. Narrative changes during corrections restart all four approvals. Released content and PDFs remain immutable. See [ADR 0024](docs/adr/0024-combined-client-proposal.md).

## AWS pilot hosting

The selected pilot deployment uses CloudFront/Lambda (OpenNext), Aurora PostgreSQL
Serverless v2 via Data API, private S3 documents, invitation-only Cognito and SES.
Local development retains PostgreSQL/password login/filesystem documents. See
`docs/aws-pilot.md` and ADR 0025. For Cognito, `identity_links.tenant_id` stores
the configured issuer URL and `object_id` stores the stable Cognito subject;
Entra retains its existing tenant/object IDs. Email alone never links identities.
