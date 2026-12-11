# Controlled Azure pilot runbook

Status: local implementation checks recorded in [pilot-verification.md](pilot-verification.md); **not a deployed or accepted pilot**. Robust IT must complete the cloud rehearsals and sign off the
acceptance record before real business records become authoritative.

## Ownership and prerequisites

IT supplies the subscription/resource group, approved region, unique resource
prefix, single Microsoft tenant, app registration, approved staff list and object
IDs, DNS/domain, SMTP sender/relay, and named release, recovery and finance owners.
Use a dedicated pilot resource group, database and storage account. Development,
automated-test and pilot resources must be separate. Never seed or test pilot data.

Use a single-tenant Entra app registration, Web redirect URI
`https://<app-host>/api/auth/callback/microsoft-entra-id`, and scopes
`openid profile email`. Require assignment on its enterprise application; assign
only approved pilot staff. Apply IT's MFA/Conditional Access policy. Keep the
issuer tenant-specific, not `common` or `organizations`. The application also
requires an active tenant/object identity link; email alone never grants access.

Provision approved identities from a trusted private-network operator host with
`DATABASE_URL` set explicitly:

```sh
node scripts/provision-pilot-user.mjs staff@example.org 'Staff Name' employee TENANT_UUID OBJECT_UUID
```

For existing users set `EXISTING_USER_ID` to the verified application account ID;
the script refuses silent email-based linking. Configure roles/capabilities and
the four reviewer assignments through the admin UI. Keep an approved recovery
admin identity. Azure password and demo logins are disabled; dev accounts remain
in the database but cannot authenticate in pilot mode.

## Infrastructure

`infra/azure/main.bicep` provisions App Service Linux S1, ACR Basic, private
PostgreSQL Flexible Server 16, private Blob Storage, managed identity, Key Vault,
Log Analytics, Application Insights and an HTTP-error alert. Database backups and
Blob soft-delete/version retention are 35 days. This pilot uses one instance and
no database HA; it is not a zero-downtime or disaster-region design.

The VNet has separate App Service, database and private-endpoint subnets. The
self-hosted GitLab release runner must reach the private database and Blob DNS
through this VNet/peering. Scope its federated deployment identity to the pilot
resources and required roles; do not use a subscription owner credential in CI.
The app identity gets ACR pull, Blob data access and Key Vault secret access.
Database password and SMTP/Entra secrets are Key Vault references; no secret is
baked into an image. Key Vault purge protection is enabled.

IT prepares a private parameter file or Key Vault-backed deployment parameters.
Required parameters: `prefix`, `location`, `imageTag`, `tenantId`, `entraClientId`,
`entraClientSecret`, `authSecret`, `databasePassword`, `databaseUrl`, `smtpHost`,
`smtpPort`, `smtpUser`, `smtpPassword`, `smtpFrom`, `alertEmail`.
`databaseUrl` must use the provisioned `<prefix>-db.postgres.database.azure.com`,
database `robust`, user `robustadmin`, the same database password (URL-encoded),
and `sslmode=require`. Validate the region/SKU and network address ranges with IT.
Never commit a populated parameter file or print secrets into a job log.

Run `az bicep build --file infra/azure/main.bicep`, then a resource-group deployment
`what-if` with those parameters before deployment. The bootstrap image may be
unavailable until ACR exists: provision infrastructure, build/push the selected
commit images, migrate the empty database, then start/verify the app. This initial
unavailability is expected; do not admit testers until checks pass. Subsequent
releases use GitLab, not an arbitrary latest image.

Set custom DNS/TLS and update AUTH_URL/Entra redirect URI together if using a
custom domain. Verify Key Vault references resolve and managed identity can read
private blobs before enabling document creation. Do not use storage account keys,
public containers, or container-local document storage in Azure.

## Release procedure

1. Preserve the prior deployed commit/image and migration journal; take a verified
   recovery point. Review additive migration SQL and compatibility with both old
   and new application versions. Confirm no production secrets in image context.
2. Run CI verification against disposable PostgreSQL 16: lint, types, dependency
   audit, migration from empty, production build, browser checks and regressions.
   A separate local embedded PostgreSQL check is supplemental, not a replacement
   for the CI PostgreSQL 16 run.
3. Configure protected GitLab variables: `AZURE_DEPLOY_CLIENT_ID`,
   `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_REGISTRY`, `AZURE_VAULT`,
   `AZURE_RESOURCE_GROUP`, `AZURE_APP`. Configure OIDC federation for the exact
   protected project/ref with audience `api://AzureADTokenExchange`.
4. Use the `robust-azure` trusted runner with Azure CLI, Bicep, Docker, Node 24 and Playwright Chromium system dependencies.
   It must have private-network access. Protect the `pilot` environment and
   restrict release approval to named operators. Enable GitLab prevention of
   outdated deployment jobs and cancel superseded pipelines before approving.
5. CI builds `robust:<commit SHA>` and `robust-migrate:<commit SHA>` in ACR. Retain
   known-good images; do not overwrite or delete a deployed SHA tag. The container
   verification job runs that actual image against disposable PostgreSQL 16,
   executes browser checks, and rehearses pg_dump/pg_restore before release.
6. Approve the single serialized release job. It obtains the database URL from
   Key Vault, runs `scripts/migrate.mjs` once under a PostgreSQL advisory lock,
   then changes the App Service image and checks readiness/login/logo. Migrations
   are not part of app startup. A migration failure must stop deployment.
7. Verify Entra login as each pilot role; disabled/unassigned staff must fail.
   Exercise an authorized document download and an unauthorized one, restart the
   app and download again. Send a designated test document to an approved real
   recipient and inspect provider/delivery history. Do not send real invoices as
   a smoke test. Record image SHA, migration journal, results and release owner.

