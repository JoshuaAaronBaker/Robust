'use server';
import { jobIsBillable } from '@/lib/jobs/preparation';
import { db } from '@/lib/db';
import { jobs, users, jobAssignments, jobActivity } from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import { requireJobAccess } from '@/lib/access/jobs';
import { getBilling } from '@/lib/billing/queries';
import type { JobFormState } from '@/lib/jobs/form-state';
import { revalidatePath } from 'next/cache';

export async function updateProjectWork(jobId: string, _state: JobFormState, form: FormData): Promise<JobFormState> {
  try {
    const { user, job: visible } = await requireJobAccess(jobId, 'edit');
    await db.transaction(async tx => {
      const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
      if (String(form.get('version')) !== job.updatedAt.toISOString()) throw new Error('This job changed. Refresh before continuing');
      const action = String(form.get('action'));
      const note = String(form.get('note') ?? '').trim();
      if (['complete','cancel'].includes(action) && !note) throw new Error('A completion summary or cancellation reason is required');
      if (['closed','cancelled','paid'].includes(job.status)) throw new Error('This job is closed');
      let detail = note;
      if (action === 'assign') {
        const ids = Array.from(new Set(form.getAll('team').map(String)));
        const active = ids.length ? await tx.select().from(users).where(and(inArray(users.id, ids), eq(users.isActive, true))) : [];
        if (active.length !== ids.length) throw new Error('Choose active team members');
        const old = await tx.select().from(jobAssignments).where(eq(jobAssignments.jobId, jobId));
        await tx.delete(jobAssignments).where(eq(jobAssignments.jobId, jobId));
        if (ids.length) await tx.insert(jobAssignments).values(ids.map(userId => ({ jobId, userId })));
        detail = `Team changed from ${old.map(a=>a.userId).join(', ') || 'none'} to ${ids.join(', ') || 'none'}`;
      } else if (action === 'schedule') {
        if (job.status !== 'in_progress') throw new Error('Authorize work before scheduling installation');
        const raw = String(form.get('date') ?? '');
        const scheduledAt = new Date(raw+'T12:00:00Z');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(scheduledAt.getTime()) || scheduledAt.toISOString().slice(0,10) !== raw) throw new Error('Choose a valid installation date');
        await tx.update(jobs).set({ scheduledAt }).where(eq(jobs.id, jobId));
        detail = `Installation changed from ${job.scheduledAt?.toISOString().slice(0,10) ?? 'unscheduled'} to ${raw}`;
      } else if (action === 'complete') {
        if (job.status !== 'in_progress' || job.blockerNote) throw new Error('Work must be in progress with no unresolved blocker');
        const billing = await getBilling(jobId, tx);
        const settled = !!billing.snapshot && billing.uninvoicedCents === 0 && billing.outstandingCents === 0;
        await tx.update(jobs).set({ workCompletedAt: new Date(), status: !jobIsBillable(visible) || settled ? 'closed' : 'ready_to_invoice' }).where(eq(jobs.id, jobId));
      } else if (action === 'cancel') {
        const billing = await getBilling(jobId, tx);
        if (billing.invoicedCents || billing.paidCents) throw new Error('Resolve billing before cancelling a job');
        await tx.update(jobs).set({ status: 'cancelled', blockerNote: note }).where(eq(jobs.id, jobId));
      } else throw new Error('Unknown work action');
      await tx.update(jobs).set({ updatedAt: new Date() }).where(eq(jobs.id, jobId));
      await tx.insert(jobActivity).values({ jobId, actorId: user.id, event: action, detail });
    });
    revalidatePath(`/jobs/${jobId}`, 'layout'); revalidatePath('/jobs'); revalidatePath('/'); return {};
  } catch (error) { return { error: error instanceof Error ? error.message : 'Unable to update work' }; }
}
