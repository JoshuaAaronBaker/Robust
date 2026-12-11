import { requireActiveUser } from '@/lib/access/jobs';
import { financialSnapshot } from './revisions';
import { assertProject } from '@/lib/jobs/project-guard';
import { db } from '@/lib/db';
import { estimateApprovals, estimates, jobs, jobActivity } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { completeApprovalChain } from './chain';

export type ApprovalTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function requireCompletedReview(tx: ApprovalTx, jobId: string) {
  const estimate = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
  const steps = estimate ? await tx.select().from(estimateApprovals).where(eq(estimateApprovals.estimateId, estimate.id)) : [];
  if (!estimate?.approvedAt || !completeApprovalChain(steps)) throw new Error('The Estimate and Proposal must be approved by Oscar, Ricardo, Tim, and Ganim before sending');
  return estimate;
}

/** Mutations and review submission share a row lock; submitted numbers cannot change mid-review. */
export async function withEditableEstimate<T>(jobId: string, target: { estimateId?: string; lineId?: string; expectedVersion?: string }, work: (tx: ApprovalTx) => Promise<T>) {
  return db.transaction(async tx => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!job) throw new Error('Job not found');
    assertProject(job);
    const estimate = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
    if (!estimate) throw new Error('Create the Estimate first');
    const reviews = await tx.select().from(estimateApprovals).where(eq(estimateApprovals.estimateId, estimate.id));
    if ((reviews.length && !estimate.changesRequestedAt) || estimate.approvedAt || !['intake', 'estimating'].includes(job.status)) throw new Error('Estimate and Proposal pricing is locked during and after review');
    if (target.expectedVersion !== undefined && target.expectedVersion !== estimate.updatedAt.toISOString()) throw new Error('This worksheet changed. Refresh before saving');
    if (target.estimateId && target.estimateId !== estimate.id) throw new Error('Estimate does not belong to this Job');
    if (target.lineId) {
      const line = await tx.query.lineItems.findFirst({ where: (table, { eq }) => eq(table.id, target.lineId!) });
      if (!line || line.estimateId !== estimate.id) throw new Error('Line does not belong to this Job');
    }
    const user = await requireActiveUser();
    if (user.role !== 'admin' && !(user.role === 'project_manager' && job.pmId === user.id)) throw new Error('Forbidden');
    if (job.preparationStatus && job.preparationStatus !== 'pm_review') throw new Error('Wait for the employee to submit the worksheet for PM review');
    const before = { ...(await financialSnapshot(tx, jobId)), notes: estimate.notes };
    const result = await work(tx);
    const revised = await tx.query.estimates.findFirst({ where: eq(estimates.id, estimate.id) });
    const after = { ...(await financialSnapshot(tx, jobId)), notes: revised?.notes };
    await tx.update(estimates).set({ updatedAt: new Date(Math.max(Date.now(), estimate.updatedAt.getTime() + 1)) }).where(eq(estimates.id, estimate.id));
    await tx.insert(jobActivity).values({ jobId, actorId: user.id, event: 'worksheet_updated', detail: JSON.stringify({ before, after }) });
    return result;
  });
}
