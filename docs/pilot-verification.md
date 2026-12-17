# Pilot implementation verification — 2026-12-07

## December 16 follow-up: AWS pilot package

The AWS deployment package and IT handoff are in [aws-pilot.md](aws-pilot.md).
Local verification passed: 182 tests across 23 files, all six production-build
Chromium scenarios, lint, TypeScript, the production Next.js build, the OpenNext
Lambda build, and offline CDK template assertions. The Lambda artifact is 31.2 MB
uncompressed. The production dependency audit reported zero vulnerabilities.
The compiled Lambda handler also returned 403 for a missing origin secret and
200 for the login page through a local Lambda streaming harness.

New tests cover explicit Cognito identity linking and deactivation, signed upload
scope/expiry, immutable S3 writes, origin rejection, and the real Drizzle Data API
driver through a protocol test double backed by disposable PostgreSQL. All 11
migrations applied through the operator; repeat execution and checksum rejection
were verified. These local database checks used PostgreSQL 19; the GitHub workflow
separately targets PostgreSQL 16. Development data was not seeded or migrated.

This does **not** certify a live AWS deployment. Robust IT must verify real Aurora
Data API transactions/resume behavior, Cognito invitations/login, S3 policies,
CloudFront forms/uploads, SES delivery, alerts, and isolated Aurora/S3 recovery.
No AWS resources were provisioned and no real client messages were sent. The AWS
guide supersedes the Azure-specific hosting acceptance items below for this pilot.

## December 11 follow-up: combined client proposal

Added job-specific proposal narrative and one PDF containing scope/terms, worksheet pricing, both discounts, tax/shipping, and acceptance. Additive migration `0010_combined-proposal.sql` was verified in an isolated database and applied to local development. 173 tests across 19 files and all five production-build browser scenarios passed, including editing narrative, preview/review visibility, review restart, and immutable release. Lint, TypeScript, production Webpack build, and diff checks passed. The three-page illustrative PDF was text-checked for sections and the $177 total and visually inspected page by page. No cloud deployment or client delivery was performed.

## December 9 follow-up: full billable workflow

The Admin/employee preparation and client-gated purchasing slices now have 170
passing database tests across 19 files and five production browser scenarios.
The billable browser scenario creates a new job, exercises PM return/resubmission,
all four management approvals, client acceptance, vendor ordering, Client PO,
progress invoicing, installation completion, final invoicing and paid closure.
It also verifies proposal-email configuration failures and employee PDF denial.
Discounts and installment totals were checked in extracted PDF text and rendered
pages. Lint, type checking and the Webpack production build pass. Test emails are
captured; live delivery and Azure recovery remain unverified. See
[ADR 0023](adr/0023-purchasing-after-client-acceptance.md).

The evidence below records the earlier December 7 baseline; its cloud/container
acceptance items remain pending unless explicitly superseded above.

This is local implementation evidence, not pilot acceptance or a completed
security audit. The checkout already contained substantial uncommitted work;
existing features/data were preserved. No changes were pushed or deployed.

## Verified locally

- Additive migrations through `0007_azure-pilot.sql` applied to a fresh disposable
  database. No development or pilot database was seeded or migrated.
- 157 tests across 17 files passed, using an isolated embedded PostgreSQL 19
  instance. Coverage includes service access/coverage/transitions, VP assignment,
  sequential approvals, review correction routing, stale worksheet forms,
  cancellation guards, PO edit/approval serialization, both discounts, exact
  invoice balances, overbilling/overpayment rejection, payment reversals, voids,
  immutable PDFs and duplicate/uncertain email protection.
- Lint and TypeScript passed. Next.js 16 production standalone build passed on
  Node.js 24. Production dependency audit reported zero vulnerabilities.
- Three Chromium browser scenarios passed against the isolated production
  standalone app: login/assets/access, service intake-to-completion, and worksheet
  notes → released snapshot → progress invoice → private PDF → failed email.
  Unrelated and deactivated accounts were denied document access.
- Service and billing screenshots inspected; invoice PDF rendered and visually
  inspected with separate labor/project discounts, tax, shipping and installment
  amounts. Browser artifacts are under ignored `test-results/`; the PDF preview
  is a disposable test artifact, not a real issued business invoice.
- Azure Bicep compiled. GitLab pipeline YAML parsed and release shell syntax
  checked. These checks do not provision resources or validate subscription policy.

## Still required before supervised pilot

- Execute the GitLab PostgreSQL 16 and actual Linux-container jobs. Docker was
  unavailable locally; local browser evidence is for the production standalone
  build, not the Linux container. The pipeline now includes a container browser
  gate and isolated PostgreSQL 16 dump/restore check.
- Run `test-restore.mjs` with matching PostgreSQL client utilities, or use the CI
  container restore job. Local logical restore was attempted but could not run
  because this machine lacks `pg_dump`/`pg_restore`; the embedded package only
  supplies server/initdb/control binaries. No restore success is claimed.
- IT must supply subscription/tenant/region, approved staff/object IDs, sender
  configuration and owners; run Azure what-if/provisioning and verify managed
  identities, private networking, Key Vault references, Entra sign-in and sender.
- Rehearse migration on a copy of current data, legacy upload migration, actual
  Azure point-in-time/database-plus-Blob restoration, application rollback,
  document persistence after redeployment, and alert delivery.
- Conduct the supervised role-based scenarios in `azure-pilot.md`; finance must
  choose the single invoice issuer for each real pilot job. Historical sent/signed
  proposals without frozen totals remain outside new billing until reconciled.

## Operational limitations retained deliberately

SMTP acceptance is not proof of recipient delivery. Uncertain/abandoned pending
sends require provider verification and an audited operator resolution; there is
no automatic resend. Azure resource provisioning alone does not activate
Application Insights tracing; HTTP/console diagnostics and a 5xx alert are
configured, while IT must verify availability/capacity alerts during rehearsal.
The pilot topology has no database HA or cross-region failover. No inventory
stock deduction, recurring service generation, automatic contract expiry or
post-signature scope modification was added.

Follow [the release and recovery runbook](azure-pilot.md), the current
[workflow reference](workflow.md), and [ADR 0020](adr/0020-controlled-azure-pilot.md).
