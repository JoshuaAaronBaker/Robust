# 0022 — Admin intake, employee assessment and PM worksheet review

Date: 2026-12-09. Status: accepted.

For new billable projects, Admin assigns both an active PM and an active employee.
The employee assesses the site and drafts materials, quantities, estimated labor
hours, and supporting notes. PM/Admin reviews scope, finalizes prices, and submits
to the existing Oscar → Ricardo → Tim → Ganim chain. PM review is preparation,
not an additional management approval. Installation still requires client approval
and explicit work authorization.

`jobs.preparationStatus` distinguishes Admin intake, assessment, employee draft,
and PM review while the existing business status remains intake/estimating. Null
identifies historical jobs, which retain the VP assignment and worksheet behavior
from ADR 0016. New creation cannot be routed into the legacy path by forged form
fields. `responsibleEmployeeId` identifies the project assessment/draft owner,
independently of installation team membership.

Admin assignment snapshots active Project Assessment stage options; the six
provisional defaults are used when no options are configured. Each job keeps its
labels, answers, authors, and corrections. Editing stage options affects future
assignments only. Checklist items are guidance, not mandatory gates. An explicit
employee action starts the worksheet, and an explicit handoff locks it for PM
review. PM/Admin can return the draft with an explanation. Reassignment preserves
the assessment and draft and removes editing authority from the old employee.

The worksheet remains the single line-item source. Employee edits use a separate
allowlisted action and read model, never a financial editor with hidden inputs.
They retain existing prices on corrections. Deletes/edits retain financial before
and after values in restricted audit records. Manager pricing edits and employee
handoffs serialize on the job; both job and worksheet versions protect drafts
against stale submissions. New projects require priced lines and employee handoff
before management submission. Existing correction/resubmission rules remain.

Financial reads use an explicit pricing permission: Admin, owning PM, GM/Finance,
or a reviewer actually assigned to the estimate. Broad job access alone does not
grant proposal, review, historical financial uploads, or document access. Normal
employees receive only scope/quantities/notes. Audit rendering hides financial
events; the client-side tracker receives only workflow fields, never the full
job or related account records. Server checks re-read active roles/capabilities.

Material profit is shown before and after the project discount, allocating that
discount proportionally across materials and net labor after the labor discount.
It excludes tax, shipping and internal labor costs. Missing material costs/prices
produce an incomplete result, not invented profit. Labor and project discounts
remain distinct in the existing PDF output.

Job billability is stored when created and backfilled once for existing jobs.
Category defaults remain a compatibility fallback for legacy/imported nulls.
Service and CIP jobs remain non-billable and outside project preparation/reviews.
This change does not migrate old jobs to the new preparation lifecycle.
