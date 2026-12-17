# Workflow reference

This reference supersedes the earlier deposit-driven checklist. ADR 0020 records
the controlled-pilot decisions. Checklist records remain useful evidence, but
only dedicated business actions advance a job.

## Projects

Create → Admin intake → Employee site assessment → Employee worksheet draft →
PM pricing review → Management review → Client approval → Work → Completion →
Billing/collection. Admin selects the PM and assessment employee. The employee
records findings and drafts scope/quantities/hours; PM/Admin finalizes pricing.

| Step | Owner and required action | What blocks progress |
|---|---|---|
| Create | Admin/PM selects an existing client or adds a new client for billable work; non-billable work uses service intake | Missing client/category |
| Admin intake | Admin assigns an active PM and employee | Missing/invalid assignment |
| Site assessment | Assigned employee records checklist findings and explicitly starts the worksheet | Awaiting employee; checklist is provisional guidance |
| Employee draft | Assigned employee enters materials, quantities, estimated hours and notes, then sends to PM | Empty draft or stale submission |
| PM review | PM/Admin checks findings, prices lines, applies optional discounts/tax/shipping; may return with a reason | Awaiting employee handoff, missing prices or reviewer setup |
| Management review | Oscar → Ricardo → Tim → Ganim, one current reviewer at a time | Awaiting reviewer, inactive/unavailable reviewer, or requested changes |
| Client approval | PM/Admin releases the approved immutable proposal, explicitly emails its version, uploads signed document and records acceptance | Unsigned proposal; failed/uncertain delivery shown separately |
| Vendor purchasing | Active Finance user generates material orders by vendor or uses a template, then approves and explicitly forwards each order | Missing management approval or client acceptance; non-billable/closed job |
| Work authorization | PM/Admin confirms Client PO requirement and explicitly authorizes work | PO requirement undecided; required PO absent; unresolved blocker |
| Work | PM/Admin assigns team, sets installation date and manages checklist evidence | Visible blocker; no implied completion from billing or checklist |
| Completion | PM/Admin records completion summary | Work not in progress or unresolved blocker |
| Billing/collection | Admin/GM issues progress/final invoices and records receipts | Remaining uninvoiced charges or outstanding balance |

Historical projects with no preparation status retain VP-led PM selection and
PM/Admin worksheets; they are not automatically converted. The assessment
checklist is copied from Configuration → Stage Options → Project Assessment when
Admin first assigns the job. Template changes never rewrite existing responses.

Non-billable projects skip charges but still use explicit work authorization.
Historical deposit/payment records remain readable; deposits are not a new gate.
The project status is authoritative. Dashboard phase, tracker phase and next
steps derive from it. Detailed stage records never override it.

Vendor orders unlock only after recorded client acceptance, including template
creation, line changes/CSV imports, approval and forwarding. Internal approval or
uploading a signed document alone does not unlock them. Finance receives an
in-app notification when acceptance is recorded. Generation shares the job lock
with transitions and skips vendors already represented by an order, preventing
duplicate generation. Material lines without vendors are explicitly excluded;
labor and client prices never appear on vendor orders. Existing orders remain
readable and cancellable when new purchasing is blocked. See ADR 0023.

Progress invoicing follows client acceptance and Client PO confirmation but does
not start or complete work. Final invoicing requires recorded work completion.
The job closes only when all approved charges are invoiced and settled; both
discounts remain in the immutable approved total rather than being reapplied.

## Worksheet and corrections

Employees see only scope, quantities, hours and notes. They cannot access financial
editors, proposal/review pages or financial downloads through job access alone.
Submitted drafts lock until PM/Admin returns them with a reason. The PM check is
preparation for the four approvals, not a fifth approval.

There is one worksheet. The proposal is its client-facing preview and frozen
output, not a second pricing editor. Labor and project discounts remain separate;
tax and shipping are explicit amounts. Approval covers the complete worksheet.
PM/Admin sees materials cost and profit before/after project discount; unknown
costs or client prices make that comparison incomplete. Tax, shipping and internal
labor cost are excluded. Project discount is allocated proportionally over
materials and labor after the labor discount.

The current reviewer may request changes with an explanation. The old financial
snapshot and approvals are retained. Notes-only changes resume at that reviewer.
Changes to client/category/technical classification, line description, vendor,
model, quantity, cost, client rate, discounts, tax or shipping restart all four
approvals. The server determines this from fields, not a selected label. Review
steps with unavailable staff remain visibly blocked; admin has no bypass.
Released proposals and accepted signed files are immutable. Post-signature scope
changes are separate projects during the pilot.

## Billing

Progress invoices are allowed after signed client acceptance and satisfied Client
PO requirements. Final invoicing requires completion and covers the uninvoiced
remainder. Admin/GM enters a positive installment amount; it cannot exceed that
remainder. Invoice numbers, dates, PDFs and amounts are immutable once issued.

All calculations use the frozen approved total in cents. Discounts are shown on
PDFs and never applied again to installments. Historic issued invoices and
received advances reduce the remaining charges; historical received payments
also reduce outstanding balance. Inconsistent historic totals require review
before pilot use; do not manufacture a new approval or issue duplicate charges.

