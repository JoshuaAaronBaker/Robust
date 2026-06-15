# UI architecture: app shell + shadcn design system + RAVE brand tokens

The app is being reshaped into a navigable, branded dashboard (PRD #17). This ADR
records the front-end architecture that supports it.

- **Component layer = shadcn/ui** (Radix primitives + Tailwind), copied into the
  repo under `components/ui`. We own the component source; there is no heavy
  runtime UI framework. A `cn()` helper (`clsx` + `tailwind-merge`) and
  `components.json` are the shadcn conventions.
- **Theme = CSS-variable design tokens**, defined once in `app/globals.css` and
  wired into Tailwind as `hsl(var(--token))`. Tokens: background, foreground,
  card, popover, primary, brand, secondary, muted, accent, destructive, border,
  input, ring, radius.
- **Light default + opt-in dark mode (issue #25).** Light is the default theme.
  A **dark theme** is available via an explicit toggle in the top bar: it adds a
  `.dark` class on `<html>` (Tailwind `darkMode: ['class']`), which a `.dark`
  token set in `globals.css` restyles. The choice persists in `localStorage` and
  a pre-paint inline script applies it before first paint to avoid a flash. We
  do **not** auto-follow the OS `prefers-color-scheme` — the toggle is the only
  switch (an earlier body-only OS flip made content unreadable). A base rule
  gives form controls a token surface so legacy inputs adapt too.
- **Brand = RAVE** (Robust Audio Visual Engineering). The bright logo orange is
  the `--brand` token (mark, focus rings, active nav, accents). `--primary` is a
  **deepened** orange so white button text meets WCAG AA contrast (~5:1) while
  staying in the RAVE orange family. The brand mark lives in a single `Brand`
  component (a typographic stand-in until the official SVG is dropped in) reused
  by the shell, login, and as the reference for PDF letterheads.
- **Semantic tags are harmonised with orange:** success → emerald, **pending →
  blue** (not amber, which clashes with orange), danger → red (destructive),
  capability → violet, neutral → slate. Expressed as `Badge` variants.
- **Shared `FormField`** (label + control + helper/error) is the standard for all
  forms, supporting the later form-consolidation work.

This is the foundation slice (issue #18). The app shell, Job hub, phase-grouped
workflow, role dashboard, and list/board redesign build on these tokens and
components in subsequent slices.

## Considered and rejected

- **Hand-rolled component kit with no library** — rejected; we'd re-implement
  accessibility for menus/tabs/dialogs that shadcn/Radix give for free, and it
  tends to drift.
- **A full runtime component library (MUI/Mantine)** — rejected; heavy runtime,
  opinionated non-Tailwind look, large departure from the existing stack.
- **Auto-following OS dark mode** — rejected; dark mode is opt-in via the toggle
  (issue #25), not driven by `prefers-color-scheme`, so the theme is predictable
  and a stale OS setting can't surprise users.
- **Bright logo orange as the button fill** — rejected for text-bearing buttons;
  white text on the bright orange fails AA. The bright orange is an accent; the
  deepened orange is the primary fill. Does not reopen ADR 0004 (which concerns
  the legacy RAVE *software*, not the company brand).
