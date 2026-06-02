# Workflow stages are fixed in code, not an admin-configurable engine

The Job workflow is a fixed, ordered sequence of ~19 Stages defined in code,
identical across all four Project Types (MATV, PA, Conference Room, Digital
Signage). Admins can edit only the dropdown option values used within a Stage —
not the Stages themselves, their order, or their names. Per-type variation is
handled by letting a Job mark a Stage N/A, not by forking the pipeline per type.

## Considered and rejected

- **A configurable workflow engine** (admins add / remove / reorder / rename
  Stages through a UI) — rejected as premature. Robust has a single, known
  process and no proven need to self-edit it. An engine would force the Kanban
  board, automatic date-stamping, and all reporting to become dynamic and
  data-driven, at large cost. If Stage instability proves real later, the engine
  can be earned then.
