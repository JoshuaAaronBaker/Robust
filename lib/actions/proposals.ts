'use server';
import { freezeProposal } from '@/lib/proposals/snapshots';
import { requireProjectJob } from '@/lib/jobs/project-guard';

import { db } from '@/lib/db';
import { estimates, jobs, lineItems, proposals } from '@/lib/db/schema';
import { and, eq, max } from 'drizzle-orm';
import { requireCompletedReview, withEditableEstimate, type ApprovalTx } from '@/lib/approvals/guards';
import { requireJobAccess } from '@/lib/access/jobs';
import { revalidatePath } from 'next/cache';
import { parseProposalContent } from '@/lib/proposals/content';
import type { JobFormState } from '@/lib/jobs/form-state';

/** Scope and pricing share the same lock, revision history, and review version. */
export async function saveProposalContent(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    await requireProjectJob(jobId);
    await requireProposalEditor(jobId);
    const content = parseProposalContent(form);
    await withEditableEstimate(jobId, { expectedVersion: String(form.get('expectedVersion') ?? '') }, async tx => {
      const proposal = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
      const snapshot = await tx.query.proposalSnapshots.findFirst({ where: (table, { eq }) => eq(table.jobId, jobId) });
      if (!proposal || proposal.status !== 'draft' || snapshot) throw new Error('Only an unreleased draft proposal can be edited');
      await tx.update(proposals).set({ content, updatedAt: new Date() }).where(eq(proposals.id, proposal.id));
    });
    revalidatePath(`/jobs/${jobId}`, 'layout');
    return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to save proposal details' }; }
}

/**
 * The Proposal builder (workflow stage 10 "Convert Estimate to Proposal"). A PM
 * or Admin turns the Job's Estimate into the client-facing Proposal: the same
 * material line set gets a manually-set client price per line, Labor lines are
 * added (Proposal-only), and an optional discount is entered (ADR 0001).
 *
 * The Proposal reuses the Estimate's single line set — material lines are not
 * copied. Setting a client price writes `clientUnitPrice` on the shared line;
 * Labor lines are added as `kind='labor'` rows on the same Estimate. Totals are
 * never stored — they're derived from the lines at read time (see queries.ts).
 */

async function requireProposalEditor(jobId: string) {
  return (await requireJobAccess(jobId, 'edit')).user;
}

function field(formData: FormData, key: string): string | null {
  const value = (formData.get(key) as string | null)?.trim();
  return value ? value : null;
}