The readiness route checks database connectivity and required billing schema;
it is not a full Entra/Blob/SMTP test. Startup refuses missing pilot settings and
unresolved Key Vault references. A green readiness route alone is not acceptance.

### Existing data and uploads

Back up the existing database and uploads together. Restore a copy into an
isolated rehearsal environment first and run additive migrations there. Never
use `db:push` or demo seeds as a migration strategy. Inspect preexisting sent/signed
proposals: they lack the new immutable proposal snapshot and cannot safely be
billed by guessing a historical approved amount. Keep those jobs in the existing
operational process until finance verifies a separate migration procedure.

On the trusted migration host, retain the old `public/uploads` tree and configure
the destination database and Blob managed identity. Run
`npx tsx scripts/migrate-uploads.ts` with those environment values explicitly set.
It copies recognized proposal/Client PO references, records checksums and updates
references conditionally. It does not delete originals. Verify every referenced
file downloads through `/documents/<id>` and reconcile counts before release.
Legacy `/uploads/...` requests are authorization-gated during transition; uploaded
files are excluded from the release image. Keep the original archive until
recovery/retention sign-off.

## Rollback and incident handling

If the release health or business check fails, stop new work and record the
failure. Switch App Service back to the previously verified SHA image and restart.
Do **not** reverse migrations, discard payments or restore over newer business
data to make old code start. If the old image is incompatible with the additive
schema, keep access paused and deploy a forward fix. Reconcile invoices and
provider sends performed during the failed release before reopening.

For uncertain or abandoned pending email records, inspect SMTP provider logs by
recipient/time/document reference. Never automatically retry. A confirmed missing
send requires an operator-reviewed audited remediation; accepted means only
provider acceptance. Investigate failed sends and expired sender credentials.

Monitor App Service HTTP/console logs and 5xx alert delivery. Application Insights
is provisioned but distributed tracing is not yet instrumented; do not assume
that an empty Insights view proves health. Add/check availability alerts for the
pilot hostname and database/storage capacity alerts as part of cloud acceptance.
Never log passwords, tokens, connection strings, document bytes or full client
messages. Limit log access and retention to IT policy.

## Restore rehearsal — mandatory before pilot acceptance

1. Choose a known test job/invoice/document and record its identifiers, balances,
   timestamps and SHA-256. Verify the recovery owner can access backup operations.
2. Restore PostgreSQL to a **new isolated server** at a recorded point in time.
   Retain the production server unchanged. Attach the restored server to the
   rehearsal network and use separate app settings. PostgreSQL's configured
   retention is 35 days; Azure restore creates a separate server.
3. Restore/copy the referenced Blob versions into a separate private rehearsal
   container. Preserve every metadata storage key and verify SHA-256. Database
   recovery and document recovery must refer to compatible points in time.
4. Start the same immutable application image against these restored resources.
   Keep SMTP disabled, password/demo login disabled and access restricted to the
   recovery operators; never let a restore send client messages.
5. Verify user links/roles, projects, services, review history, issued invoice
   numbers/PDFs, payments/reversals and balances. Compare recorded values and
   download checksums. Pending/uncertain sends must remain non-retrying.
6. Record restore duration, recovery point, evidence, missing data (if any), and
   owner sign-off. Practice the decision to recover/cut over without duplicating
   invoices. Remove rehearsal resources only after retaining evidence.

The local `test-restore.mjs` provides a logical dump/restore check, requiring
matching PostgreSQL client tools. It does not verify Azure PITR, private DNS,
managed identities or Blob version restoration. Those cloud checks remain required.
Document writes that outlive a rolled-back DB transaction may leave unreferenced
private blobs; retain them until the database recovery window expires, then have
IT reconcile before deletion. Never automatically delete solely on a current DB
lookup, as older recovery points may reference them.

## Supervised pilot acceptance

Record tester, time, job/reference, result and evidence for each scenario:

- Employee creates service ticket; PM/admin covers it; employee records actual
  work, waits/resumes, completes; authorized reviewer reopens with reason.
- VP selects PM; worksheet includes both discounts/tax/shipping; four sequential
  reviewers complete corrections and final review; no unavailable-reviewer bypass.
- Dashboard/tracker/next action agree; checklist stamps cannot complete work.
- Disabled/unrelated users cannot read/edit/approve/download; Finance and reviewer
  capability boundaries hold. In Azure credentials and unlinked Entra users fail.
- Simultaneous edits, stale forms and repeated issue/payment/send clicks cannot
  change approved documents, duplicate records or overcharge/overpay.
- Client signs; PO requirement is satisfied; work is explicitly authorized and
  completed; progress/final invoices and partial payments reconcile exactly.
- Issued/signed PDFs remain unchanged; documents survive restart/redeployment;
  SMTP failure is visible and uncertain delivery cannot be retried automatically.
- Backup restore and application rollback rehearsals succeed; alerts reach named
  owners; production-container browser tests pass on the release image.

For real pilot invoices, finance designates this app the **single issuer for that
job** and reconciles invoice/payment references into existing accounting. Do not
issue the same charge in both systems. Retain the current Robust workflow as the
operational fallback and document how open pilot balances are handed back.

References: [App Service containers](https://learn.microsoft.com/en-us/azure/app-service/configure-custom-container),
[PostgreSQL backup/restore](https://learn.microsoft.com/en-us/azure/postgresql/backup-restore/concepts-backup-restore),
[Blob security](https://learn.microsoft.com/en-us/azure/storage/blobs/security-recommendations).
