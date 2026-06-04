# Each Job is its own ticket; the Order aggregate is removed

Robust confirmed their job-ticketing model: **one Job per ticket, invoiced
separately**. A Client may have several Jobs, but each is an independent ticket
with its own Estimate, Proposal, Purchase Orders, Deposit, Invoices, Merchandise,
and Workflow.

This **supersedes the earlier multi-Job-per-Order model**. There is no longer an
Order aggregate that groups Jobs. The former Order responsibilities — Client
relationship, Client Category, intake contact, VP/PM assignment, accounting
classification, deposit, and invoicing — now live directly on the **Job**, and the
two-tier workflow (Order lifecycle + per-Job workflow) collapses into a single
per-Job sequence.

Revises ADR 0001 and ADR 0005; CONTEXT.md, docs/workflow.md, and the Drizzle
schema are updated to match.

## Why

Robust invoices each job separately, so each must be an independent unit with its
own documents and payment flow. Grouping jobs under an Order added a layer with no
business purpose and complicated separate invoicing.

## Consequence

Simpler model: one aggregate instead of two, one workflow tier instead of two, and
a straight path Job → Estimate → Proposal → POs → Invoices.
