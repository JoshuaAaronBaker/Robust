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
  component using the supplied artwork at `public/branding/rave-logo.png`, reused
  by the shell and login. A white backing keeps its black tagline legible in dark
  mode. PDF letterheads embed the same PNG through `PdfBrand`; standalone tracing
  includes the asset, and only this exact branding URL is public for login use.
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

## Worksheet simplification (December 2026)

The worksheet uses four task sections: Materials, Labor, Proposal, and Summary.
Material and labor lists display values; explicit add/edit buttons open a native
HTML dialog with a labeled form, pending state, and save errors. The browser
supplies focus containment and Escape dismissal. This limited native-dialog
choice avoids introducing another dependency for worksheet editing.

Optional discounts use radio choices instead of dropdowns. Proposal text is
grouped into Overview, System design, Delivery, and Terms; all fields stay mounted
so saving preserves content across groups. Summary contains the financial
breakdown, internal material profit, project discount, notes, tax, and shipping.
Read-only worksheets render values instead of disabled edit forms; navigation
remains enabled. Employee drafts retain their restricted data projection and
separate Materials/Labor sections without exposing financial fields.

Jobs use direct workflow filters (All jobs, Projects, Service tickets, CIP), with
secondary filters behind one labeled Filters button. Active filter counts and
labels remain visible when the secondary panel is closed. The shared progress
tracker keeps state colors and labels in smaller cards, and secondary job links
use the shared navigation strip. No workflow or permission rules change.

## Application-wide task controls (December 2026)

Replace native select menus throughout operational and administration pages with
`ChoiceField`: short decisions use visible radio cards; clients, staff, vendors,
catalog items, and longer lists use a searchable native dialog. Preserve the
existing option values, controlled dependencies, active-account filtering, and
server validation. Do not change authorization or business transitions to suit UI.

Replace disclosure menus with explicit `ActionPanel` task buttons. Keep next action
and job facts on the overview; open assignment changes, blockers, history,
corrections, scheduling, payment recording, and cancellation only on request.
`JobActionForm` closes its enclosing task after successful saves, retains errors,
and supports guided intake with mounted fields so Back preserves typed values.
Billable intake has two steps; service/CIP intake has three. The starting page
explains the billable/non-billable choice. A shared Quick guide teaches the same
interaction model from the sidebar.

Native dialogs supply focus containment and Escape. Radio cards retain native
keyboard behavior and required-field validation. Search choices provide required
selection feedback, and dependent service choices reset when the category changes.
Browser checks cover guided validation, Back navigation, keyboard focus restoration,
small-screen layout, configuration pages, and complete project/service/CIP journeys.
