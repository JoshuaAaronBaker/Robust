# Job workflow and CIP implementation plan

Agreed December 9, 2026. This plan supplements the controlled Azure pilot; it does
not authorize deployment or replace existing historical records.

## 1. Job entry and assessment

- Offer Billable and Non-billable at job entry. Billable jobs can use an existing
  client or create a new client. Non-billable jobs use existing clients only.
- Store billability on each job; backfill from its current category once, so
  category edits cannot change historical classification.
- Admin intake assigns both an active PM and an employee. This replaces VP-led
  assignment for new jobs, retaining old assignment history.
- Assigned employees perform a site assessment before installation is authorized.
  Use an editable provisional checklist: site visit, photos, measurements, floor
  plan/sketch, client requirements, proposed equipment/installation notes. It is
  guidance, not a mandatory submission gate, until Robust supplies its checklist.
- Snapshot checklist labels on each job. Later template edits must not rewrite
  existing responses. Record actors, dates, and corrections.

## 2. Worksheet and approvals

- Employees draft descriptions, material quantities, estimated labor hours, and
  notes. They cannot read or modify internal costs, prices, discounts, or profit.
- Ready for PM review locks the employee draft. PM/Admin can return it with a
  reason or finalize pricing and submit to Oscar → Ricardo → Tim → Ganim. The PM
  check is preparation, not a fifth management approval.
- Preserve the existing correction/revision rules and immutable sent documents.
- Show material cost, client material price, profit before project discount,
  allocated project discount, and profit after discount to PM/Admin. Allocate
  project discount in proportion to materials and labor after labor discount;
  exclude tax/shipping. Missing material costs mean incomplete profit, not zero
  cost. This is material profit, not total job profit or payroll accounting.
- Keep optional labor and project discounts distinct on the worksheet and PDFs.
- After client acceptance, allow vendor POs and flexible progress invoices, with
  required Client PO confirmation for billing/work authorization. Invoice any
  remainder at completion. No automatic client sends or invoice issuance.
- Use one workflow calculation for tracker, dashboard, owner, and next action:
  Create → Admin intake → Site assessment → Worksheet/PM check → Management
  approval → Client approval → Purchasing/work → Completion → Billing/collection.

## 3. CIP contractual non-billable jobs — first implementation slice

- CIP is a service-job subtype, not an accounting classification. Existing
  service tickets retain their current behavior and are not auto-converted.
- Employees can submit a CIP request with a contract reference. Existing coverage
  review and assignment permissions remain; Admin/reviewing PM sets the allowance.
- Each job has non-overlapping dated allowance periods, normally annual, entered
  by Admin/PM. Employees share the job's pool. Renewal creates another period;
  never erase usage, reset history, or carry hours forward automatically.
- Track actual dated hours and notes per employee. Display allowance, used,
  remaining, and excess hours, employee breakdown, and prior periods.
- Default low-hours warning at 80% used; notify active admins and reviewing PM
  on first reach of 80%, 100%, and over 100% per period. Preserve actual work above
  allowance; do not authorize extra work, expand budgets, or bill clients.
- Dates outside configured periods remain recorded and visibly unallocated;
  notify Admin so an allowance period can be configured. Adding a period includes
  previously recorded work by its work date.
- Allowance changes require an explanation and version check. Period dates stay
  fixed after creation. Serialize allowance changes and work logging on the job.
- Employees record material description, date, quantity, and unit. Managers record
  actual unit cost; missing cost stays unknown. Show cost totals to managers and
  distinguish partial totals. No markup, labor dollar cost, or client charges.
- Keep service coverage, financial-action exclusions, cancellation, completion,
  and reopening safeguards. Do not run data seeds against the pilot database.

## Delivery and verification

1. Implement CIP end to end with additive migration, access checks, allowance and
   material-cost UI, notifications, activity history, and regression tests.
2. Implement explicit job billability and Admin intake/assessment with legacy
   compatibility; verify assignment access and checklist history.
