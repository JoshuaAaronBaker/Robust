# Backend: Next.js Route Handlers + Server Actions; ORM: Drizzle

The app is a single Next.js (App Router) deployable — no separate Express server.
Server-side logic lives in Route Handlers and Server Actions. Data access uses
**Drizzle ORM** over the existing node-postgres (`pg`) Pool in `lib/db.ts`, with
`drizzle-kit` for migrations.

## Considered and rejected

- **A separate Node/Express REST API** — rejected; it would mean two deployables,
  a duplicated auth layer, and a network hop for no benefit, since nothing
  consumes the API outside the Next app. A future scheduled-job need is a worker,
  not a reason for Express.
- **Prisma** — a fine alternative with higher-level DX, but rejected in favor of
  Drizzle: the schema is relational and report-heavy (CIP/CapEx roll-ups,
  billable aggregates), Drizzle is SQL-first and drops to raw SQL easily, reuses
  the existing `pg` Pool, and adds no codegen step.
