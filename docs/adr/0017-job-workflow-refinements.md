# 0017 — Non-billable tickets, Client PO, and visible progress

Status: Accepted (2026-10-07)

The user's clarified workflow supersedes the deposit authorization gate in ADRs
0001/0005 and the earlier exclusion of a Client PO in ADR 0004. It preserves the
VP-only initial PM selection from ADR 0016.

- Employees may create only non-billable tickets, enforced server-side. Creators
  can see their tickets without being added to the installation team.
- Every Project Category supports the same non-billable reasons: Maintenance,
  Included in contract, and User error. A prior-job/contract reference is optional.
- Project Type is renamed Project Category in the UI; stable database names and
  configuration URLs remain unchanged.
- Materials and Labor are separate tabs over the shared line set. Labor stays
  hours × rate; the user explicitly withdrew the percentage field.
- Tax and shipping are explicit non-negative currency amounts, added after the
  discount to the Proposal total and PDF. They lock when submitted for review.
- Client navigation is labeled Status. Client PO replaces Deposit navigation.
  The client PO requirement is per job: undecided, required, or not required.
  Authorization requires client approval plus a confirmed requirement; required
  POs need a number or document. Non-billable jobs skip PO confirmation.
- Historical deposit amounts, invoices, and payments are preserved. Legacy
  awaiting_deposit jobs open Client PO; stale deposit writes are rejected.
- The top tracker uses persisted job/proposal state, not the viewed URL. Green
  means complete, blue active, amber waiting, red blocked, gray upcoming or N/A.
  An assigned PM/Admin may record or clear a blocker note; colors have text labels.

The per-job PO decision deliberately avoids imposing one universal client policy.
Tax is entered as an amount; no jurisdictional tax rules or rates are inferred.

## Service-list clarification — 2026-10-08

The supplied screenshot expands the initial generic reasons into non-billable
service groups: Patient & Staff TV (merged repeated heading), Conference Rooms,
and TV channels. University Chapel and Special Events belong to TV channels.
Customer service support and User error are available in each group; the isolated
“Incidents not RAVE related” entry is interpreted as another shared option.
Conference Rooms already includes Customer support, so it appears only once.

Service groups are distinct from technical Project Categories and billability's
Client Categories. Intake uses dependent category/service selectors. A stable
`category/service` key is stored in the existing nonBillableReason text field;
server validation checks the complete pair. Legacy Maintenance, Included in
contract, and User error values remain readable and accepted for old forms, with
no migration or reclassification of existing tickets.
