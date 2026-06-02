# Client Category forks the Order lifecycle into billable and non-billable

Each Order is assigned a Client Category at intake; the Category carries a
billable flag. **Billable** Orders run the full money flow — deposit gate →
invoice → GM Collections. **Non-billable** (internal) Orders skip client billing
entirely — no deposit, no invoice — but still get an Estimate, run the full Job
workflow, and record their costs, which route to the Admin-only accounting
reports rather than to an invoice.

## Provisional: accounting classifications (CIP / CapEx / OpEx)

Pending confirmation from Robust's finance team, the working model is: an Order's
cost accrues as **CIP** (Construction In Progress) while underway, and is
reclassified at Completion to **CapEx** (capitalized asset) or **OpEx**
(operating expense). Open questions: whether CIP is strictly transitional,
whether one Order can split across CapEx and OpEx, and whether classification
applies to all Orders or only internal ones. **Treat as provisional — do not
harden into schema or logic until finance confirms.**

## Status

The billable / non-billable fork is accepted. The CIP / CapEx / OpEx
classification detail is provisional.
