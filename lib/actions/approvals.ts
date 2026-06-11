'use server';

import { db } from '@/lib/db';
import { estimates, jobs, notifications, stageRecords, users } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';

/**
 * The management approval gate (workflow stages 9–11, ADR 0002). It sits between
 * the Estimate and the Proposal being sent to the Client:
 *
 *   1. A PM/Admin submits the Estimate for review (Job → `pending_approval`),
 *      which notifies the Approvers (ADR 0011).
 *   2. An Approver — a User holding the Approver capability (ADR 0006), not a
 *      role — reviews and approves the Estimate. Approval is date-stamped on the
 *      Estimate, stamps stages 9/10/11 on the Job, advances the Job to
 *      `approved`, and notifies the assigned PM.
 *
 * Only after approval can the Proposal be sent — that gate lives in
 * `lib/actions/proposals.ts` (`sendProposal`) and keys off the same
 * `estimates.approvedAt` stamp this action writes.
 */

/** The three workflow stages the Approver completes in one action (ADR 0002). */
const APPROVAL_STAGE_KEYS = [
  'management_review_approval', // 9
  'convert_estimate_to_proposal', // 10
  'combine_estimate_with_proposal', // 11
] as const;

/** PM/Admin guard — submitting for review is the PM's/Estimator's act. */
async function requireEstimator() {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || (role !== 'admin' && role !== 'project_manager')) {
    throw new Error('Forbidden');
  }
  return session.user;
}

/**
 * Approver guard. The Approver capability is a cross-cutting flag (ADR 0006),
 * independent of Role — even an Admin without the flag cannot approve. A User
 * without it is forbidden (surfaced as 403 at the route).
 */
async function requireApprover() {
  const session = await auth();
  const user = session?.user;
  if (!user || !user.isApprover) throw new Error('Forbidden');
  return user;
}

function reviewPath(jobId: string) {
  return `/jobs/${jobId}/review`;
}

/* ------------------------------------------------------------------ */
/* Submit for review — PM/Admin hands the Estimate to the Approvers    */
/* ------------------------------------------------------------------ */

export async function submitEstimateForReview(jobId: string, formData: FormData) {
  await requireEstimator();

  const approverId = (formData.get('approverId') as string | null)?.trim();
  if (!approverId) throw new Error('Pick an Approver to review the Estimate');

  await db.transaction(async (tx) => {
    const estimate = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
    if (!estimate) throw new Error('Build the Estimate before submitting it for review');
    if (estimate.approvedAt) throw new Error('This Estimate is already approved');

    const job = await tx.query.jobs.findFirst({
      where: eq(jobs.id, jobId),
      columns: { id: true },
    });
    if (!job) throw new Error('Job not found');

    // The chosen reviewer must hold the Approver capability and be active (ADR 0006).
    const approver = await tx.query.users.findFirst({
      where: and(eq(users.id, approverId), eq(users.isApprover, true), eq(users.isActive, true)),
      columns: { id: true },
    });
    if (!approver) throw new Error('That User is not an active Approver');

    await tx
      .update(jobs)
      .set({ status: 'pending_approval', approverId, updatedAt: new Date() })
      .where(eq(jobs.id, jobId));

    // Notify the selected Approver that an Estimate is waiting (ADR 0011). The
    // full inbox UI lands in a later slice; this just wires the record.
    await tx.insert(notifications).values({
      userId: approverId,
      jobId,
      message: 'An Estimate is awaiting your review and approval.',
    });
  });

  revalidatePath(reviewPath(jobId));
  revalidatePath('/jobs');
}

/* ------------------------------------------------------------------ */
/* Approve — records the approval, stamps stages 9/10/11, advances Job */
/* ------------------------------------------------------------------ */

export async function approveEstimate(jobId: string) {
  const user = await requireApprover();

  await db.transaction(async (tx) => {
    const estimate = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
    if (!estimate) throw new Error('This Job has no Estimate to approve');
    if (estimate.approvedAt) throw new Error('This Estimate is already approved');

    const job = await tx.query.jobs.findFirst({
      where: eq(jobs.id, jobId),
      columns: { id: true, pmId: true },
    });
    if (!job) throw new Error('Job not found');

    const now = new Date();

    // Record the approval with the approver's ID + timestamp (ADR 0002).
    await tx
      .update(estimates)
      .set({ approvedById: user.id, approvedAt: now, updatedAt: now })
      .where(eq(estimates.id, estimate.id));

    // Date-stamp stages 9, 10, and 11 as completed by the Approver.
    await tx.insert(stageRecords).values(
      APPROVAL_STAGE_KEYS.map((stageKey) => ({
        stageKey,
        jobId,
        completedAt: now,
        completedById: user.id,
      })),
    );

    // Advance the Job out of the gate.
    await tx.update(jobs).set({ status: 'approved', updatedAt: now }).where(eq(jobs.id, jobId));

    // Notify the assigned PM that the Estimate cleared review (ADR 0011). No PM
    // assigned yet → no target, so nothing to send.
    if (job.pmId) {
      const approver = user.name ?? user.email ?? 'an Approver';
      await tx.insert(notifications).values({
        userId: job.pmId,
        jobId,
        message: `Estimate approved by ${approver} — the Proposal can now be sent.`,
      });
    }
  });

  revalidatePath(reviewPath(jobId));
  revalidatePath(`/jobs/${jobId}/proposal`);
  revalidatePath('/jobs');
}
