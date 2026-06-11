'use server';

import { db } from '@/lib/db';
import {
  clientCategories,
  emailMessages,
  jobs,
  proposals,
  stageOptions,
  stageRecords,
  stageRecordSelections,
} from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { getMailer } from '@/lib/email/mailer';
import { getProposalForJob } from '@/lib/proposals/queries';
import { renderProposalPdf } from '@/lib/proposals/proposal-pdf';
import {
  RECORD_CLIENT_RESPONSE_STAGE,
  isAcceptedResponse,
} from '@/lib/workflow/client-response';
import { saveUpload } from '@/lib/storage/uploads';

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

/** PM/Admin guard — the Client Action stages are the PM's (Admin included) work. */
async function requirePm() {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || (role !== 'admin' && role !== 'project_manager')) {
    throw new Error('Forbidden');
  }
  return session.user;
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
  const user = await requirePm();

  const proposal = await getProposalForJob(jobId);
  if (!proposal) throw new Error('There is no Proposal to send');
  if (proposal.status === 'draft') {
    throw new Error('Approve and send the Proposal before notifying the Client');
  }

  const to = proposal.job.contactEmail?.trim();
  if (!to) throw new Error('This Job has no Client contact email');

  const clientName = proposal.job.client?.name ?? 'Client';
  const pdf = await renderProposalPdf(proposal);
  const subject = `Proposal for ${clientName}`;

  await getMailer().send({
    to,
    subject,
    text:
      `Dear ${proposal.job.contactName ?? clientName},\n\n` +
      'Please find your proposal attached. Review, sign, and return it at your ' +
      'convenience to approve the work.\n\nThank you,\nRobust',
    attachments: [{ filename: 'proposal.pdf', content: pdf, contentType: 'application/pdf' }],
  });

  await db.transaction(async (tx) => {
    await tx.insert(emailMessages).values({ toAddress: to, subject, jobId });
    await stampStage(tx, NOTIFY_CLIENT_STAGE, jobId, user.id);
  });

  revalidatePath(clientPath(jobId));
  revalidatePath('/jobs');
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
  const user = await requirePm();

  const file = formData.get('document');
  if (!(file instanceof File) || file.size === 0) {
    throw new Error('Choose the signed Proposal document to upload');
  }

  const proposal = await db.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
  if (!proposal) throw new Error('There is no Proposal for this Job');

  const url = await saveUpload(`proposals/${jobId}`, file);

  await db.transaction(async (tx) => {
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
 * work phase: billable Jobs move to `awaiting_deposit` (the deposit gate, ADR
 * 0005), non-billable Jobs skip straight to `in_progress`. Any other response is
 * stamped without advancing the Job.
 */
export async function recordClientResponse(jobId: string, formData: FormData) {
  const user = await requirePm();

  const optionId = (formData.get('optionId') as string | null)?.trim();
  if (!optionId) throw new Error('Select the Client response');

  await db.transaction(async (tx) => {
    const option = await tx.query.stageOptions.findFirst({
      where: and(
        eq(stageOptions.id, optionId),
        eq(stageOptions.stageKey, RECORD_CLIENT_RESPONSE_STAGE),
      ),
    });
    if (!option) throw new Error('That is not a valid Client response');

    const proposal = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
    if (!proposal) throw new Error('There is no Proposal for this Job');

    const record = await stampStage(tx, RECORD_CLIENT_RESPONSE_STAGE, jobId, user.id);
    await tx.insert(stageRecordSelections).values({ stageRecordId: record.id, optionId });

    if (!isAcceptedResponse(option.label)) return;

    // Accepted/signed: sign the Proposal and release the Job to its work phase.
    if (proposal.status === 'signed') throw new Error('This Proposal is already signed');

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

    const category = await tx.query.clientCategories.findFirst({
      where: eq(clientCategories.id, job.categoryId),
      columns: { isBillable: true },
    });
    // Billable Jobs must clear the deposit gate first (ADR 0005); non-billable
    // Jobs skip it and begin work immediately.
    const nextStatus = category?.isBillable ? 'awaiting_deposit' : 'in_progress';

    await tx.update(jobs).set({ status: nextStatus, updatedAt: now }).where(eq(jobs.id, jobId));
  });

  revalidatePath(clientPath(jobId));
  revalidatePath('/jobs');
}
