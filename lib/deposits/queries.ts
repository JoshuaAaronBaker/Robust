import { jobIsBillable } from '@/lib/jobs/preparation';
import { db } from '@/lib/db';
import { jobs, payments } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { getProposalForJob } from '@/lib/proposals/queries';
import { proposalTotals } from '@/lib/proposals/queries';

/**
 * Reads for the Deposit gate (workflow Phase 2 → 3, ADR 0001/0005/0012). For a
 * billable Job whose Proposal is signed, the GM sets a per-Job deposit amount,
 * generates a branded Deposit Invoice (derived from the Proposal's grand total —
 * never re-keyed), and records the Deposit as received. Recording the Deposit
 * advances the Job `awaiting_deposit` → `in_progress` and lifts the
 * PM-authorization gate.
 *
 * Billability is derived from the Job's Client Category (ADR 0005) — non-billable
 * Jobs never reach this gate.
 */

export type DepositView = NonNullable<Awaited<ReturnType<typeof getDepositForJob>>>;

/**
 * The full Deposit context for a Job: the Job + Client/Category, the Proposal
 * with its derived grand total (the Invoice basis), the per-Job deposit amount,
 * and the recorded Deposit payment if one exists. Returns undefined when the Job
 * doesn't exist. The Proposal grand total is computed from the shared line set
 * exactly as it is on the Proposal and its PDF (ADR 0001) — never stored.
 */
export async function getDepositForJob(jobId: string) {
  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, jobId),
    with: { client: true, category: true, projectType: true, productionType: true },
  });
  if (!job) return undefined;

  const proposal = await getProposalForJob(jobId);
  const totals = proposal ? proposalTotals(proposal.lineItems, proposal) : null;

  const depositPayment = await db.query.payments.findFirst({
    where: and(eq(payments.jobId, jobId), eq(payments.kind, 'deposit')),
  });

  return {
    job,
    isBillable: jobIsBillable(job),
    proposal: proposal ?? null,
    proposalGrandTotalCents: totals?.grandTotalCents ?? null,
    depositAmount: job.depositAmount,
    depositPayment: depositPayment ?? null,
    isDepositPaid: depositPayment?.status === 'received',
  };
}

/**
 * Whether a billable Job's Deposit has been recorded as received — the gate that
 * lifts to allow PM authorization (ADR 0005). Non-billable Jobs are not gated, so
 * callers treat them as already cleared.
 */
export async function isDepositPaid(jobId: string): Promise<boolean> {
  const deposit = await db.query.payments.findFirst({
    where: and(eq(payments.jobId, jobId), eq(payments.kind, 'deposit')),
    columns: { status: true },
  });
  return deposit?.status === 'received';
}
