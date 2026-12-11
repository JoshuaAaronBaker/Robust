# ADR 0020 — Controlled Azure pilot and dependable business records

Status: Accepted for implementation; cloud acceptance still requires IT rehearsal.
Date: 2026-12-07.

## Decision

Keep the existing Job aggregate and separate project/service workflows. Replace
checklist-derived phase inference with canonical project status. Keep one editable
worksheet and make the proposal its preview/frozen output. Preserve VP → PM
selection and Oscar → Ricardo → Tim → Ganim approval without administrative bypass.

Centralize active-account and job-access checks. Serialize worksheet/review,
purchase-order and billing mutations through the job row. Preserve review
baselines, prior approvals, document versions, work history and payment reversals.
A used client category cannot change its billable flag. No historical job is
silently converted to a service ticket.

Request changes resumes at the requesting reviewer only if the financial/scope
snapshot is unchanged. Other changes restart the entire chain. Accepted/sent
versions cannot be rewritten. Scope changes after signature are separate projects.

Freeze an approved proposal total before billing. Support capped progress/final
invoices, immutable PDF/number/date records, partial receipts, unpaid voids and
append-only reversals. Only Admin/GM bills. Closing work and settling money are
separate conditions. Preserve and account for historic payments without a new
deposit gate.

Store documents privately in Azure Blob Storage, authorize downloads against the
job, validate file signatures/size, and preserve checksums. SMTP sends have durable
pending/accepted/failed/uncertain records and unique document/recipient claims.
Never automatically resend an uncertain delivery or report missing SMTP as success.

Use one Node 24 / Next.js 16 container on App Service Linux, ACR immutable release
images, private PostgreSQL Flexible Server and private Blob Storage, Key Vault,
managed identity, and Azure Monitor. Staff sign in through single-tenant Entra;
explicit tenant/object-to-user links preserve application roles/assignments.
Pilot password/demo login is disabled. Local credentials remain available for dev.

Migrate once under a serialized protected release, with additive schemas and
separate test data. Application rollback switches image without reversing
business data. IT owns provisioning, operational access, backups, alerts, restore
rehearsals and incident response. Current Robust operations remain the fallback;
the app is the single invoice issuer for any pilot job using real invoices.

## Consequences and superseded decisions

This supersedes the material-only/two-editor portions of ADR 0001, checklist-driven
advancement in 0002, deposit gating in 0005, credentials-only deployment in 0007,
host-agnostic pilot deployment in 0010, and incomplete invoicing assumptions in
0012. ADRs 0016–0019 remain in force where consistent. Historical ADR text is
retained as decision history; the current workflow reference is authoritative.

Additive migration 0007 introduces identity links, document metadata, proposal
snapshots, review revisions, job history, billing records and outgoing state.
Existing records and accounts remain intact. No contract expiry, recurrence,
automatic inventory deductions or automatic billing conversion is introduced.
