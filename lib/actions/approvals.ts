'use server';
import { requireActiveUser } from '@/lib/access/jobs';
import { financialSnapshot, requiresFullReview } from '@/lib/approvals/revisions';
import { assertProject } from '@/lib/jobs/project-guard';
import { db } from '@/lib/db';
import { approvalRoute, reviewRevisions, jobActivity, estimateApprovals, estimates, jobs, notifications, proposals, stageRecords, users } from '@/lib/db/schema';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { APPROVAL_STEPS, currentApprovalStep } from '@/lib/approvals/chain';
import type { JobFormState } from '@/lib/jobs/form-state';

function refresh(jobId: string) {
  revalidatePath(`/jobs/${jobId}`, 'layout');
  revalidatePath('/jobs'); revalidatePath('/');
}

export async function configureApprovalRoute(_state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    const user = await requireActiveUser();
    if (!user?.isActive || user.role !== 'admin') throw new Error('Forbidden');
    const ids = APPROVAL_STEPS.map((_, index) => String(form.get(`reviewer${index}`) ?? ''));
    if (ids.some(id => !/^[0-9a-f-]{36}$/i.test(id)) || new Set(ids).size !== 4) throw new Error('Choose four different active Approver accounts');
    await db.transaction(async tx => {
      const reviewers = await tx.select().from(users).where(and(inArray(users.id, ids), eq(users.isActive, true), eq(users.isApprover, true))).for('share');
      if (reviewers.length !== 4) throw new Error('All four accounts must be active and have the Approver capability');
      for (const [position, reviewerId] of Array.from(ids.entries())) {
        await tx.insert(approvalRoute).values({ position, reviewerId }).onConflictDoUpdate({ target: approvalRoute.position, set: { reviewerId } });
      }
    });
    revalidatePath('/admin/config/approvals'); revalidatePath('/jobs', 'layout');
    return {};
  } catch (error) { return {error: error instanceof Error ? error.message : 'Unable to save approval route'}; }
}