Payments may be partial, with a reference and received date. Corrections append a
reversal with a reason. Only unpaid invoices may be voided, with a reason. Work
and billing status are independent: a progress invoice does not complete work.
A billable project closes only when work is complete and all approved charges
are invoiced and settled. Non-billable jobs cannot enter billing.

## Service tickets

Coverage review → Ready → In progress → Completed. Waiting (with reason) and
cancelled are separate visible states. Amber indicates review/waiting, blue
ready/work, green completion, red cancellation; labels always accompany color.

Employees create maintenance/warranty/prior-agreement/included-work tickets. A
linked project must be accessible and match the client; a written reference
supports older/inaccessible projects. Maintenance may stand alone. The creator
starts as responsible employee. Managers can reassign and add team members.

The original project's active PM reviews coverage; otherwise admins handle it.
Admins can handle any pending review. Coverage edits invalidate approval and are
locked once work starts. Before approval employees may clarify but cannot log
labor or materials. Assigned staff record actual hours/material usage and dated
notes. Responsible employees complete with a summary; reviewing PM/Admin may
reopen with a reason. Corrections preserve activity history. Service tickets do
not create estimates, POs, invoices, project approvals or inventory deductions.

## CIP contractual jobs

CIP is a non-billable service subtype. Use **New non-billable service ticket** and
select **CIP — contractual job with allotted hours**. Supply an agreement
reference. The reviewing PM/Admin sets the dated hours allowance, then approves
coverage. Existing service assignments and lifecycle actions apply.

Assigned employees share the job's allowance and record actual work dates, hours,
and notes. The tracker shows allotted/used/remaining/excess hours per period and
employee. Warning at 80%; reached/exceeded allowances notify administrators and
the active reviewing PM. Actual excess hours remain recordable and never create
client charges. Work outside configured periods is visible as unallocated and
requires administrative attention. Adding a period includes existing entries by
date. Annual records are preserved; no automatic carryover or reset occurs.

Managers can add non-overlapping periods or adjust hours with a reason. Dates are
fixed after creation. Employees enter material quantities; managers enter actual
unit costs and see total costs. Missing costs are explicitly marked incomplete.
Labor is tracked in hours, without payroll calculations. CIP has no invoices.

Implementation and verification are tracked in `docs/job-workflow-plan.md`.

## Documents and sending

Private documents are downloaded through job authorization. Each version has a
separate identifier and checksum. A send action identifies the recipient and
frozen document; the outgoing record is claimed before contacting SMTP.

- Pending: claimed; if a process stops, verify with provider before retrying.
- Accepted: SMTP provider accepted the message; this is not proof of delivery.
- Failed: failure before attempting delivery; fix configuration and explicitly retry.
- Uncertain: delivery may have reached provider; never automatically resend.

The operator checks provider logs for uncertain/pending attempts. There is no
force-resend button in the pilot. Escalate confirmed nondelivery for an audited
administrative resolution. Missing SMTP is an error, never simulated success.

## Combined proposal output

After employee handoff, the PM/Admin can expand **Proposal details — scope, timeline & terms** in the worksheet. Save the project title and applicable narrative sections, then preview one PDF with scope/terms followed by client pricing, labor discount, project discount, tax, shipping, total and acceptance. Empty sections are omitted. Reviewers see this content with the financial review. These scope/term fields lock at submission and restart all four approvals if edited during requested corrections; internal notes retain the wording-only path. Existing released/signed documents are preserved. See [ADR 0024](adr/0024-combined-client-proposal.md).

### Worksheet screen navigation

Use **Materials** for equipment and prices, **Labor** for hours, rates, and the
optional labor discount, **Proposal** for client-facing scope and terms, and
**Summary** for pricing, material profit, the project discount, tax, shipping, and
internal notes. Add or edit one line at a time from its dialog. Proposal sections
save together; switching sections does not save changes. Preview the proposal
before continuing to management review. Submitted worksheets remain browsable,
with editing controls removed until the existing corrections process unlocks them.
Employee drafts show only Materials and Labor, with supporting notes and the PM
handoff below. Employees do not receive client prices or internal costs.

### Shared navigation and task controls

Start in Workspace for action queues or Jobs to find work. New job offers two
entry points: billable project or non-billable service/CIP. Project intake uses
Client & contact → Work request; service intake uses Client → Work request →
Coverage. Back preserves unsaved entries within the form.

Choices appear as cards or searchable selection windows throughout staff and
administration screens. Secondary actions open from labeled task buttons instead
of expanding long forms on the main page. See [Staff quick start](quick-start.md)
for training, and the in-app Quick guide for a short reminder.

## AWS pilot staff and documents

IT invites approved staff using the private AWS operator described in
[the pilot guide](aws-pilot.md). App admins manage their roles, capabilities and
active status, then configure four distinct reviewer accounts before submission.
AWS uploads go directly to a private staging location; the existing action checks
job access/state and validates bytes before recording a separate immutable file.
A completed upload is not an attachment until the user saves the form.
