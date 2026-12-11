# ADR 0024 — One client proposal for scope and pricing

Status: Accepted, 2026-12-11

## Decision

The client receives one PDF containing the project narrative followed by worksheet-derived pricing and client acceptance. The reference is the user-provided `Proposal BHI Training Room 1.pdf`, superseding the Word sample. Its structure informs optional, job-specific sections: project scope, introduction, overview, objectives, audio/video/control/conferencing/connectivity, labor scope, timeline, support/warranty, conclusion, client responsibilities, disclaimers, exclusions, and deliverables/training. A project title is also editable. No client-specific obligations or warranty terms are inserted automatically.

PM/Admin edit these details from the worksheet after employee handoff. Empty sections are omitted. The preview and management review show the same narrative; the PDF appends client material prices, labor rates, separate labor and project discounts, tax, shipping, total, and acceptance fields. Wholesale costs, profit, vendor details, and internal notes are not printed. This release supports text sections; the reference's cover photo is not automatically copied.

## Integrity

Nullable `proposals.content` JSONB is additive. Existing jobs remain intact. Narrative edits share the job transaction lock and estimate version with pricing, enforce active-user/assignment permissions, and record before/after values in activity history. Editing is forbidden during/after review and for released or signed documents.

Narrative fields describe scope and client commitments. Changing any of them during requested corrections restarts all four approvals. Internal review notes remain the existing wording-only correction path. The complete content is frozen with pricing and PDF bytes on release; sending and downloading reuse that immutable document. Old snapshots without narrative fields remain readable.

## Validation

Integration coverage includes permissions, stale forms, content limits, correction restarts, immutable releases, combined PDF generation, and old payloads without narrative. Browser coverage saves narrative in the worksheet, verifies preview/review, and releases the combined document. A rendered example checks pagination, discounts, totals, and acceptance.
