# AWS pilot: deployment and testing handoff

This is the deployment path for Robust IT. The repository includes the AWS
integrations and infrastructure, but no AWS account has been deployed or verified
by the development team. Complete the cloud acceptance checks below before
inviting operational use. Start with disposable pilot jobs and approved test
recipients; keep Robust's current business process as the fallback.

## What is deployed

| Component | Implementation |
| --- | --- |
| App | Next.js packaged by OpenNext; ARM64 Lambda, Node 24, 2 GB memory, 60-second timeout, maximum five concurrent invocations. |
| Web entry | CloudFront, HTTPS certificate in ACM, and a Route 53 record for the pilot domain. Only immutable static assets are cached. |
| Database | Aurora PostgreSQL Serverless v2, one writer, minimum 0 ACUs, default maximum 1 ACU, auto-pause after five idle minutes. Private isolated subnets, no NAT gateway. |
| Database access | RDS Data API with IAM and a generated database secret in Secrets Manager. No persistent application database connections. |
| Documents | Private, versioned S3 bucket. Browser uploads use short-lived, user/job-bound signed upload policies; validated bytes are copied into separate immutable document objects. Downloads require job authorization before a 60-second signed link is issued. |
| Staff identity | Invitation-only Cognito user pool, authorization-code flow with PKCE, and an explicit issuer/subject link to an active application account. No self-registration or hosted demo-password login. |
| Email | SES API with an approved sender. Existing delivery history and uncertain-send protection remain in use. |
| Secrets/configuration | Secrets Manager for database/session/origin secrets; SSM for non-secret deployment inventory. Database Data API requires Secrets Manager. |
| Next.js revalidation | Small on-demand DynamoDB tag table for OpenNext. Business pages render per request; no shared page/data cache or background revalidation queue. |
| Operations | CloudWatch logs retained 30 days, Lambda error/throttle alarms, email notifications and a tagged AWS Budget. No scheduled warmers or periodic database health polling. |
| Delivery | CDK TypeScript, GitHub verification, and a manual protected AWS deployment workflow. |

The initial package targets **us-east-1** so CloudFront's certificate, application,
email and data services have a straightforward deployment configuration. Review
regional/data-residency requirements with Robust before selecting it. Supporting
another region requires adjusting certificate placement and checking service and
engine availability.

Auto-pause saves compute while idle but can delay the first request as the
DB resumes. Only an explicit `DatabaseResumingException` is retried; uncertain
writes and emails are not automatically replayed. Storage and other service
charges continue while the database is paused. The budget is an alert, **not a
spending cap**; at continuous use, even the default one-ACU ceiling can exceed
$50/month. Measure costs during the pilot and do not rely on temporary free tiers.

## IT prerequisites

Provide:

- An AWS account and an operator role permitted to bootstrap CDK and create the
  listed resources. Use your organization's approved AWS CLI/SSO credentials.
- An existing **public Route 53 hosted zone** and a pilot hostname in that zone,
  for example `pilot.company.com`. Public DNS must delegate to that hosted zone.
- A sender address in that zone and an operations alert email address.
- Node.js 24, npm, Git, and AWS CLI v2 on the deployment machine. CDK is included
  in the project's npm dependencies. Docker is not required for this deployment.
- GitHub administration rights if enabling the automated deployment workflow.

The stack creates SES domain verification/DKIM records in the hosted zone.
Confirm verification and request SES production access in **us-east-1** before
sending to unverified recipients. While SES is in its sandbox, verify each test
recipient. Cognito invitations use Cognito's default email service and its quota;
move that to your approved SES configuration if the pilot exceeds the quota.

## First deployment

Use a **fresh checkout** without local `.env` files. Building in the developer's
working directory is intentionally rejected to keep local configuration out of
the hosted package.

```sh
git clone https://github.com/JoshuaAaronBaker/Robust.git
cd Robust
npm ci
cp infra/aws/context.example.json cdk.context.json
```

Edit `cdk.context.json`:

- `name`: keep `robust-pilot`, or choose one stable name for this environment.
- `domain`, `hostedZoneId`, `hostedZoneName`: the approved pilot DNS settings.
- `sender`, `alertEmail`: the sender and operations contact.
- `githubRepository`: the repository allowed to deploy.
- `postgresVersion`: confirm the proposed Aurora PostgreSQL 16 minor version is
  available with Data API and auto-pause in the account/region. Change this value
  to another supported 16.x version when necessary.
