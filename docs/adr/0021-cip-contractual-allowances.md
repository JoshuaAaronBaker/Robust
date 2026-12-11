# 0021 — CIP contractual allowances

Date: 2026-12-09. Status: accepted.

Robust describes CIP as non-billable contractual work with allotted annual hours
shared by the employees assigned to each job. This is distinct from the earlier
provisional accounting-classification usage of the same acronym; no expansion of
the acronym or accounting treatment is inferred.

CIP uses the service lifecycle and existing job access rules. The creator submits
an agreement reference; the original project's active PM or an administrator
reviews coverage. A manager must establish an allowance before coverage approval.
Only managers can establish or adjust allowances. No project estimate, management
approval chain, client invoice, payroll, or labor dollar calculation is introduced.

Each allowance is an independent dated record. Periods cannot overlap. Dates are
fixed after creation; hour changes require a reason and stale-version protection.
Usage derives from actual work dates, so late entries and corrections update the
appropriate annual total. No automatic renewal, reset, or carryover occurs.

All real work remains recordable above an allowance or outside configured dates.
The latter is shown as unallocated work requiring administrative attention. At
80% used, 100% used, and over 100%, active administrators and the reviewing PM
receive in-app alerts, at most once per threshold per period. A transaction on the
job protects usage, alert watermarks, and allowance changes from racing. Stale CIP
work forms are rejected visibly, including concurrent duplicate submissions.

Employees record material quantities; managers record actual unit cost. Unknown
cost remains null and makes cost totals visibly incomplete. Cost values and cost
change history are excluded from employee-rendered forms and activity. There are
no markup, labor dollars, inventory deductions, or automatic financial actions.

The broader job-entry, assessment, and employee-worksheet changes are separately
tracked in `docs/job-workflow-plan.md`; this decision does not claim those are
implemented.
