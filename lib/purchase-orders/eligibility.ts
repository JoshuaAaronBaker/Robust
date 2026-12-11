import { db } from '@/lib/db';
import { jobs, estimates, proposals } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { jobIsBillable } from '@/lib/jobs/preparation';
import type { ApprovalTx } from '@/lib/approvals/guards';

/** Shared by the screen and mutations. Mutations must first hold the job lock. */
export async function purchasingBlocker(jobId: string, reader: ApprovalTx | typeof db = db) {
  const job = await reader.query.jobs.findFirst({ where: eq(jobs.id, jobId), with: { category: true } });
  if (!job || job.workflow !== 'project' || !jobIsBillable(job)) return 'Purchase orders require a billable project.';
  if (['cancelled', 'closed', 'paid'].includes(job.status)) return 'This job is closed. Existing purchase orders remain available for reference or cancellation.';
  const estimate = await reader.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
  if (!estimate?.approvedAt) return 'Complete management approval before generating purchase orders.';
  const proposal = await reader.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
  if (proposal?.status !== 'signed') return 'Record client approval of the released proposal before generating purchase orders.';
  return null;
}

export async function requirePurchasing(jobId: string, tx: ApprovalTx) {
  const blocker = await purchasingBlocker(jobId, tx);
  if (blocker) throw new Error(blocker);
}
