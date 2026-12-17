'use server';
import { requireProjectJob } from '@/lib/jobs/project-guard';

import { db } from '@/lib/db';
import {
  proposalSnapshots,
  jobs,
  proposals,
  stageOptions,
  stageRecords,
  stageRecordSelections,
  users,
  notifications,
  jobActivity,
} from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { requireJobAccess } from '@/lib/access/jobs';
import { revalidatePath } from 'next/cache';
import { deliverDocument } from '@/lib/email/delivery';
import { getProposalForJob } from '@/lib/proposals/queries';
import {
  RECORD_CLIENT_RESPONSE_STAGE,
  isAcceptedResponse,
} from '@/lib/workflow/client-response';
import { requireCompletedReview } from '@/lib/approvals/guards';
import { saveUpload, resolveUploadedFile } from '@/lib/storage/uploads';
import type { JobFormState } from '@/lib/jobs/form-state';

/**
 * The Client Action phase (workflow stages 14–16, ADR 0002/0011). After the
 * Estimate clears the management gate and the Proposal is released (`sent`), the
 * PM drives the client-facing side:
 *
 *   14 Notify Client      — email the Proposal PDF to the Client's contact.
 *   15 Receive From Client — upload the Client's signed Proposal document.
 *   16 Record Client Response — capture the decision; "Accepted/signed" signs the
 *      Proposal and releases the Job into its work phase.
 *
 * Clients are not Users and have no login (ADR 0011) — contact is outbound email
 * only, audited in `email_messages`. Each stage is date-stamped on completion.
 */

const NOTIFY_CLIENT_STAGE = 'notify_client';
const RECEIVE_FROM_CLIENT_STAGE = 'receive_from_client';

export async function notifyClientForm(jobId: string): Promise<JobFormState> {
  try { await notifyClient(jobId); return {}; }
  catch (error) { return { error: error instanceof Error ? error.message : 'Unable to send proposal' }; }
}

/** PM/Admin guard — the Client Action stages are the PM's (Admin included) work. */
async function requirePm(jobId: string) {
  return (await requireJobAccess(jobId, 'edit')).user;
}

function clientPath(jobId: string) {
  return `/jobs/${jobId}/client`;
}

/** Date-stamp a stage as completed by the acting User (ADR 0002). */
async function stampStage(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  stageKey: string,
  jobId: string,
  userId: string,
) {
  const [record] = await tx
    .insert(stageRecords)
    .values({ stageKey, jobId, completedAt: new Date(), completedById: userId })
    .returning();
  return record;
}

/* ------------------------------------------------------------------ */
/* Stage 14 — Notify Client (email the Proposal PDF)                    */
/* ------------------------------------------------------------------ */

/**
 * Email the branded Proposal PDF to the Client's contact address. Gated on the
 * Proposal having been released to the Client (`sent` or already `signed`) — a
 * draft Proposal hasn't cleared the management gate yet (issue #7). Records an
 * `email_messages` audit row and date-stamps stage 14.
 */
export async function notifyClient(jobId: string) {
  await requireProjectJob(jobId);
  const user = await requirePm(jobId);

  const proposal = await getProposalForJob(jobId);
  if (!proposal) throw new Error('There is no Proposal to send');
  if (proposal.status === 'draft') {
    throw new Error('Approve and send the Proposal before notifying the Client');
  }

  await db.transaction(tx => requireCompletedReview(tx, jobId));

  const to = proposal.job.contactEmail?.trim();
  if (!to) throw new Error('This Job has no Client contact email');

  const clientName = proposal.job.client?.name ?? 'Client';
  const snapshot = await db.query.proposalSnapshots.findFirst({ where: eq(proposalSnapshots.jobId, jobId) });
  if (!snapshot) throw new Error('Release the approved proposal before emailing');
  const subject = `Proposal for ${clientName}`;
  await deliverDocument(jobId, snapshot.documentId, user.id, to, subject);

  await db.transaction(async (tx) => {
    await stampStage(tx, NOTIFY_CLIENT_STAGE, jobId, user.id);
  });

  revalidatePath(`/jobs/${jobId}`, 'layout');
  revalidatePath('/jobs');
  revalidatePath('/');
}

/* ------------------------------------------------------------------ */
/* Stage 15 — Receive From Client (upload the signed Proposal)         */
/* ------------------------------------------------------------------ */

/**
 * Store the Client's signed Proposal document and record its URL on the Proposal
 * (ADR 0011). Date-stamps stage 15. Uploading does not by itself sign the
 * Proposal — that is the explicit "Accepted/signed" response in stage 16.
 */
