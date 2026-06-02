# Notifications: in-app for staff, email for staff + clients; no client portal

Workflow Stage transitions raise Notifications targeted at the User(s) referenced
at that Stage. Internal Users (staff) receive them in an **in-app notification
inbox** and, where relevant, by **email**. Clients are not Users — they receive
**outbound email only**. There is **no client portal**: authenticated access is
staff-only, and the Client signs and returns the Proposal PDF by email.

Email is sent via **configurable SMTP** (e.g. Nodemailer + env vars), keeping
delivery host-agnostic (ADR 0010) — it works with the client's own mail server or
any provider without code changes.

## Considered and rejected

- **A client portal** (Clients log in to view or approve online) — rejected as a
  major scope expansion with no signal it's wanted; the Client signs the Proposal
  PDF and returns it by email.
- **Hardcoding an email SaaS** — rejected to preserve host-agnostic deployment;
  SMTP is configured per environment.
