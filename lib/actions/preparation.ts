'use server';

import { db } from '@/lib/db';
import { assessmentItems, estimates, jobs, jobActivity, lineItems, notifications, proposals, stageOptions, users } from '@/lib/db/schema';
import { and, asc, eq, max } from 'drizzle-orm';
import { requireActiveUser } from '@/lib/access/jobs';
import { DEFAULT_ASSESSMENT } from '@/lib/jobs/preparation';
import { financialSnapshot } from '@/lib/approvals/revisions';
import type { JobFormState } from '@/lib/jobs/form-state';
import { revalidatePath } from 'next/cache';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Job = typeof jobs.$inferSelect;
const value = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
function text(form: FormData, name: string, required = false) {
  const raw = value(form, name);
  if ((required && !raw) || raw.length > 4000) throw new Error(`${name} must ${required ? 'be provided and ' : ''}be under 4,000 characters`);
  return raw;
}
async function mutate(jobId: string, form: FormData, run: (tx: Tx, job: Job, user: Awaited<ReturnType<typeof requireActiveUser>>) => Promise<void>): Promise<JobFormState> {
  try {
    const user = await requireActiveUser();
    await db.transaction(async tx => {
      const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
      if (!job || job.workflow !== 'project' || !job.preparationStatus) throw new Error('This job does not use the Admin intake workflow');
      if (!['intake', 'estimating'].includes(job.status)) throw new Error('Preparation is locked during and after management review');
      if (value(form, 'jobVersion') !== job.updatedAt.toISOString()) throw new Error('This job changed. Refresh before saving');
      await run(tx, job, user);
      await tx.update(jobs).set({ updatedAt: new Date(Math.max(Date.now(), job.updatedAt.getTime() + 1)) }).where(eq(jobs.id, jobId));
    });
    revalidatePath(`/jobs/${jobId}`, 'layout'); revalidatePath('/jobs'); revalidatePath('/');
    return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to update preparation' }; }
}
function manager(job: Job, user: Awaited<ReturnType<typeof requireActiveUser>>) {
  return user.role === 'admin' || (user.role === 'project_manager' && user.id === job.pmId);
}
async function audit(tx: Tx, jobId: string, actorId: string, event: string, detail: string) {
  await tx.insert(jobActivity).values({ jobId, actorId, event, detail });
}
async function notify(tx: Tx, jobId: string, userId: string | null, message: string) {
  if (userId) await tx.insert(notifications).values({ jobId, userId, message });
}

export async function assignIntakeTeam(jobId: string, _state: JobFormState, form: FormData) {
  return mutate(jobId, form, async (tx, job, user) => {
    if (user.role !== 'admin') throw new Error('Only Admin can assign the PM and assessment employee');
    const pmId = value(form, 'pmId'), employeeId = value(form, 'employeeId');
    if (![pmId, employeeId].every(id => /^[0-9a-f-]{36}$/i.test(id))) throw new Error('Select a PM and employee');
    const pm = await tx.query.users.findFirst({ where: and(eq(users.id, pmId), eq(users.role, 'project_manager'), eq(users.isActive, true)) });
    const employee = await tx.query.users.findFirst({ where: and(eq(users.id, employeeId), eq(users.role, 'employee'), eq(users.isActive, true)) });
    if (!pm || !employee) throw new Error('Select an active PM and an active employee');
    const first = job.preparationStatus === 'admin_intake';
    const reason = text(form, 'reason', !first);
    if (first) {
      const options = await tx.select().from(stageOptions).where(and(eq(stageOptions.stageKey, 'project_assessment'), eq(stageOptions.isActive, true))).orderBy(asc(stageOptions.position));
      await tx.insert(assessmentItems).values((options.length ? options.map(o => o.label) : DEFAULT_ASSESSMENT).map((label, position) => ({ jobId, label, position })));
      await tx.insert(estimates).values({ jobId }).onConflictDoNothing();
      await tx.insert(proposals).values({ jobId }).onConflictDoNothing();
    }
    await tx.update(jobs).set({ pmId, responsibleEmployeeId: employeeId, preparationStatus: first ? 'assessment' : job.preparationStatus }).where(eq(jobs.id, jobId));
    await audit(tx, jobId, user.id, 'intake_assigned', `PM: ${job.pmId ?? 'unassigned'} → ${pm.name ?? pm.email} (${pm.id}); employee: ${job.responsibleEmployeeId ?? 'unassigned'} → ${employee.name ?? employee.email} (${employee.id}). ${reason}`);
    await notify(tx, jobId, employeeId, 'You are assigned to assess this job and draft its worksheet.');
    await notify(tx, jobId, pmId, 'You are the PM. The assigned employee will prepare the assessment and worksheet for your review.');
  });
}

export async function saveAssessmentItem(jobId: string, _state: JobFormState, form: FormData) {
  return mutate(jobId, form, async (tx, job, user) => {
    if (job.responsibleEmployeeId !== user.id || !['assessment', 'employee_draft'].includes(job.preparationStatus!)) throw new Error('Only the assigned employee can update an open assessment');
    const id = value(form, 'itemId');
    const item = await tx.query.assessmentItems.findFirst({ where: and(eq(assessmentItems.id, id), eq(assessmentItems.jobId, jobId)) });
    if (!item) throw new Error('Assessment item not found');
    const notes = text(form, 'notes');
    const completed = value(form, 'completed') === 'on';
    await tx.update(assessmentItems).set({ completed, notes, updatedById: user.id, updatedAt: new Date() }).where(eq(assessmentItems.id, id));
    await audit(tx, jobId, user.id, 'assessment_updated', `${item.label}: ${item.completed ? 'complete' : 'open'} → ${completed ? 'complete' : 'open'}. Previous notes: ${item.notes || 'none'}. Notes: ${notes || 'none'}`);
  });
}

export async function startWorksheetDraft(jobId: string, _state: JobFormState, form: FormData) {
  return mutate(jobId, form, async (tx, job, user) => {
    if (job.responsibleEmployeeId !== user.id || job.preparationStatus !== 'assessment') throw new Error('Only the assigned employee can start the draft after assessment');
    await tx.update(jobs).set({ preparationStatus: 'employee_draft', status: 'estimating' }).where(eq(jobs.id, jobId));
    await audit(tx, jobId, user.id, 'draft_started', 'Assessment reviewed; employee worksheet draft started. Provisional checklist items are guidance, not submission gates.');
  });
}

export async function saveEmployeeDraft(jobId: string, _state: JobFormState, form: FormData) {
  return mutate(jobId, form, async (tx, job, user) => {
    if (job.responsibleEmployeeId !== user.id || job.preparationStatus !== 'employee_draft') throw new Error('Only the assigned employee can edit an open worksheet draft');
    if (['wholesaleUnitCost', 'clientUnitPrice', 'discountType', 'discountValue', 'laborDiscountValue', 'taxAmount', 'shippingAmount'].some(key => form.has(key))) throw new Error('Pricing is managed by the PM');
    const estimate = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
    if (!estimate || estimate.approvedAt || value(form, 'estimateVersion') !== estimate.updatedAt.toISOString()) throw new Error('The worksheet changed. Refresh before saving');
    const before = { ...await financialSnapshot(tx, jobId), notes: estimate.notes };
    const action = value(form, 'action');
    if (action === 'notes') {
      await tx.update(estimates).set({ notes: text(form, 'notes') }).where(eq(estimates.id, estimate.id));
    } else {
      const lineId = value(form, 'lineId');
      const old = lineId ? await tx.query.lineItems.findFirst({ where: and(eq(lineItems.id, lineId), eq(lineItems.estimateId, estimate.id)) }) : null;
      if (lineId && !old) throw new Error('Worksheet line not found');
      if (action === 'delete') {
        if (!old) throw new Error('Choose a worksheet line');
        await tx.delete(lineItems).where(eq(lineItems.id, old.id));
      } else if (action === 'save') {
        const kind = value(form, 'kind');
        if (!['material', 'labor'].includes(kind) || (old && old.kind !== kind)) throw new Error('Choose a valid line type');
        const quantity = value(form, 'quantity');
        if (!/^\d+(\.\d{1,2})?$/.test(quantity) || Number(quantity) <= 0 || Number(quantity) > 999999.99) throw new Error('Enter a positive quantity or hours with at most two decimal places');
        const values = { description: text(form, 'description', true), quantity, modelNumber: kind === 'material' ? text(form, 'modelNumber') || null : null };
        if (old) await tx.update(lineItems).set(values).where(eq(lineItems.id, old.id));
        else {
          const [position] = await tx.select({ last: max(lineItems.position) }).from(lineItems).where(eq(lineItems.estimateId, estimate.id));
          await tx.insert(lineItems).values({ ...values, estimateId: estimate.id, kind: kind as 'material' | 'labor', position: (position.last ?? -1) + 1 });
        }
      } else throw new Error('Unknown draft action');
    }
    const revised = await tx.query.estimates.findFirst({ where: eq(estimates.id, estimate.id) });
    await tx.update(estimates).set({ updatedAt: new Date(Math.max(Date.now(), estimate.updatedAt.getTime() + 1)) }).where(eq(estimates.id, estimate.id));
    await audit(tx, jobId, user.id, 'worksheet_updated', JSON.stringify({ before, after: { ...await financialSnapshot(tx, jobId), notes: revised?.notes } }));
  });
}

export async function handoffWorksheet(jobId: string, _state: JobFormState, form: FormData) {
  return mutate(jobId, form, async (tx, job, user) => {
    const estimate = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
    if (!estimate || value(form, 'estimateVersion') !== estimate.updatedAt.toISOString()) throw new Error('The worksheet changed. Refresh before continuing');
    const returning = value(form, 'action') === 'return';
    if (returning) {
      if (!manager(job, user) || job.preparationStatus !== 'pm_review') throw new Error('Only the PM or Admin can return a worksheet under PM review');
      const reason = text(form, 'reason', true);
      await tx.update(jobs).set({ preparationStatus: 'employee_draft' }).where(eq(jobs.id, jobId));
      await audit(tx, jobId, user.id, 'draft_returned', reason);
      await notify(tx, jobId, job.responsibleEmployeeId, 'Worksheet returned by PM: ' + reason);
    } else {
      if (job.responsibleEmployeeId !== user.id || job.preparationStatus !== 'employee_draft') throw new Error('Only the assigned employee can submit an open draft');
      if (!await tx.query.lineItems.findFirst({ where: eq(lineItems.estimateId, estimate.id) })) throw new Error('Add at least one material or labor line before sending to the PM');
      await tx.update(jobs).set({ preparationStatus: 'pm_review' }).where(eq(jobs.id, jobId));
      await audit(tx, jobId, user.id, 'draft_submitted', 'Employee draft sent to PM for scope and pricing review.');
      await notify(tx, jobId, job.pmId, 'Employee worksheet ready for your scope and pricing review.');
    }
    await tx.update(estimates).set({ updatedAt: new Date(Math.max(Date.now(), estimate.updatedAt.getTime() + 1)) }).where(eq(estimates.id, estimate.id));
  });
}