3. Implement restricted employee worksheet drafts, PM handoff, material profit,
   and the unified tracker; verify data does not leak through pages or PDFs.
4. Verify the complete billable journey and service/CIP journey in the browser.
   Run type checking, lint, isolated-database tests and production build before
   local handoff; use the existing Azure runbook for later deployment.

Tests cover shared allowances, annual boundaries, overlaps, unallocated work,
corrections, concurrent entries, notification deduplication, unknown costs,
unauthorized/inactive users, and no CIP invoices. Existing service and project
regression tests must remain green. Record delivery status below without treating
planned behavior as already implemented.

## Delivery status

- CIP implemented: dated allowances, shared hours, threshold notifications,
  material costs, manager-only cost history, employee/manager screens, filters,
  additive migration, and tests. Local migration preserved all 16 existing jobs.
- Verification: 166 isolated-database tests passed; production build passed with
  Webpack (Turbopack worker port binding is restricted in this environment).
  Existing three browser scenarios and the new CIP scenario passed. Type checking
  and lint passed. Browser inspection prompted matching the usage bar color to
  its warning state.
- Local app runs at `http://localhost:3001`; login and database health return 200.
  A local database backup precedes migration 0008. No pilot data or Azure
  resources were changed. Production-build verification also fixed asynchronous
  parameters on the legacy Deposit redirect; local startup verification replaced
  a CommonJS-only Tailwind plugin load with an import compatible with Node 24.
- Admin intake and employee preparation implemented for newly created billable
  jobs: Admin assigns an active PM and employee; the employee records a
  snapshotted assessment and drafts scope, material quantities, labor hours, and
  notes. Submission locks the draft; PM/Admin can return it with an explanation
  or finalize pricing for the existing four-person approval chain.
- Employee screens, document access, and activity history exclude pricing and
  internal costs. PM pricing includes material profit before and after the
  allocated project discount. Assignment, checklist, and draft changes retain
  history and reject stale submissions. Dashboard and tracker show preparation
  ownership and the next step.
- Migration 0009 was applied locally after a database backup and preserved all
  16 existing jobs on their historical workflow. Create a new billable job to
  exercise Admin intake. Billability is now stored on each job.
- Verification for this slice: 166 tests across 19 test files passed, including
  assignment, draft permissions, corrections, and four-person review. The new
  production browser scenario covers Admin assignment, employee assessment and
  draft, PM return/resubmission, price privacy, forbidden PDF downloads, and
  mobile layout; the four existing browser scenarios also passed. Type checking,
  lint, and the Webpack production build passed.
- Vendor purchasing now requires both management approval and recorded client
  acceptance. Generation, templates, pending-order changes, approval and sending
  share that gate. Active Finance accounts receive an acceptance notification.
  The billing page explains missing acceptance/Client PO requirements before
  offering invoice issuance; failed proposal email shows an inline error.
- The complete billable journey is verified through Admin assignment, employee
  assessment/draft, PM return and pricing, Oscar → Ricardo → Tim → Ganim,
  immutable proposal release, signed-document upload and acceptance, vendor
  orders, Client PO confirmation, progress invoicing, authorization, scheduling,
  completion, final invoicing and paid closure. A progress invoice does not
  advance work. All 170 isolated-database tests and five production browser
  scenarios passed, as did type checking, lint and the Webpack production build.
  Proposal, PO and invoice PDFs were checked for layout and exact amounts:
  $519 approved total = $100 progress + $419 final, with both discounts retained.
- Local app remains at `http://localhost:3001`; login and database health return
  200. No data migration was needed for this slice. Existing local records were
  not altered; all generated test orders/invoices belonged to the disposable DB.
- Remaining broader-plan work is the Azure pilot deployment and recovery
  rehearsal, including real sender configuration. Captured test email verifies
  application behavior; live client/vendor delivery still requires configured
  SMTP and provider verification. Nothing was deployed to Azure.
