# 0018 — Sequential Estimate and Proposal approval

Status: Accepted (2026-10-08)

The user confirmed the CEO's requirement that all estimates/proposals follow
Oscar → Ricardo → Tim → Ganim (CEO), in that order. This supersedes selection
of a single Approver. It applies regardless of billability.

## Decision

- Four fixed slots are mapped by Admin to four distinct, active accounts with
  the Approver capability. Missing mappings block submission; identities are
  not inferred from display names or mapped to demo accounts automatically.
- Submission requires an Estimate and draft Proposal, and snapshots all four
  reviewer IDs. Configuration changes affect future submissions only.
- Only the next assigned reviewer may approve. Session and current account
  activity/capability are checked. Admin has no override. Each step retains its
  approval timestamp; approval notifies only the next reviewer.
- The final approval sets the Estimate approval stamp, completes stages 9–11,
  advances the Job, and notifies the PM. Sending and outbound notification both
  require the complete four-step audit, not merely the legacy approval stamp.
- Pricing mutations and review actions share a per-job row lock. Materials,
  labor, prices, discounts, tax and shipping cannot change during/after review.
  Cross-job line/Estimate IDs cannot be used to evade the lock.
- Generic stage completion/N/A cannot substitute for management approval.
  The dashboard approval queue is scoped to the current reviewer.

## Existing records and scope

No past approvals are fabricated. An unsent legacy draft may enter the new chain;
already sent/signed documents retain their history. Legacy single approvals do
not permit further sending. Existing records are not bulk-reset or deleted.

This change introduces approvals, not rejection, delegation, or revision rounds.
Changing an already-submitted document requires a separately designed revision
workflow; silent edits underneath existing approvals are deliberately prevented.
