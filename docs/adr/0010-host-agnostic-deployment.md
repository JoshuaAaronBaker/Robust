# Deployment is host-agnostic (portable Docker container)

The app ships as a self-contained Docker image (Next.js standalone output) that
runs on any container/Node host. The final hosting target is the client's choice
and may change over time — their own server, or a provider such as Render or AWS.
We therefore avoid coupling to any single provider's proprietary services.

## Why this shaped other decisions

- Auth uses self-hostable Auth.js, not a managed SaaS (ADR 0007).
- PDF uses `@react-pdf/renderer`, avoiding a Chromium dependency that would
  complicate portability (ADR 0009).
- The Postgres connection is via `DATABASE_URL`, so the database can be local,
  managed, or cloud without code changes.

## Note

A static-site builder like Squarespace cannot run a Next.js server app. Portable
targets are container/Node hosts (own server, Render, Railway, AWS, Fly, etc.).
