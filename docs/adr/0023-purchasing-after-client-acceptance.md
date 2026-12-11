# Vendor purchasing follows client acceptance

Accepted December 9, 2026. Supplements ADR 0004 and the Admin intake workflow.

## Decision

Management approval is necessary but insufficient to start vendor purchasing.
Finance may generate or create template orders only for an open billable project
whose estimate is approved and whose released proposal has recorded client
acceptance (`signed`). The same policy applies to pending-order changes, CSV
imports, order approval and forwarding. The page and server actions share the
eligibility calculation; actions check it while holding the job row lock.

Client PO confirmation remains a separate gate for progress invoices and work
authorization. It does not add a vendor-purchasing prerequisite. Orders do not
advance work status. No automatic vendor or client email is introduced.

Finance capability and active status are read from the current account, not just
the cached session. Existing orders remain readable and cancellable if purchasing
is blocked. Nothing automatically converts or deletes historical orders.

Generation groups approved material lines by vendor, retains source line IDs,
excludes labor, and skips vendors with existing orders (including cancelled
ones). Concurrent generation shares the same lock and cannot duplicate a vendor
order. Unassigned materials are not ordered; the screen warns about this. Existing
template/manual order edits remain available to Finance after acceptance.

## Verification

Database tests exercise missing client acceptance, template bypass attempts,
deactivated Finance accounts, closed/non-billable jobs, edit/approval/send gates,
and concurrent generation/approval. An end-to-end action test uses all four
reviewer accounts, a captured email transport, both discounts, signed-document
upload, Client PO confirmation, vendor ordering, progress/final invoices and
settlement. A production browser scenario follows the same new project through
Admin assignment, employee assessment/draft, PM return, all four approvals,
client acceptance, purchasing, work completion and paid closure. Browser email
failure coverage remains separate; captured delivery is not proof of an actual
SMTP provider or Azure deployment.

Integration test suites run sequentially because they share one disposable
database and global staff/notification queries. Concurrency tests still use
parallel action calls inside each suite. No application or pilot data is seeded.