export async function submitEstimateForReview(jobId: string, _form?: FormData) {
  const user = await requireActiveUser();
  if (!user?.isActive || !['admin', 'project_manager'].includes(user.role)) throw new Error('Forbidden');
  await db.transaction(async tx => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!job) throw new Error('Job not found');
    assertProject(job);
    if (user.role !== 'admin' && job.pmId !== user.id) throw new Error('Forbidden');
    if (job.preparationStatus && job.preparationStatus !== 'pm_review') throw new Error('The employee must submit the draft for PM review first');
    const estimate = await tx.query.estimates.findFirst({where: eq(estimates.jobId, jobId)});
    if (!estimate) throw new Error('Build the Estimate before submitting it for review');
    if (job.preparationStatus) {
      const lines = await tx.query.lineItems.findMany({ where: (table, { eq }) => eq(table.estimateId, estimate.id) });
      if (!lines.length || lines.some(line => line.clientUnitPrice === null)) throw new Error('Price every material and labor line before submitting for management approval');
    }
    const existing = await tx.select().from(estimateApprovals).where(eq(estimateApprovals.estimateId, estimate.id));
    if (existing.length && !estimate.changesRequestedAt) throw new Error('This Estimate has already been submitted for four-step approval');
    if (_form?.get('expectedVersion') !== estimate.updatedAt.toISOString()) throw new Error('The worksheet changed. Refresh before submitting');
    if (['cancelled','closed','paid'].includes(job.status)) throw new Error('This job is closed');
    await tx.update(estimates).set({ updatedAt: new Date(Math.max(Date.now(), estimate.updatedAt.getTime()+1)) }).where(eq(estimates.id, estimate.id));
    if (!['intake', 'estimating', 'pending_approval', 'approved'].includes(job.status)) throw new Error('This Job has already advanced beyond review');
    await tx.insert(proposals).values({ jobId }).onConflictDoNothing();
    const proposal = await tx.query.proposals.findFirst({where: eq(proposals.jobId, jobId)});
    if (!proposal || proposal.status !== 'draft') throw new Error('Prepare a draft Proposal before submitting both documents for review');
    if (estimate.changesRequestedAt) {
      const [revision] = await tx.select().from(reviewRevisions).where(and(eq(reviewRevisions.jobId, jobId), isNull(reviewRevisions.resumedAt))).orderBy(desc(reviewRevisions.createdAt)).limit(1);
      if (!revision) throw new Error('Revision history is missing');
      const restart = requiresFullReview(revision.baseline, await financialSnapshot(tx, jobId));
      const position = restart ? 0 : revision.position;
      for (const step of existing) {
        if (step.position >= position) await tx.update(estimateApprovals).set({ approvedAt: null }).where(and(eq(estimateApprovals.estimateId, estimate.id), eq(estimateApprovals.position, step.position)));
      }
      const reviewer = existing.find(step => step.position === position);
      if (!reviewer) throw new Error('Review route is incomplete');
      await tx.update(reviewRevisions).set({ resumedAt: new Date(), restartRequired: restart }).where(eq(reviewRevisions.id, revision.id));
      await tx.update(estimates).set({ changesRequestedAt: null }).where(eq(estimates.id, estimate.id));
      await tx.update(jobs).set({ status: 'pending_approval', approverId: reviewer.reviewerId, updatedAt: new Date() }).where(eq(jobs.id, jobId));
      await tx.insert(notifications).values({ jobId, userId: reviewer.reviewerId, message: restart ? 'Scope or pricing changed: review restarts with Oscar.' : 'Wording updated: review resumes at your step.' });
    } else {
    const route = await tx.select().from(approvalRoute).orderBy(asc(approvalRoute.position)).for('share');
    if (route.length !== 4 || route.some((step, index) => step.position !== index || !step.reviewerId) || new Set(route.map(step => step.reviewerId)).size !== 4) throw new Error('An Admin must configure all four Approver accounts: Oscar, Ricardo, Tim, and Ganim');
    const reviewers = await tx.select().from(users).where(and(inArray(users.id, route.map(step => step.reviewerId!)), eq(users.isActive, true), eq(users.isApprover, true))).for('share');
    if (reviewers.length !== 4) throw new Error('All four configured Approvers must be active and have the Approver capability');
    await tx.insert(estimateApprovals).values(route.map(step => ({estimateId: estimate.id, position: step.position, reviewerId: step.reviewerId!})));
    await tx.update(jobs).set({status: 'pending_approval', approverId: route[0].reviewerId, updatedAt: new Date()}).where(eq(jobs.id, jobId));
    await tx.insert(notifications).values({jobId, userId: route[0].reviewerId!, message: 'Estimate and Proposal awaiting Oscar’s approval (1 of 4).'});
    }

  });
  refresh(jobId);
}

