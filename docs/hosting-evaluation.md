# Hosting evaluation for Robust IT

This repository contains the application source and its change history so Robust
can evaluate hosting and maintenance. It is not a live demonstration, a database
backup, or a completed production deployment. Hosting has not been selected.

## What the application does

Robust / RAVE manages billable projects, non-billable service tickets, and CIP
contract work. It includes employee assignments and assessments, worksheets,
management reviews, client proposals, purchase orders, invoices and payments,
and actual labor and material tracking. CIP work also tracks allotted hours.

Start with the [staff guide](quick-start.md), [workflow](workflow.md), and
[domain glossary](../CONTEXT.md) to review the business process.

## Services the host must provide

| Requirement | Current implementation |
| --- | --- |
| Application server | Node.js 24, Next.js 16 and React 19; a Dockerfile produces a standalone Linux container listening on port 3000. This requires a running server, not static website hosting. |
| Database | PostgreSQL accessed through `DATABASE_URL`; local development and CI use PostgreSQL 16. Drizzle migrations are included. |
| Private document storage | Uploaded PDFs/images and issued documents must persist across releases and be accessible only through authorized application downloads. Production currently uses Azure Blob Storage. |
| Staff sign-in | Auth.js with Microsoft Entra ID for the pilot, explicitly linked to approved application users. Local password accounts are for development. |
| Outgoing email | An SMTP service and an approved sender for explicit client document delivery. Missing configuration produces a failure. |
| Operations | HTTPS/domain configuration, secret management, logs and alerts, database and document backups, retention, and a verified recovery process. |
| Releases | Separate development, test and pilot resources; automated checks; a controlled migration step; versioned application releases and rollback procedures. |

Actual capacity and cost depend on concurrent users, document volume, retention,
availability requirements, and who operates the environment. No production load
test or hosting capacity guarantee is implied by this repository.

## Portability and current Azure dependencies

The application server and PostgreSQL connection are portable. Azure-specific
infrastructure is in `infra/azure/main.bicep`, with a runbook in
[azure-pilot.md](azure-pilot.md). Another host needs these adaptations:

- **Documents:** `lib/storage/documents.ts` requires Azure Blob Storage in
  production. Its filesystem fallback is for development/tests. Add and test
  an alternative private storage provider or a deliberately supported durable
  filesystem implementation before deploying without Azure storage.
- **Startup checks:** `instrumentation.ts` requires Azure storage and Microsoft
  sign-in configuration for the pilot. Update these checks to match the chosen
  services while retaining required configuration validation.
- **Identity:** Microsoft sign-in can remain a separate service when application
  hosting changes. Configure its credentials, tenant, redirect URL and approved
  users for the selected environment. A different identity provider requires
  application changes and access-control regression checks.
- **Automation:** `.gitlab-ci.yml` contains the current checks and Azure release
  jobs. GitHub does not execute this file. Add GitHub Actions or the chosen
  platform's equivalent before relying on automated releases from GitHub.
- **Operations:** Replace Azure-specific secret, monitoring and backup setup
  with the selected host's equivalents and rehearse recovery there.

Do not set `DEPLOYMENT_ENV=test` to bypass production storage or sign-in
requirements. The included Docker Compose file is a local-development aid,
not a ready-to-use production deployment.

## What Robust IT should decide

1. Whether to use a managed application platform or an internally operated
   server/container environment, and who will maintain it.
2. Where PostgreSQL and private documents will live, including backup retention
   and recovery expectations.
3. Whether staff will use their Microsoft accounts and who approves app access.
4. The application domain, email sender and permitted network access.
5. Who owns releases, monitoring, support, and the pilot go-live decision.

Development can continue while Robust tests a separately deployed, pinned
release. Use separate databases and document storage; publishing a development
commit should not automatically change the pilot.

## Evaluation and release status

See [README.md](../README.md) for local setup and isolated checks, and
[pilot-verification.md](pilot-verification.md) for acceptance and verification
notes. Infrastructure deployment, recovery rehearsal and supervised business
acceptance must be completed on the chosen platform before operational use.

Only source code and tracked documentation are published here. Local environment
files, runtime uploads and the application's database are not included. Demo
credentials in seed scripts are for isolated local development and must never
be used for a hosted business environment.
