# Hosting overview for Robust IT

AWS is the selected pilot target. Use [the AWS pilot deployment and testing
guide](aws-pilot.md) for the actual setup commands, staff invitations, release
checks and recovery procedure. Publishing this repository does not deploy an
account or transfer the developer's database/documents.

## Application and hosting requirements

Robust / RAVE manages billable projects, non-billable service tickets and CIP
contract work. The [staff guide](quick-start.md), [workflow](workflow.md) and
[glossary](../CONTEXT.md) describe the business process.

| Requirement | AWS pilot implementation |
| --- | --- |
| Application | Node.js 24 / Next.js 16 / React 19, packaged with OpenNext for ARM64 Lambda. |
| Web access | CloudFront, an ACM certificate and an existing Route 53 hosted zone. Staff pages are not cached. |
| Database | Aurora PostgreSQL Serverless v2 via Drizzle's RDS Data API driver; minimum zero ACUs and a configurable capacity ceiling. |
| Documents | Private versioned S3, direct browser uploads with user/job authorization, validated immutable copies and short-lived authorized downloads. |
| Staff identity | Invitation-only Cognito, explicitly linked to approved active application accounts. |
| Email | SES and an approved sender; visible failed/uncertain delivery outcomes. |
| Deployment | AWS CDK and GitHub Actions with verification, a protected manual deployment, migrations before application release, and versioned source artifacts. |
| Configuration | Secrets Manager for credentials/session secrets; SSM for non-secret inventory. |
| Operations | Logs, alarms, budget notifications, database backup retention and document versioning. Live restore and rollback rehearsals remain acceptance requirements. |

A small on-demand DynamoDB table supports Next.js tag revalidation. No NAT
gateway, scheduled warmers or regular database health polling are included.
The first package targets us-east-1; review regional requirements before deployment.

## Cost and availability

Automatic pause reduces idle database compute costs; it does not eliminate
storage, DNS or other charges. Database wake-up can delay the first request.
Measure actual capacity, latency and monthly usage before choosing permanent
limits. The default budget alert is not a hard spending cap, and the configured
capacity ceiling can cost more than that alert threshold under sustained use.

The pilot has one database writer and no dedicated failover reader. It is a
controlled testing environment, not a guarantee of uninterrupted production
service. Recovery expectations and operational ownership must be agreed with IT.

## What IT supplies

- An approved AWS account/operator role and regional approval.
- An existing public Route 53 hosted zone and pilot hostname.
- Approved sender, SES access and test recipients.
- Named administrators, employees, PMs, four reviewers and Finance testers.
- Release/recovery owners and a GitHub environment reviewer.

Development can continue while Robust tests a separately deployed release.
Development, automated testing and pilot environments use separate databases and
storage; routine pushes do not automatically change the pilot.

Local development continues with PostgreSQL, password accounts and filesystem
documents. Existing Azure deployment files remain available as an alternative.
Microsoft federation into the AWS sign-in flow is not configured in this first
package. Existing business records require a separate reviewed import; local demo
seeds must never be run against the hosted pilot.
