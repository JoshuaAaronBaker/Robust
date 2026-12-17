'use server';
import { jobIsBillable } from '@/lib/jobs/preparation';
import { assertProject } from '@/lib/jobs/project-guard';
import { requireActiveUser } from '@/lib/access/jobs';
import { db } from '@/lib/db';
import { estimates, jobs, proposals, stageRecords, jobActivity } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { clientPoSatisfied } from '@/lib/jobs/workflow';
import type { JobFormState } from '@/lib/jobs/form-state';
import { saveUpload, resolveUploadedFile } from '@/lib/storage/uploads';
import { withEditableEstimate } from '@/lib/approvals/guards';

async function actor(jobId: string, finance = false) {
  const user = await requireActiveUser();
  const job = await db.query.jobs.findFirst({ where: eq(jobs.id, jobId), with: { category: true } });
  if (!job) throw new Error('Job not found');
    assertProject(job);
  if (user.role !== 'admin' && !(user.role === 'project_manager' && job.pmId === user.id) && !(finance && (user.role === 'general_manager' || user.isFinance))) throw new Error('Forbidden');
  return { user, job };
}
function refresh(jobId: string) { revalidatePath(`/jobs/${jobId}`, 'layout'); revalidatePath('/'); revalidatePath('/jobs'); }
const value = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

export async function saveLaborDiscount(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    await actor(jobId);
    const type = value(form, 'laborDiscountType');
    const raw = value(form, 'laborDiscountValue');
    if (type && type !== 'percent' && type !== 'amount') throw new Error('Choose a percentage or fixed amount');
    if (type && (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) > 9999999999.99)) throw new Error('Enter a non-negative discount with at most two decimal places');
    if (type === 'percent' && Number(raw) > 100) throw new Error('A percentage discount cannot exceed 100');
    await withEditableEstimate(jobId, { expectedVersion: value(form, 'expectedVersion') }, async tx => {
      await tx.update(estimates).set({ laborDiscountType: type === 'percent' ? 'percent' : type === 'amount' ? 'amount' : null, laborDiscountValue: type ? Number(raw).toFixed(2) : null, updatedAt: new Date() }).where(eq(estimates.jobId, jobId));
    });
    refresh(jobId); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to save labor discount' }; }
}

export async function saveCharges(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    await actor(jobId);
    const amounts = ['taxAmount', 'shippingAmount'].map(key => {
      const raw = value(form, key);
      if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) > 9999999999.99) throw new Error('Enter non-negative tax and shipping amounts with at most two decimal places');
      return Number(raw).toFixed(2);
    });
    await withEditableEstimate(jobId, { expectedVersion: value(form, 'expectedVersion') }, async tx => {
      await tx.update(estimates).set({ taxAmount: amounts[0], shippingAmount: amounts[1], updatedAt: new Date() }).where(eq(estimates.jobId, jobId));
    });
    refresh(jobId); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to save charges' }; }
}

export async function saveBlocker(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    const { user, job } = await actor(jobId);
    const note = value(form, 'blockerNote');
    if (note.length > 1000) throw new Error('Keep the blocker description under 1,000 characters');
    await db.transaction(async tx => {
      const [current] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
      if (['closed','paid','cancelled'].includes(current.status)) throw new Error('This job is closed');
      if (value(form, 'expectedVersion') !== current.updatedAt.toISOString()) throw new Error('The job changed. Refresh before saving');
      await tx.update(jobs).set({ blockerNote: note || null, updatedAt: new Date() }).where(eq(jobs.id, jobId));
      await tx.insert(jobActivity).values({ jobId, actorId: user.id, event: 'blocker_updated', detail: `Previous: ${job.blockerNote ?? 'none'}; New: ${note || 'none'}` });
    });
    refresh(jobId); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to save blocker' }; }
}

