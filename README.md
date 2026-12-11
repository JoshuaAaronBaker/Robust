# Robust / RAVE

Robust / RAVE is a staff application for Robust Audio Visual Engineering. It
tracks billable projects from intake through assessment, worksheets, approvals,
client proposals, purchasing, installation, invoicing and payment. It also tracks
non-billable service tickets and CIP contractual work, including allotted hours,
actual labor and materials.

**Start here:** follow the local setup below to evaluate the application on your
computer. For a shared environment, read [Hosting the application](#hosting-the-application)
and the [hosting evaluation for Robust IT](docs/hosting-evaluation.md).

The GitHub repository contains source code and documentation. It does not include
an existing database, uploaded documents, or a running website. Hosting has not
been selected; Azure is the currently implemented deployment option.

## Technologies used

| Area | Technology and purpose |
| --- | --- |
| Runtime | **Node.js 24** and npm; use Node 24 to match the project and Docker image. |
| Application | **Next.js 16**, **React 19**, and **TypeScript**; server-rendered pages, server actions and API routes. |
| Interface | **Tailwind CSS 3** and reusable React components. |
| Database | **PostgreSQL 16** in the development/CI setup; **Drizzle ORM** and versioned SQL migrations. |
| Authentication | **Auth.js / NextAuth v5 beta**; password login for local development and Microsoft Entra ID for the pilot. Roles and assignments are enforced by the app. |
| Documents | **React PDF** generates proposals, purchase orders and invoices. Local development stores documents on disk; production currently requires private **Azure Blob Storage**. |
| Email | **Nodemailer**, installed under the `smtp-mailer` alias, sends through a configured SMTP service. |
| Packaging | **Docker**, using Next.js standalone output; the application container listens on port 3000. |
| Checks | **ESLint**, **TypeScript**, **Vitest** database tests and **Playwright** browser tests. |
| Existing deployment tooling | **GitLab CI** and **Azure Bicep**. GitHub Actions has not been configured. |

See [package.json](package.json) for dependency ranges and scripts.
[package-lock.json](package-lock.json) records the resolved versions used by `npm ci`.

## Run locally for evaluation

### 1. Install the prerequisites

Install these tools on the evaluation computer:

- **Git** to download the repository.
- **Node.js 24**, including npm.
- **Docker Desktop** on macOS/Windows, or Docker Engine with Compose on Linux.
  Start Docker before continuing.

Commands below use a macOS/Linux terminal or Windows WSL. Verify installation:

```sh
git --version
node --version
npm --version
docker compose version
```

`node --version` should report `v24.x.x`. Homebrew is not required; vendor
installers can be used. Windows users should run the commands in WSL with Docker
Desktop's WSL integration enabled.

### 2. Download the application and install its dependencies

```sh
git clone https://github.com/JoshuaAaronBaker/Robust.git
cd Robust
npm ci
```

Run all remaining commands from this repository directory.

### 3. Create the local configuration

On a fresh checkout:

```sh
cp .env.example .env.local
node -e "
const fs = require('node:fs');
const crypto = require('node:crypto');
const file = '.env.local';
const text = fs.readFileSync(file, 'utf8');
fs.writeFileSync(file, text.replace(
  'replace-with-a-random-value-at-least-32-characters',
  crypto.randomBytes(32).toString('hex')
));
"
```

This generates a private session secret without printing it. Do not overwrite an
existing `.env.local` when updating an installed copy. Keep it out of Git.

The supplied local settings are:

| Setting | Local value / purpose |
| --- | --- |
| `DATABASE_URL` | `postgresql://robust:robust@localhost:5433/robust` — matches the supplied Docker database. |
| `AUTH_SECRET` | The random value generated above; keep it stable across local restarts. |
| `AUTH_URL` | `http://localhost:3000` |
| `AUTH_MODE` | `password` |
| `DEPLOYMENT_ENV` | `development` |
| `DOCUMENT_ROOT` | Optional; defaults to `.data/documents` relative to the application directory. |

Previously exported environment variables take precedence over `.env.local`.
Use a fresh terminal or remove conflicting settings if this computer has been
used for another installation.

### 4. Start PostgreSQL

```sh
docker compose up -d db
docker compose exec db pg_isready -U robust -d robust
```

Wait until the second command reports **accepting connections**. Run it again if
the database is still starting. This creates a PostgreSQL 16 database on local
port **5433** with a persistent Docker volume.

For this local setup, start **only `db`** through Compose. The application runs
on your computer in step 7. Plain `docker compose up` also starts the production
app container, which requires different database addressing and production
storage configuration.

If IT supplies a separate local PostgreSQL installation, create a dedicated
empty database and update `DATABASE_URL` instead. The development seed scripts
require a database connection through `localhost` or `127.0.0.1`.

### 5. Apply database migrations and create a local administrator

```sh
node --env-file=.env.local scripts/migrate.mjs
npm run db:seed
npm run db:seed:stage-options
```

The migration command creates/updates the schema using the checked-in migrations.
`--env-file` is required here because the migration script does not load
`.env.local` itself. The seed commands load that file automatically.

The default **local-only** administrator is:

| Email | Password |
| --- | --- |
| `admin@robust.local` | `changeme` |

For a different local administrator, replace `npm run db:seed` above with:

```sh
npm run db:seed -- your-local-email@example.com 'YourChosenLocalPassword'
```

The seed skips an account that already exists; rerunning it does not reset its
password. Never use the published demo credentials in a shared or hosted system.

### 6. Optionally add demonstration data

For a new, disposable evaluation database:

```sh
npm run db:seed:demo
```

This adds sample clients, jobs, equipment, vendors and staff. **Rerunning it
replaces matching demo records**, including jobs for the sample clients. Do not
run it against a database containing work you want to retain.

All accounts below use the local demo password **`demo1234`**:

| Account | Use |
| --- | --- |
| `pat.rivera@robust.demo` | Administrator; also Approver and Finance. |
| `dana.cole@robust.demo` | General manager; also Approver and Finance. |
| `morgan.lee@robust.demo` | Project manager; also Approver. |
| `sam.patel@robust.demo` | Project manager with Finance access. |
| `alex.chen@robust.demo` | Employee. |

The script prints the full account list. Sample jobs are for exploration; create
a fresh job when testing the complete current workflow.

### 7. Start the application and sign in

```sh
npm run dev
```

Keep this terminal open and visit **http://localhost:3000**. Sign in using the
administrator from step 5 or a demo account from step 6.

In another terminal, check database readiness:

```sh
curl -fsS http://localhost:3000/api/health
```

Expected response: `{"status":"ok"}`. This checks database connectivity and a
required schema table; it does not verify email, sign-in or document storage.

### 8. Configure the workflow before testing approvals

As an administrator:

1. Open **Staff** (`/admin/users`) and create the needed employee, PM and reviewer
   accounts. Set roles and Finance/Approver capabilities as appropriate.
2. Create **four distinct active accounts with Approver enabled** for the
   Oscar → Ricardo → Tim → Ganim review sequence. The demo seed does not configure
   this chain and only supplies three accounts with Approver enabled.
3. Open **Settings → Approval chain** (`/admin/config/approvals`), assign all four
   reviewer accounts and save. Configure this before submitting a worksheet;
   existing submissions retain their assigned reviewers.
4. Review client categories, project categories, vendors and assessment checklist
   options in **Settings**, especially if you did not install demonstration data.
5. Create a fresh billable job, service ticket or CIP job and follow the
   [staff quick start](docs/quick-start.md) and [workflow reference](docs/workflow.md).

Missing reviewer configuration intentionally blocks approvals. An administrator
cannot skip the four required reviews.

## Email and local documents

Local evaluation works without SMTP, but attempts to send client documents will
show a failure until SMTP is configured. Use a test mailbox or approved test
recipients when evaluating delivery.

Add the required settings to `.env.local`, then restart the app:

```dotenv
SMTP_HOST=your-smtp-server
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-username
SMTP_PASS=your-smtp-password
SMTP_FROM="Robust <your-approved-sender@example.com>"
```

Use your provider's actual values. Port 587 uses STARTTLS; set `SMTP_SECURE=true`
for providers requiring TLS on connection, commonly port 465. User/password may
be omitted only if IT supplies a relay that does not require SMTP authentication.

Documents are stored in `.data/documents` locally, with metadata in PostgreSQL.
Keep both when preserving evaluation work. Neither is uploaded to GitHub. Do not
place business documents in the public source repository.

## Stop, restart and update a local installation

- **Stop the app:** press `Ctrl+C` in its terminal.
- **Stop the database:** run `docker compose stop db`.
- **Restart:** run `docker compose up -d db`, then `npm run dev`.
- **Preserve data:** retain the Docker database volume, `.data/documents` and
  `.env.local`. Do not run `docker compose down -v`; it deletes the database volume.

To update an evaluation checkout, stop the app, back up any work to retain, then:

```sh
git pull --ff-only
npm ci
node --env-file=.env.local scripts/migrate.mjs
npm run dev
```

Do not rerun the demo seed during routine updates. If Git reports local changes
or a divergent branch, resolve those before updating rather than forcing a reset.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `node`, `npm`, `git` or `docker` not found | Install the prerequisite and open a new terminal. Node must be version 24. |
| Cannot connect to Docker | Start Docker Desktop / Docker Engine. |
| Database connection refused | Run `docker compose ps` and the `pg_isready` command above. For the host-run app, use `localhost:5433`. |
| Port 5433 already in use | Stop the conflicting local database, or change the Compose host port and `DATABASE_URL` together. |
| Missing tables or health returns 503 | Apply migrations using the same `.env.local` as the application. |
| Login fails | Confirm the seed completed, use the matching credentials, and keep local `AUTH_MODE=password` and `DEPLOYMENT_ENV=development`. Existing accounts are not reset by seeding. |
| An approval is blocked | Configure four distinct active reviewer accounts before submitting; also verify job assignments and roles. |
| Private Azure storage is not configured | You are running production mode without its required storage. Use `npm run dev` for local evaluation; see hosted setup below for production. |
| Email delivery fails | Configure SMTP and an approved sender; missing configuration never counts as a successful send. |
| Port 3000 is occupied | Stop the other app before starting Robust. Keep the running URL and `AUTH_URL` consistent. |

## Hosting the application

A hosted installation needs a Node/container server, PostgreSQL, durable private
storage, staff authentication, SMTP, HTTPS, monitoring and backups. **GitHub Pages
or a static website host cannot run this application.**

The server and database are portable, but the current production implementation
has Azure dependencies. Production document storage requires Azure Blob Storage;
`DEPLOYMENT_ENV=pilot` also requires Microsoft Entra sign-in and validates the
pilot configuration at startup. Local disk storage and demo login are not a
ready-made hosted alternative. Do not use test mode to bypass these requirements.

IT and the developer should complete these steps for the selected host:

1. Provision separate pilot database/storage and application resources; keep
   development and automated tests isolated from pilot business data.
2. Configure a domain, HTTPS, protected environment settings and an approved
   staff sign-in provider. For the current pilot, provision Entra identity links
   using `scripts/provision-pilot-user.mjs` as described in the runbook.
3. Configure private document storage and SMTP. A non-Azure storage choice needs
   an implementation change plus document-access and recovery checks.
4. Build versioned application and migration images from the reviewed commit.
5. Apply migrations once with the release database configuration, then start the
   application container on port 3000 behind HTTPS. Do not seed demo data.
6. Verify all roles, workflow completion, document persistence, email delivery,
   backup restoration and rollback before allowing operational use.

The repository supplies separate Docker build targets:

```sh
docker build --target runner -t robust:review .
docker build --target migrator -t robust-migrate:review .
```

These commands build images only. IT must supply the runtime environment,
networking and service access. The migrator runs `scripts/migrate.mjs`;
application startup does not automatically migrate the database. Use immutable
release identifiers rather than the illustrative `review` tag for deployments.

The full current Azure instructions are in the
[Azure pilot and recovery runbook](docs/azure-pilot.md). For another host, use the
[hosting evaluation guide](docs/hosting-evaluation.md) to identify required changes.
The supplied Compose file is for local development, not a production deployment.

The existing `.gitlab-ci.yml` defines verification and Azure release jobs.
**GitHub does not run that pipeline.** GitHub Actions or equivalent release
checks must be configured before using GitHub as the deployment system.

## Development checks

Run source checks from the repository directory:

```sh
npm run lint
npm run typecheck
```

Database tests require a **separate disposable** PostgreSQL database named
`robust_test` or `robust_test_<suffix>`. Put its connection string in
`.env.test.local` as `TEST_DATABASE_URL`; never use the evaluation or pilot database.
Tests can delete and replace their test records.

Apply migrations to that test database with `DATABASE_URL` explicitly pointing
to it, then run `npm test`. Tests load `.env.test.local` automatically and refuse
non-test database names. `node scripts/test-database.mjs` can start a temporary
local test database and prints its connection-file path.

Browser tests additionally require a production build with the test database,
`DEPLOYMENT_ENV=test`, a test-only `AUTH_SECRET`, and `NEXT_DIST_DIR=.next-test`.
Run `npx playwright install chromium`, then `npm run test:e2e`. Playwright starts
the standalone test app on port 3100; it does not reuse the evaluation app on 3000.
See `.gitlab-ci.yml` for the full isolated verification sequence.

`scripts/test-restore.mjs` rehearses logical database backup/restore against the
test database only and requires matching `pg_dump`/`pg_restore` tools. It does not
replace a recovery rehearsal on the selected hosting platform.

## Further documentation

- [Hosting evaluation for Robust IT](docs/hosting-evaluation.md)
- [Staff quick start](docs/quick-start.md)
- [Daily workflow](docs/workflow.md)
- [Domain glossary](CONTEXT.md)
- [Architecture decisions](docs/adr/)
- [Azure pilot and recovery runbook](docs/azure-pilot.md)
- [Pilot verification and remaining acceptance work](docs/pilot-verification.md)
