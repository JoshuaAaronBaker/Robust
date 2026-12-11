import { db } from '@/lib/db';
import { approvalRoute, reviewRevisions, estimateApprovals, estimates, jobs, lineItems, users } from '@/lib/db/schema';
import { and, asc, eq } from 'drizzle-orm';
import { APPROVAL_STEPS, completeApprovalChain, currentApprovalStep } from './chain';
import { getProposalForJob } from '@/lib/proposals/queries';

/** Read model for the sequential review. A legacy approval stamp alone does not clear the gate. */

export type JobReview = NonNullable<Awaited<ReturnType<typeof getReviewForJob>>>;

/**
 * Everything the side-by-side review view needs in one read: the Job context,
 * the Estimate with its material lines and approval stamp, and the draft
 * Proposal with its full (material + labor) line set. The Proposal shares the
 * Estimate's line set (ADR 0001), so it's loaded via the existing Proposal
 * query. Returns undefined when the Job doesn't exist.
 */
export async function getReviewForJob(jobId: string) {
  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, jobId),
    with: { client: true, projectType: true, productionType: true, pm: true, approver: true },
  });
  if (!job) return undefined;

  const estimate = await db.query.estimates.findFirst({
    where: eq(estimates.jobId, jobId),
    with: {
      approvedBy: true,
      lineItems: {
        // The Estimate worksheet is materials-only (ADR 0001).
        where: eq(lineItems.kind, 'material'),
        with: { vendor: true },
        orderBy: [asc(lineItems.position)],
      },
    },
  });

  const proposal = await getProposalForJob(jobId);

  const steps = estimate ? await db.select({ position: estimateApprovals.position, reviewerId: estimateApprovals.reviewerId, approvedAt: estimateApprovals.approvedAt, name: users.name, email: users.email, isActive: users.isActive, isApprover: users.isApprover }).from(estimateApprovals).innerJoin(users, eq(users.id, estimateApprovals.reviewerId)).where(eq(estimateApprovals.estimateId, estimate.id)).orderBy(asc(estimateApprovals.position)) : [];
  const revisions = await db.select().from(reviewRevisions).where(eq(reviewRevisions.jobId, jobId)).orderBy(asc(reviewRevisions.createdAt));
  return { job, estimate, proposal, revisions, steps, current: currentApprovalStep(steps), fullyApproved: !!estimate?.approvedAt && completeApprovalChain(steps) };
}

/** Active Users holding the Approver capability — the Admin account-mapping options. */
export async function listApprovers() {
  return db.query.users.findMany({
    where: and(eq(users.isApprover, true), eq(users.isActive, true)),
    columns: { id: true, name: true, email: true },
    orderBy: [asc(users.name)],
  });
}

/** The fixed four slots; missing or disabled accounts block submission. */
export async function getApprovalRoute() {
  const rows = await db.select({position: approvalRoute.position, reviewerId: approvalRoute.reviewerId, name: users.name, email: users.email, isActive: users.isActive, isApprover: users.isApprover}).from(approvalRoute).leftJoin(users, eq(users.id, approvalRoute.reviewerId)).orderBy(asc(approvalRoute.position));
  return APPROVAL_STEPS.map((label, position) => ({ label, position, ...rows.find(row => row.position === position) }));
}