export async function uploadSignedProposal(jobId: string, formData: FormData) {
  await requireProjectJob(jobId);
  const user = await requirePm(jobId);

  const file = await resolveUploadedFile(formData, jobId, 'proposals', user.id);
  if (!(file instanceof File) || file.size === 0) {
    throw new Error('Choose the signed Proposal document to upload');
  }

  await db.transaction(async (tx) => {
    const [lockedJob] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!lockedJob || ['cancelled','closed','paid'].includes(lockedJob.status)) throw new Error('This job is closed');
    const proposal = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
    if (!proposal) throw new Error('There is no Proposal for this Job');
    if (proposal.status !== 'sent') throw new Error('Only a released, unsigned proposal can receive a signed document');
    const url = await saveUpload(`proposals/${jobId}`, file, tx);
    await tx
      .update(proposals)
      .set({ signedDocumentUrl: url, updatedAt: new Date() })
      .where(eq(proposals.jobId, jobId));
    await stampStage(tx, RECEIVE_FROM_CLIENT_STAGE, jobId, user.id);
  });

  revalidatePath(clientPath(jobId));
}

/* ------------------------------------------------------------------ */
/* Stage 16 — Record Client Response (the signing gate)                */
/* ------------------------------------------------------------------ */

/**
 * Record the Client's decision from the stage-16 dropdown and date-stamp the
 * stage. When the chosen response is "Accepted/signed" (ADR 0004), the Proposal
 * is signed (`signedAt` set, status → `signed`) and the Job is released into its
 * work phase: billable Jobs move to `awaiting_client_po` (Client PO confirmation, ADR 0017), non-billable Jobs also await explicit work authorization. Any other response is
 * stamped without advancing the Job.
 */
export async function recordClientResponse(jobId: string, formData: FormData) {
  await requireProjectJob(jobId);
  const user = await requirePm(jobId);

  const optionId = (formData.get('optionId') as string | null)?.trim();
  if (!optionId) throw new Error('Select the Client response');

  await db.transaction(async (tx) => {
    const [lockedJob] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!lockedJob || ['cancelled','closed','paid'].includes(lockedJob.status)) throw new Error('This job is closed');
    const option = await tx.query.stageOptions.findFirst({
      where: and(
        eq(stageOptions.id, optionId),
        eq(stageOptions.stageKey, RECORD_CLIENT_RESPONSE_STAGE),
      ),
    });
    if (!option || !option.isActive) throw new Error('That is not a valid Client response');

    const proposal = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
    if (!proposal) throw new Error('There is no Proposal for this Job');
    if (proposal.status === 'draft') throw new Error('Complete all four approvals and release the Proposal before recording a client response');

    const record = await stampStage(tx, RECORD_CLIENT_RESPONSE_STAGE, jobId, user.id);
    await tx.insert(stageRecordSelections).values({ stageRecordId: record.id, optionId });

    if (!isAcceptedResponse(option.label)) return;

    // Accepted/signed: sign the Proposal and release the Job to its work phase.
    if (proposal.status === 'signed') throw new Error('This Proposal is already signed');
    if (!proposal.signedDocumentUrl) throw new Error('Upload the signed proposal before accepting it');

    const now = new Date();
    await tx
      .update(proposals)
      .set({ status: 'signed', signedAt: now, updatedAt: now })
      .where(eq(proposals.jobId, jobId));

    const job = await tx.query.jobs.findFirst({
      where: eq(jobs.id, jobId),
      columns: { id: true, categoryId: true },
    });
    if (!job) throw new Error('Job not found');

    const nextStatus = 'awaiting_client_po';

    await tx.update(jobs).set({ status: nextStatus, updatedAt: now }).where(eq(jobs.id, jobId));
    await tx.insert(jobActivity).values({ jobId, actorId: user.id, event: 'client_accepted', detail: 'Client acceptance recorded against the released proposal and signed document.' });
    const finance = await tx.select({ id: users.id }).from(users).where(and(eq(users.isActive, true), eq(users.isFinance, true)));
    if (finance.length) await tx.insert(notifications).values(finance.map(person => ({ jobId, userId: person.id, message: 'Client approval recorded. Review vendor purchase orders and Client PO requirements.' })));
  });

  revalidatePath(`/jobs/${jobId}`, 'layout');
  revalidatePath('/jobs');
  revalidatePath('/');
}
