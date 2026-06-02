# The app generates branded Invoices (deposit + balance) for billable Orders

GM Collections **generates branded Invoice PDFs** (via `@react-pdf/renderer`,
like the other documents) rather than only tracking payment status. An Invoice is
derived from the approved Proposal's agreed amounts — never re-keyed. A billable
Order has up to two Invoices: a **Deposit Invoice** (upfront, gates PM
assignment) and a **Balance Invoice** (at completion), each linked to its Payment
record. Non-billable Orders have no Invoices (ADR 0005).

## Considered and rejected

- **Tracking payment status only, with invoicing done in external accounting
  software (e.g. QuickBooks)** — rejected because the spreadsheet's GM Collections
  step expects the app to collect and produce billing documents, and deriving the
  Invoice from the Proposal avoids re-keying and drift. Revisit only if Robust
  mandates their accounting system as the system of record for invoices.