function money(formData: FormData, key: string): string | null {
  const raw = field(formData, key);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${key} must be a non-negative number`);
  return n.toFixed(2);
}

function quantity(formData: FormData): string {
  const raw = field(formData, 'quantity');
  if (!raw) return '1';
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error('Quantity must be a positive number');
  return String(n);
}

function path(jobId: string) {
  return `/jobs/${jobId}/proposal`;
}

/** Next free position within the Job's line set, so new labor lines append in order. */
async function nextPosition(estimateId: string, tx: ApprovalTx): Promise<number> {
  const [{ value } = { value: null }] = await tx
    .select({ value: max(lineItems.position) })
    .from(lineItems)
    .where(eq(lineItems.estimateId, estimateId));
  return (value ?? -1) + 1;
}

/* ------------------------------------------------------------------ */
/* Create — one per Job, derived from the existing Estimate            */
/* ------------------------------------------------------------------ */

/**
 * Start the Proposal for a Job. The Estimate must exist first — its material
 * lines are the Proposal's material lines (seeded one-way, ADR 0001). The unique
 * constraint on `proposals.jobId` is the real one-per-Job guard; the read here
 * just turns a violation into a clean message.
 */
export async function createProposal(jobId: string) {
  await requireProjectJob(jobId);
  await requireProposalEditor(jobId);

  await withEditableEstimate(jobId, {}, async (tx) => {
    const estimate = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
    if (!estimate) throw new Error('Build the Estimate before starting the Proposal');

    const existing = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
    if (existing) throw new Error('This Job already has a Proposal');

    await tx.insert(proposals).values({ jobId });
  });

  revalidatePath(path(jobId));
  revalidatePath(`/jobs/${jobId}/estimate`);
}

/* ------------------------------------------------------------------ */
/* Material lines — client price only (cost stays on the Estimate)      */
/* ------------------------------------------------------------------ */

/**
 * Set the client unit price on a material line. This is the one Proposal input
 * on a material line; the markup % is derived for display, never entered. The
 * line's wholesale cost, description, and Vendor stay owned by the Estimate.
 */
export async function setLineClientPrice(lineId: string, jobId: string, formData: FormData) {
  await requireProjectJob(jobId);
  await requireProposalEditor(jobId);
  await withEditableEstimate(jobId, { lineId, expectedVersion: String(formData.get('expectedVersion') ?? '') }, async tx => {

  const [line] = await tx.select().from(lineItems).where(eq(lineItems.id, lineId)).limit(1);
  if (!line) throw new Error('Line not found');
  if (line.kind !== 'material') throw new Error('Only material lines carry a separate client price here');

  await tx
    .update(lineItems)
    .set({ clientUnitPrice: money(formData, 'clientUnitPrice') })
    .where(eq(lineItems.id, lineId));

  });
  revalidatePath(`/jobs/${jobId}`, 'layout');
}

/* ------------------------------------------------------------------ */
/* Labor lines — Proposal-only (client price, no wholesale, no markup) */
/* ------------------------------------------------------------------ */

export async function addLaborLine(estimateId: string, jobId: string, formData: FormData) {
  await requireProjectJob(jobId);
  await requireProposalEditor(jobId);
  await withEditableEstimate(jobId, { estimateId, expectedVersion: String(formData.get('expectedVersion') ?? '') }, async tx => {

  const description = field(formData, 'description');
  if (!description) throw new Error('Labor description is required');

  await tx.insert(lineItems).values({
    estimateId,
    kind: 'labor',
    description,
    quantity: quantity(formData),
    clientUnitPrice: money(formData, 'clientUnitPrice'),
    position: await nextPosition(estimateId, tx),
  });

  });
  revalidatePath(`/jobs/${jobId}`, 'layout');
}

export async function updateLaborLine(lineId: string, jobId: string, formData: FormData) {
  await requireProjectJob(jobId);
  await requireProposalEditor(jobId);
  await withEditableEstimate(jobId, { lineId, expectedVersion: String(formData.get('expectedVersion') ?? '') }, async tx => {

  const description = field(formData, 'description');
  if (!description) throw new Error('Labor description is required');

  await tx
    .update(lineItems)
    .set({
      description,
      quantity: quantity(formData),
      clientUnitPrice: money(formData, 'clientUnitPrice'),
    })
    .where(and(eq(lineItems.id, lineId), eq(lineItems.kind, 'labor')));

  });
  revalidatePath(`/jobs/${jobId}`, 'layout');
}

export async function deleteLaborLine(lineId: string, jobId: string, formData: FormData) {
  await requireProjectJob(jobId);
  await requireProposalEditor(jobId);
  await withEditableEstimate(jobId, { lineId, expectedVersion: String(formData.get('expectedVersion') ?? '') }, async tx => {
  await tx.delete(lineItems).where(and(eq(lineItems.id, lineId), eq(lineItems.kind, 'labor')));
  });
  revalidatePath(`/jobs/${jobId}`, 'layout');
}

/* ------------------------------------------------------------------ */
/* Send — gated on Estimate approval (the management gate, issue #7)    */
/* ------------------------------------------------------------------ */

/**
 * Release the Proposal to the Client by marking it `sent`. This is the gate the
 * management approval slice enforces server-side: the Job's Estimate must carry
 * an approval stamp (`estimates.approvedAt`) first, or the send is rejected. The
 * actual Client notification + signed-Proposal upload land in a later slice;
 * this just flips the status behind the gate so the gate can't be bypassed by
 * skipping the review view.
 */
export async function sendProposal(jobId: string) {
  await requireProjectJob(jobId);
  await requireProposalEditor(jobId);

  await db.transaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!job || ['cancelled','closed','paid'].includes(job.status)) throw new Error('This job is closed');
    const proposal = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
    if (!proposal) throw new Error('There is no Proposal to send');
    if (proposal.status === 'signed') throw new Error('This Proposal has already been signed');

    await requireCompletedReview(tx, jobId);
    await freezeProposal(tx, jobId);

    await tx
      .update(proposals)
      .set({ status: 'sent', updatedAt: new Date() })
      .where(eq(proposals.jobId, jobId));
  });

  revalidatePath(path(jobId));
  revalidatePath(`/jobs/${jobId}/estimate`);
}

/* ------------------------------------------------------------------ */
/* Discount — optional, prompted for returning Clients (ADR 0001)      */
/* ------------------------------------------------------------------ */

/**
 * Set or clear the Proposal's discount. Accepts a percent or a fixed amount;
 * an empty/absent value clears it. The discount is applied to totals at read
 * time and never auto-derived from the Client (the returning flag only prompts).
 */
export async function setDiscount(jobId: string, formData: FormData) {
  await requireProjectJob(jobId);
  await requireProposalEditor(jobId);
  await withEditableEstimate(jobId, { expectedVersion: String(formData.get('expectedVersion') ?? '') }, async tx => {

  const type = field(formData, 'discountType');
  const rawValue = field(formData, 'discountValue');

  if (!type || !rawValue) {
    await tx
      .update(proposals)
      .set({ discountType: null, discountValue: null, updatedAt: new Date() })
      .where(eq(proposals.jobId, jobId));
      return;
  }

  if (type !== 'percent' && type !== 'amount') throw new Error('Invalid discount type');
  const value = Number(rawValue);
  if (!Number.isFinite(value) || value < 0) throw new Error('Discount must be a non-negative number');
  if (type === 'percent' && value > 100) throw new Error('A percent discount cannot exceed 100');

  await tx
    .update(proposals)
    .set({ discountType: type, discountValue: value.toFixed(2), updatedAt: new Date() })
    .where(eq(proposals.jobId, jobId));

  });
  revalidatePath(`/jobs/${jobId}`, 'layout');
}
