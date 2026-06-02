# Domain Docs

How the engineering skills should consume this repo's domain documentation when
exploring the codebase. **This repo is single-context.**

## Before exploring, read these

- **`CONTEXT.md`** at the repo root — the domain glossary.
- **`docs/adr/`** — read ADRs that touch the area you're about to work in.
- **`docs/workflow.md`** — the canonical workflow stage reference.

## File structure (single-context)

```
/
├── CONTEXT.md
├── docs/
│   ├── adr/
│   │   ├── 0001-estimate-proposal-po-pricing-model.md
│   │   └── … 0013-extensibility-via-configuration.md
│   └── workflow.md
└── lib/db/schema.ts
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a
hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to
synonyms the glossary explicitly avoids (e.g. use **Proposal**, not "quote"; use
**Estimate**, not "internal PO").

If the concept you need isn't in the glossary yet, that's a signal — either you're
inventing language the project doesn't use (reconsider) or there's a real gap (note
it for `/grill-with-docs`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than
silently overriding:

> _Contradicts ADR-0002 (fixed workflow stages) — but worth reopening because…_
