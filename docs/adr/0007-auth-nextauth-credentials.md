# Auth.js (NextAuth v5): Credentials + database sessions, SSO-ready

Users authenticate with email/password provisioned by an Admin, implemented via
**Auth.js (NextAuth v5)** using the **Credentials provider** with **database
sessions stored in Postgres**. Our authorization model (Role + Capability +
Assignment — ADR 0006) lives in our own tables and is enforced in middleware and
route handlers; Auth.js only establishes *identity*, never *authority*. The
provider abstraction is kept clean so an OIDC provider (e.g. Azure AD) can be
added later without a rewrite.

## Considered and rejected

- **Hand-rolled JWT auth** — rejected; owning token issuance, refresh, rotation,
  and password hashing is security-critical code we shouldn't carry on a
  delivered product.
- **Managed auth SaaS (Clerk / Auth0)** — rejected; a self-hosted,
  client-delivered product shouldn't depend on an external auth vendor.
- **Stateless JWT sessions** — rejected in favor of database sessions so an Admin
  can revoke a User and apply role/assignment changes immediately (matters for
  staff turnover).