export async function approveEstimate(jobId: string, form?: FormData) {
  const user = await requireActiveUser();
  if (!user?.isActive || !user.isApprover) throw new Error('Forbidden');
  await db.transaction(async tx => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!job) throw new Error('Job not found');
    assertProject(job);
    const estimate = await tx.query.estimates.findFirst({where: eq(estimates.jobId, jobId)});
    if (!estimate) throw new Error('This Job has no Estimate to approve');
    const steps = await tx.select().from(estimateApprovals).where(eq(estimateApprovals.estimateId, estimate.id)).orderBy(asc(estimateApprovals.position));
    if (steps.length !== 4 || steps.some((step, index) => step.position !== index) || new Set(steps.map(step => step.reviewerId)).size !== 4) throw new Error('Submit this Estimate for the four-step approval chain first');
    const current = currentApprovalStep(steps);
    if (!current) throw new Error('This Estimate is already approved');
    if (job.status !== 'pending_approval') throw new Error('This Estimate is not awaiting review');
    if (current.reviewerId !== user.id) throw new Error(`Waiting for ${APPROVAL_STEPS[current.position]}; only the current reviewer may approve`);
    const [reviewer] = await tx.select().from(users).where(and(eq(users.id, user.id), eq(users.isActive, true), eq(users.isApprover, true))).for('share');
    if (!reviewer) throw new Error('Forbidden: the reviewer account is inactive or no longer an Approver');
    if (form?.get('expectedVersion') !== estimate.updatedAt.toISOString()) throw new Error('The review changed. Refresh before approving');
    await tx.update(estimates).set({ updatedAt: new Date(Math.max(Date.now(), estimate.updatedAt.getTime()+1)) }).where(eq(estimates.id, estimate.id));
    const now = new Date();
    await tx.update(estimateApprovals).set({approvedAt: now}).where(and(eq(estimateApprovals.estimateId, estimate.id), eq(estimateApprovals.position, current.position)));
    const next = steps[current.position + 1];
    if (next) {
      await tx.update(jobs).set({approverId: next.reviewerId, updatedAt: now}).where(eq(jobs.id, jobId));
      await tx.insert(notifications).values({jobId, userId: next.reviewerId, message: `Estimate and Proposal awaiting ${APPROVAL_STEPS[next.position]}’s approval (${next.position + 1} of 4).`});
    } else {
      await tx.update(estimates).set({approvedById: user.id, approvedAt: now, updatedAt: now}).where(eq(estimates.id, estimate.id));
      for (const stageKey of ['management_review_approval', 'convert_estimate_to_proposal', 'combine_estimate_with_proposal']) {
        const old = await tx.query.stageRecords.findFirst({where: and(eq(stageRecords.jobId, jobId), eq(stageRecords.stageKey, stageKey))});
        if (!old) await tx.insert(stageRecords).values({jobId, stageKey, completedAt: now, completedById: user.id});
      }
      await tx.update(jobs).set({status: 'approved', approverId: user.id, updatedAt: now}).where(eq(jobs.id, jobId));
      if (job.pmId) await tx.insert(notifications).values({jobId, userId: job.pmId, message: 'All four approvals are complete — the Proposal can now be sent to the Client.'});
    }
  });
  refresh(jobId);
}

export async function submitReviewForm(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try { await submitEstimateForReview(jobId, form); return {}; }
  catch (error) { return {error: error instanceof Error ? error.message : 'Unable to submit review'}; }
}
export async function approveReviewForm(jobId: string, _state: JobFormState, _form: FormData): Promise<JobFormState> {
  try { await approveEstimate(jobId, _form); return {}; }
  catch (error) { return {error: error instanceof Error ? error.message : 'Unable to approve'}; }
}

export async function requestReviewChanges(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    const user = await requireActiveUser();
    if (!user?.isActive || !user.isApprover) throw new Error('Forbidden');
    const reason = String(form.get('reason') ?? '').trim();
    if (!reason || reason.length > 4000) throw new Error('Explain the requested changes (up to 4,000 characters)');
    await db.transaction(async tx => {
      const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
      if (!job || job.workflow !== 'project' || job.status !== 'pending_approval') throw new Error('This job is not awaiting review');
      const estimate = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
      if (!estimate) throw new Error('Estimate not found');
      const steps = await tx.select().from(estimateApprovals).where(eq(estimateApprovals.estimateId, estimate.id)).orderBy(asc(estimateApprovals.position));
      const current = currentApprovalStep(steps);
      if (current?.reviewerId !== user.id) throw new Error('Only the current reviewer can request changes');
      const proposal = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
      if (proposal?.status !== 'draft') throw new Error('Sent documents cannot be revised');
      if (form.get('expectedVersion') !== estimate.updatedAt.toISOString()) throw new Error('The review changed. Refresh before requesting changes');
      await tx.insert(reviewRevisions).values({ jobId, requestedById: user.id, position: current.position, reason, baseline: await financialSnapshot(tx, jobId), approvals: steps });
      await tx.update(estimates).set({ changesRequestedAt: new Date(), approvedAt: null, approvedById: null, updatedAt: new Date(Math.max(Date.now(), estimate.updatedAt.getTime()+1)) }).where(eq(estimates.id, estimate.id));
      await tx.update(jobs).set({ status: 'estimating', updatedAt: new Date() }).where(eq(jobs.id, jobId));
      await tx.insert(jobActivity).values({ jobId, actorId: user.id, event: 'changes_requested', detail: reason });
      if (job.pmId) await tx.insert(notifications).values({ jobId, userId: job.pmId, message: 'Changes requested: ' + reason });
    });
    refresh(jobId); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to request changes' }; }
}
