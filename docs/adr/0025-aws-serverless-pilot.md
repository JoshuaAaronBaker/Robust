# AWS serverless pilot

Robust IT selected AWS for its testing environment. Preserve the existing job,
service/CIP, approval and billing model while adding environment-selected cloud
integrations. Local development and the existing Azure path remain available.

- Package the Next.js application with OpenNext on ARM64 Lambda behind CloudFront.
  Render business pages dynamically, disable shared incremental page caching,
  and keep a DynamoDB tag cache for revalidation. Authenticate origin requests
  using a private CloudFront header before invoking Next.js. This supports browser
  Server Actions without requiring clients to sign Lambda requests.
- Use Drizzle's AWS Data API driver with the existing schema and transaction/row
  locking boundaries. Retry only explicit database-resuming failures. Migrations
  run through a private, serialized operator with a transaction advisory lock and
  journal checksum checks before application deployment.
- Use private versioned S3. Direct-upload tickets bind actor, job, purpose, type,
  size and expiry. Validate bytes in the authorized business action and store a
  separate immutable object. Downloads authorize each request before issuing a
  short-lived signed URL. Staging objects expire; business documents do not.
- Use invitation-only Cognito with explicit issuer/subject links to active app
  users. Existing identity columns hold Cognito issuer/subject or Entra
  tenant/object IDs. No automatic email linking or hosted password/demo fallback.
  IT provisions invitations; application admins maintain roles/capabilities.
- Use SES with one explicit send attempt and the existing persisted delivery
  outcomes. Configuration/identity errors remain visible. No automatic uncertain
  resend is introduced.
- Use CDK and GitHub OIDC, with independent foundation/application stacks,
  migrations before app updates, and a protected manual release. Aurora can pause
  at zero ACUs; no database-polling warmers or NAT gateway are provisioned.

This package targets us-east-1 and an existing Route 53 zone. Cloud acceptance,
cost measurement, restore rehearsal and operational approval are required after
IT deploys it. Budget notifications are not a guaranteed spending cap. Details,
limitations and rollback instructions are in `docs/aws-pilot.md`.