export async function saveClientPo(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    const { user, job } = await actor(jobId, true);
    if (!jobIsBillable(job)) throw new Error('Non-billable jobs do not require a Client PO');
    const required = value(form, 'clientPoRequired');
    if (!['yes', 'no', 'undecided'].includes(required)) throw new Error('Choose the Client PO requirement');
    const number = value(form, 'clientPoNumber');
    if (number.length > 200) throw new Error('Client PO number must be under 200 characters');
    // Do not permit an authorization already granted to be invalidated silently.
    if (!['intake', 'estimating', 'pending_approval', 'approved', 'awaiting_deposit', 'awaiting_client_po'].includes(job.status)) throw new Error('The Client PO is locked after work is authorized');
    if (value(form, 'expectedVersion') !== job.updatedAt.toISOString()) throw new Error('The job changed. Refresh before saving the Client PO');
    let url = job.clientPoDocumentUrl;
    const file = await resolveUploadedFile(form, jobId, 'client-pos', user.id);
    if (file instanceof File && file.size > 0) {
      if (file.size > 10 * 1024 * 1024 || !['application/pdf', 'image/png', 'image/jpeg'].includes(file.type)) throw new Error('Upload a PDF, PNG, or JPEG no larger than 10 MB');
      const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      const pdf = bytes[0] === 37 && bytes[1] === 80 && bytes[2] === 68 && bytes[3] === 70 && bytes[4] === 45;
      const png = bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
      const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
      const extension = file.type === 'application/pdf' && pdf ? 'pdf' : file.type === 'image/png' && png ? 'png' : file.type === 'image/jpeg' && jpeg ? 'jpg' : null;
      if (!extension) throw new Error('The document content must match its PDF or image type');
      const safeFile = new File([await file.arrayBuffer()], `client-po.${extension}`, { type: file.type });
      url = await saveUpload(`client-pos/${jobId}`, safeFile);
    }
    await db.transaction(async tx => {
      const [current] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
      if (current.updatedAt.toISOString() !== value(form, 'expectedVersion')) throw new Error('The job changed. Refresh before saving the Client PO');
      await tx.update(jobs).set({ clientPoRequired: required === 'undecided' ? null : required === 'yes', clientPoNumber: number || null, clientPoDocumentUrl: url, clientPoRecordedAt: number || url ? new Date() : null, updatedAt: new Date() }).where(eq(jobs.id, jobId));
      await tx.insert(jobActivity).values({ jobId, actorId: user.id, event: 'client_po_updated', detail: JSON.stringify({ before: { required: current.clientPoRequired, number: current.clientPoNumber, document: current.clientPoDocumentUrl }, after: { required, number, document: url } }) });
    });
    refresh(jobId); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to save Client PO' }; }
}

export async function authorizeWork(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    const { user } = await actor(jobId);
    await db.transaction(async tx => {
      const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
      if (!['awaiting_client_po', 'awaiting_deposit', 'in_progress'].includes(job.status)) throw new Error('Record client approval before authorizing work');
      const category = await tx.query.clientCategories.findFirst({ where: (table, { eq }) => eq(table.id, job.categoryId) });
      const proposal = await tx.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
      if (proposal?.status !== 'signed') throw new Error('The client must approve the proposal first');
      if ((job.isBillable ?? category?.isBillable) && !clientPoSatisfied(job)) throw new Error('Confirm the Client PO requirement and record a PO number or document if required');
      if (job.blockerNote) throw new Error('Resolve the project blocker before authorizing work');
      const existing = await tx.query.stageRecords.findFirst({ where: and(eq(stageRecords.jobId, jobId), eq(stageRecords.stageKey, 'authorizing_project_manager')) });
      if (existing) throw new Error('Work has already been authorized');
      if (value(form, 'expectedVersion') !== job.updatedAt.toISOString()) throw new Error('The job changed. Refresh before authorizing work');
      await tx.insert(jobActivity).values({ jobId, actorId: user.id, event: 'work_authorized', detail: value(form, 'note') || 'Client approval and PO requirements confirmed' });
      await tx.insert(stageRecords).values({ jobId, stageKey: 'authorizing_project_manager', completedAt: new Date(), completedById: user.id, note: value(form, 'note') || null });
      await tx.update(jobs).set({ status: 'in_progress', updatedAt: new Date() }).where(eq(jobs.id, jobId));
    });
    refresh(jobId); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to authorize work' }; }
}

export async function saveWorksheetNotes(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    await actor(jobId);
    const notes = value(form, 'notes');
    if (notes.length > 8000) throw new Error('Keep notes under 8,000 characters');
    await withEditableEstimate(jobId, { expectedVersion: value(form, 'expectedVersion') }, async tx => {
      await tx.update(estimates).set({ notes, updatedAt: new Date() }).where(eq(estimates.jobId, jobId));
    });
    refresh(jobId); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to save notes' }; }
}
