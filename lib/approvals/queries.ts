import { db } from '@/lib/db';
import { estimates, jobs, lineItems, users } from '@/lib/db/schema';
import { and, asc, eq } from 'drizzle-orm';
import { getProposalForJob } from '@/lib/proposals/queries';

/**
 * Read helpers for the management approval gate (workflow stages 9–11, ADR 0002).
 *
 * The gate sits between the Estimate and the Proposal being sent to the Client:
 * an Approver reviews the Estimate against the draft Proposal and approves it.
 * Approval is recorded on the Estimate (`approvedById` + `approvedAt`); the
 * `approvedAt` stamp is the single source of truth for "is this approved?" and
 * is what the send-Proposal gate checks server-side.
 */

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

  return { job, estimate, proposal };
}

/** True once the Estimate carries an approval stamp — the gate's only test. */
export function isEstimateApproved(
  estimate?: { approvedAt: Date | null } | null,
): boolean {
  return !!estimate?.approvedAt;
}

/** Active Users holding the Approver capability — the stage-9 picker's options. */
export async function listApprovers() {
  return db.query.users.findMany({
    where: and(eq(users.isApprover, true), eq(users.isActive, true)),
    columns: { id: true, name: true, email: true },
    orderBy: [asc(users.name)],
  });
}
