# Non-billable service tickets use a separate workflow within Jobs

## Decision

A Job is either a `project` (the existing workflow) or a `service` ticket.
Existing Jobs remain projects, including historical non-billable Jobs. Service
tickets cover maintenance, warranty repairs, prior agreements, and included
ongoing work. Coverage reason is distinct from the existing service category /
service taxonomy in `nonBillableReason`.

Employees create service tickets and become their initial responsible person.
Warranty, prior agreement, and included ongoing work require an accessible
same-client original project or a written reference. Maintenance can stand alone.
An original-project link does not grant access to that project or its finances.

The original project's active PM reviews coverage; otherwise the ticket enters
the admin queue. Admins can review any ticket. This assignment is stored at
submission/resubmission. If that PM later becomes inactive, admins can still
handle the ticket. Approval is an operational coverage decision and does not use
the estimate Approver capability or the four-person estimate review chain.

## Lifecycle and authority

`coverage_pending → ready → in_progress → completed`; in-progress tickets can
wait with a required explanation and resume. A reviewer can decline coverage
with an explanation, cancelling the ticket. Responsible staff or its manager
can cancel open tickets with a reason. Only an admin or the reviewing PM can
reopen completed tickets, with a reason. Cancelled tickets cannot be reopened.

Coverage changes invalidate approval and re-route review. Client, category,
original project, coverage reason, and reference lock once work starts. Recording
actual usage on a Ready ticket starts work and locks coverage as well.

The creator, responsible employee, assigned team, reviewing PM, admins, and
general managers can view the ticket. Creator/assigned staff can add notes;
responsible staff and team members can log actual labor/materials after approval.
Only the responsible employee or manager can advance progress or complete it.
Managers control assignment. General managers have read access unless otherwise
assigned. Approver/Finance flags alone grant no service access.

## Records and isolation

Service activity, labor, and material usage are separate from estimates and
proposal lines. Entries retain date, author, description, quantity/hours and unit.
An entry's author or manager may correct it while the ticket is open; a reason
and the old values remain in activity. Completed tickets require reopening first.
There is no hard-delete action for work records. Material totals are grouped by
unit, never summed across unlike units. Labor is actual hours, with no rates or
percentages. All ticket mutations serialize on the Job row.

Service Jobs have dedicated status labels, progress, dashboard grouping and
review queues. They never enter project phase calculations, estimates, proposals,
Client POs, vendor POs, or invoicing. Project actions reject service Job IDs, and
project section URLs redirect to the service workspace. Existing project Jobs
retain VP assignment and Oscar → Ricardo → Tim → Ganim estimate approval.

Version one does not automate recurrence, warranty expiry, inventory movement,
contract management, or conversion to billable work. Out-of-coverage work needs
a separate project. The migration is additive and preserves existing records.