- `maxAcu` and `monthlyBudget`: reviewed capacity ceiling and alert budget.
- If the account already has a GitHub OIDC provider, add `oidcProviderArn` with
  its ARN. Otherwise the stack creates one. Do not create a duplicate provider.

The context file contains environment-specific identifiers and is ignored by Git.
Never add passwords, access keys or other credentials to it.

Authenticate using IT's approved process, then verify the destination account:

```sh
aws sts get-caller-identity
```

Build and review infrastructure before provisioning:

```sh
npm run aws:build
npm run aws:check
npx cdk bootstrap aws://YOUR_ACCOUNT_ID/us-east-1
CDK_DEFAULT_REGION=us-east-1 npm run aws:synth
CDK_DEFAULT_REGION=us-east-1 npx cdk diff
```

Review the proposed IAM permissions and resource creation. CDK's bootstrap roles
are powerful; IT should apply its approved permissions boundaries and deployment
policies. This package's GitHub role can assume the standard CDK roles in the
selected account/region, invoke the operator, and read this pilot's stack outputs.
Use a dedicated pilot account or review the bootstrap role scope before adoption.

Then deploy:

```sh
npm run aws:deploy
```

The release script performs these steps in order:

1. Deploy the foundation: database, private storage, identity, secrets, monitoring,
   and a private operator Lambda.
2. Invoke the operator to apply the checked-in SQL migrations. A database
   transaction/advisory lock and migration hashes protect the migration journal.
   Failure stops the release before the application is deployed.
3. Deploy the application, static assets, certificate, CloudFront and DNS.
4. Run one database readiness check at the public URL.

DNS/certificate validation and Aurora creation can take time. A successful release
and green readiness response are not substitutes for the acceptance tests below.
The operator has no public URL and can only be invoked by authorized AWS IAM users.

## Invite the first administrator and pilot staff

Create a private JSON file **outside the repository**, for example
`/tmp/robust-admin.json`, containing approved staff information:

```json
{
  "operation": "provision",
  "email": "approved-admin@company.com",
  "name": "Pilot Administrator",
  "role": "admin",
  "approver": true,
  "finance": true
}
```

Invoke the invitation tool from the checkout:

```sh
npm run aws:operator -- /tmp/robust-admin.json
```

The tool creates the Cognito account without emailing first, commits its explicit
application identity link, then requests an email invitation. The staff member
opens the pilot URL, chooses **Staff sign in**, and uses the invitation to set
their password. No plaintext password is supplied to the app or stored in Git.

Repeat with an approved email and name for each employee, PM, Finance user and
reviewer. Valid roles: `admin`, `general_manager`, `project_manager`, `employee`.
Use `approver: true` for the four reviewers. Use an Admin/GM for billing actions;
Finance capability also grants the relevant purchasing access.

Rerunning a successful provisioning request does not overwrite existing roles or
send another invitation. If invitation delivery failed after the identity was
created, use `operation: "resend-invite"` with the same email/name/role. Resending
is explicit and only works while the user is awaiting their first password change.
A preexisting application email requires the verified `existingUserId` in the
request; the tool never silently links accounts by email.

For this pilot, IT sends invitations with the operator. App administrators manage
roles, capabilities and active status on **Staff**. Deactivating an application
user removes their application access even if their Cognito session still exists.
Cognito MFA supports authenticator apps; IT should select and enforce its policy.

## Configure the first test workflow

As the administrator:

1. Configure client categories, project categories, vendors and assessment
   checklist options in Settings. This hosted pilot starts with an empty business
   database; local demonstration seeds are not run against it.
2. Invite four separate reviewer accounts with Approver capability. In
   **Settings → Approval chain**, assign Oscar → Ricardo → Tim → Ganim before
   submitting any estimates. Reviewer labels do not create staff accounts.
3. Create approved test clients and jobs. Assign the PM and responsible employee.
4. Test the [daily workflow](workflow.md), including service coverage and CIP
   hour allotments, with the appropriate staff accounts.
5. Confirm approved test email recipients and sender verification before sending.

## GitHub releases after bootstrap

In repository settings create an environment named **`aws-pilot`**. Require an
IT/release reviewer and restrict deployments to `main`.

Set these environment variables:

- `AWS_ROLE_ARN`: the foundation stack's `GitHubRoleArn` output.
- `AWS_PILOT_CONTEXT`: the full contents of the reviewed `cdk.context.json`.

Retrieve outputs in the AWS console or:

```sh
aws cloudformation describe-stacks --stack-name robust-pilot-foundation --region us-east-1
```

