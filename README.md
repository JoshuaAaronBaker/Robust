# Robust / RAVE

Order and service management for Robust Audio Visual Engineering. Next.js 16,
React 19, Auth.js, Drizzle and PostgreSQL; Node.js 24. Projects and non-billable
service tickets have separate lifecycles within the Job aggregate.

- [Hosting evaluation — start here](docs/hosting-evaluation.md)
- [Staff quick start](docs/quick-start.md)
- [Domain glossary](CONTEXT.md)
- [Daily workflow](docs/workflow.md)
- [Azure pilot and recovery runbook](docs/azure-pilot.md)
- [Pilot architecture decisions](docs/adr/0020-controlled-azure-pilot.md)

## Local development

Use Node 24 and a separate local PostgreSQL database. Copy `.env.example` to
`.env.local`, set a local `DATABASE_URL` and a random `AUTH_SECRET`, then run
`npm ci`. Apply migrations with `DATABASE_URL` exported and
`node scripts/migrate.mjs`. The migration command deliberately does not load an
environment file. Run `npm run dev` for port 3000.

`npm run db:seed` and `npm run db:seed:demo` are local-development-only helpers.
Never point them at pilot data. Stage options can be configured through the admin
UI. Reviewers must be assigned explicitly to Oscar → Ricardo → Tim → Ganim.
Local files live in `.data/documents`; keep that directory outside source control.
SMTP must be configured to send; missing configuration is a visible failure.

## Isolated checks

Create a disposable database named `robust_test` (or `robust_test_<suffix>`).
Set `TEST_DATABASE_URL` in `.env.test.local`; tests refuse other database names
and never load the development database configuration. Apply migrations to that
explicit test URL first. A local convenience server is available with
`node scripts/test-database.mjs`; it prints its temporary connection-file path.

Run `npm run lint`, `npm run typecheck`, and `npm test`. Browser tests require a
production build made with the test database, `DEPLOYMENT_ENV=test`,
`NEXT_DIST_DIR=.next-test`, and a test-only `AUTH_SECRET`. Then run
`npx playwright install chromium` and `npm run test:e2e`. Tests launch the
standalone app on port 3100 and create dedicated test users; they do not reuse
port 3000. `PLAYWRIGHT_EXECUTABLE_PATH` optionally selects an installed Chromium.

`node scripts/test-restore.mjs` rehearses logical backup/restore against the test
database only; it requires matching `pg_dump`/`pg_restore` on PATH (or
`POSTGRES_BIN`). It leaves a uniquely named restored test database and backup
for inspection. Azure point-in-time restore is a separate mandatory pilot gate.

## Release

This repository is available for Robust's code and hosting review. Publishing
it on GitHub does not deploy the application or copy the local database and
uploaded documents. Hosting has not been selected; the Azure setup below is
the currently implemented deployment option, not a requirement for the final
hosting decision. See the hosting evaluation for the changes another host needs.

The GitLab pipeline gates immutable application and migration images on lint,
types, database regressions, browser tests, and a runtime dependency audit.
A protected manual release runs migrations and deployment under one release
lock. Read the runbook before enabling the pilot. No demo data, passwords,
uploads, or local environment files belong in the release image.
The GitLab pipeline does not run on GitHub; GitHub Actions checks and deployment
must be configured before using GitHub as the release system.
