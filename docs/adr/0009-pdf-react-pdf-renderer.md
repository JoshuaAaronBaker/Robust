# PDF generation with @react-pdf/renderer

Branded Estimate, Proposal, and Purchase Order PDFs are generated server-side
with `@react-pdf/renderer`, defining each document as React components. The PDF
is a **rendering of stored data** — the line items, prices, labor, discount, and
client/branding fields the user entered — not a separately authored document.
Totals are computed from the line items, and regenerating after an edit produces
an updated PDF. The database is the source of truth; the PDF is a projection.

## Considered and rejected

- **Puppeteer** (headless Chrome rendering an HTML page) — rejected for these
  structured documents; it ships ~300MB of Chromium into the container and is
  memory-hungry and fragile in Docker. Reconsider only if literal HTML/CSS
  pixel-fidelity or web-template reuse becomes a hard requirement.
- **PDFKit** — too low-level for richly formatted line-item tables and branding.