Run **Actions → Deploy AWS pilot → Run workflow** on `main`. Tests and browser
checks run on an isolated PostgreSQL 16 service before the protected deployment
job requests approval. Deployment uses GitHub OIDC, not saved AWS access keys.
The workflow serializes releases and does not cancel a migration in progress.
Routine pushes run verification only; they do not change the pilot automatically.

Record the deployed commit SHA and stack outputs. Do not run competing manual
releases while the GitHub deployment is active.

## Required cloud acceptance checks

Record the tester, commit, results and relevant CloudWatch evidence:

- Invited employees can sign in; unlinked identities and deactivated accounts
  cannot access jobs, actions or documents. All four reviewers approve in order.
- A new billable job completes assessment, worksheet/PM review, corrections,
  approvals, client acceptance, purchasing, work, invoices and payments. Totals
  and both discounts reconcile with issued PDFs.
- Service tickets complete coverage review, work, waiting/resume and completion;
  CIP labor reduces the correct hour allotment without exposing employee costs.
- Simultaneous approvals, edits and invoice/payment requests do not duplicate
  records or alter approved documents. Test these against the real Data API;
  local protocol tests cannot certify AWS transaction behavior.
- A 10 MB valid document uploads directly to S3. Mismatched types, excessive size,
  expired upload tickets and other-user/job tickets fail. Changing a staged
  upload does not change an already issued/attached document.
- Direct S3 objects are private. Unauthorized app downloads fail. Authorized
  links expire and previously issued PDFs survive app redeployment unchanged.
- Direct access to the Lambda Function URL returns **403** without CloudFront's
  secret header. CloudFront does not cache staff pages, API results or PDFs.
- Server Action forms, signed uploads and PDF previews work through CloudFront.
  The origin header is configured privately and never returned to the browser.
- After an idle interval the database reaches 0 ACUs; the first login/job load
  resumes successfully without duplicate writes. Test real PDF generation and
  multi-user activity within the 60-second timeout. Do not promise instant wake-up.
- SES sends a designated test document, failed/uncertain deliveries are visible,
  and repeated clicks do not automatically resend uncertain deliveries.
- Accept the SNS alert email subscription, trigger a test alarm, and activate the
  `Application` cost-allocation tag for the tag-filtered budget. Verify budget
  notifications and inspect daily costs; alarms do not impose a hard cap.

## Recovery, updates and business data

The database, staff pool, secrets and document bucket are retained on stack
removal; database/pool deletion protection is enabled. Aurora backup retention is
35 days. S3 versioning is enabled; final business documents have no automatic
expiry. Abandoned `staging/` uploads expire after one day. CloudWatch logs last
30 days. Static assets are retained across releases to support open browser tabs.

Before accepting business use, rehearse Aurora point-in-time recovery into a
**separate cluster**, and recover matching S3 document versions into an isolated
bucket. Attach a restricted test app to the recovered resources with client email
sending disabled. Verify representative jobs, issued invoice totals, payments,
identity links and document checksums. Record recovery time and any data gap.
The local logical restore script does not verify Aurora/S3 recovery.

For each release retain the prior Git commit and review migration compatibility.
On application failure, deploy the prior application artifact/commit only after
checking it works with the current schema; do not rerun old migrations or reverse
business data. Keep staff access paused if compatibility is uncertain and deploy
a forward fix. Never restore an older database over newer invoices or payments
just to roll back application code. Retain build artifacts/commit provenance under
IT's release policy; validate a rollback during the pilot.

Existing development/business records are **not automatically transferred**.
For any later import, back up and rehearse database and document migration
separately, explicitly link staff identities, and reconcile historical signed
proposals and billing. Do not point local seed scripts or automated tests at this
pilot database.

For pilot jobs sending real invoices, designate one invoice issuer and reconcile
references with the existing accounting process to avoid duplicate billing.

## Deployment notes

- Function URL authentication uses a CloudFront-only secret header checked before
  Next.js handles a request. This avoids SigV4 request-body requirements for
  browser Server Actions. Restrict IAM access to distribution configuration and
  origin secrets; rotating the origin secret requires coordinated app and
  CloudFront updates. Evaluate stronger edge protections with IT if needed.
- Cognito staff login replaces Microsoft login for this initial AWS package.
  Existing local passwords and Azure/Entra integrations remain available in
  their respective environments. Federation to Microsoft can be added if IT
  requires it; it is not configured by this stack.
- No EventBridge warmers are deployed because they could defeat database sleep.
- Existing Azure documentation remains a reference, not the selected AWS setup.
