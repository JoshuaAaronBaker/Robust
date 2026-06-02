# Replace RAVE; build Purchase Order management natively

The legacy system "RAVE" is being **replaced** by this app, not integrated with.
The workflow's "Notify RAVE" (stage 16) and "Convert estimate to RAVE P.O."
(stage 19) are legacy manual steps from the old process; in the new app they
become native actions and should be renamed to drop "RAVE". This app is the
system of record for Purchase Orders. No data is exported to or imported from
RAVE, and "RAVE internal" as a Client Category just denotes internal work.

This confirms ADR 0001 (the app generates the PO) and extends it: the app
absorbs RAVE's PO feature set.

- A Purchase Order belongs to an Order and lists materials to collect from a
  Vendor (merchant).
- PO status lifecycle: **Pending → Approved**, or **Cancelled**. Pending POs can
  be approved or deleted; approved POs can be printed, forwarded by email, or
  cancelled.
- POs can be created from a saved **PO template** or imported from **CSV**; lines
  can be saved as a template for reuse.
- POs can be printed as a branded PDF and forwarded by email.
- A finance-level permission gates who may view and manage POs, mapped onto
  Robust's own role model (not RAVE's Site Manager / Site Staff roles).

## Considered and rejected

- **Integrating with RAVE** (API or file export) — moot: RAVE is the system being
  decommissioned, so there is nothing to integrate with.
