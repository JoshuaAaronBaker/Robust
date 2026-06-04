# Client Category forks the Job lifecycle into billable and non-billable

Each Job is assigned a Client Category at intake; the Category carries a billable
flag. **Billable** Jobs run the full money flow — deposit gate → invoice → GM
Collections. **Non-billable** (internal) Jobs skip client billing entirely — no
deposit, no invoice — but still get an Estimate, run the full Workflow, and record
their costs, which route to the Admin-only accounting reports rather than to an
invoice.

## Provisional: accounting classifications (CIP / CapEx / OpEx)

Pending confirmation from Robust's finance team, the working model is: a Job's
cost accrues as **CIP** (Construction In Progress) while underway, and is
reclassified at Completion to **CapEx** (capitalized asset) or **OpEx**
(operating expense). Open questions: whether CIP is strictly transitional, whether
one Job can split across CapEx and OpEx, and whether classification applies to all
Jobs or only internal ones. **Treat as provisional — do not harden into schema or
logic until finance confirms.**

## Status

The billable / non-billable fork is accepted. The CIP / CapEx / OpEx
classification detail is provisional.
