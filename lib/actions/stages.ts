'use server';
import { assertProject } from '@/lib/jobs/project-guard';

import { db } from '@/lib/db';
import { jobs, stageOptions, stageRecords, stageRecordSelections } from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { getStage } from '@/lib/workflow/stages';

/**
 * Recording Job workflow stages (ADR 0002/0006). A stage is advanced by writing
 * an immutable `stage_records` row: either **completed** (date-stamped with the
 * acting User) or **N/A** (skipped — no completion timestamp). Optional
 * admin-configured dropdown value(s) and a free-text note are captured at the
 * moment the record is written.
 *
 * Authority comes from assignment (ADR 0006): the Job's assigned PM owns its
 * workflow, and an Admin may act on any Job. Records are immutable once written —
 * re-recording an already-tracked stage is rejected, so there is no edit path to
 * a past completion.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Actor guard: the acting User must be an Admin, or the Job's assigned PM
 * (ADR 0006). Anyone else — including a PM on someone else's Job — is forbidden.
 */
async function requireStageActor(jobId: string) {
  const session = await auth();
  const user = session?.user;
  if (!user?.isActive) throw new Error('Forbidden');

  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, jobId),
    columns: { id: true, pmId: true, workflow: true },
  });
  if (!job) throw new Error('Job not found');
    assertProject(job);

  const isOwningPm = user.role === 'project_manager' && job.pmId === user.id;
  if (user.role !== 'admin' && !isOwningPm) throw new Error('Forbidden');
  return user;
}

function note(formData: FormData): string | null {
  const value = (formData.get('note') as string | null)?.trim();
  return value ? value : null;
}

/** Guard immutability: a stage already carrying a record cannot be re-recorded. */
async function assertNotRecorded(tx: Tx, jobId: string, stageKey: string) {
  const existing = await tx.query.stageRecords.findFirst({
    where: and(eq(stageRecords.jobId, jobId), eq(stageRecords.stageKey, stageKey)),
    columns: { id: true },
  });
  if (existing) throw new Error('This stage has already been recorded and cannot be changed');
}

/** Validate that every chosen option belongs to this stage, then store them. */
async function attachSelections(tx: Tx, recordId: string, stageKey: string, optionIds: string[]) {
  if (optionIds.length === 0) return;
  const valid = await tx
    .select({ id: stageOptions.id })
    .from(stageOptions)
    .where(and(eq(stageOptions.stageKey, stageKey), inArray(stageOptions.id, optionIds)));
  if (valid.length !== optionIds.length) {
    throw new Error('One or more selected options are not valid for this stage');
  }
  await tx.insert(stageRecordSelections).values(optionIds.map((optionId) => ({ stageRecordId: recordId, optionId })));
}

function revalidate(jobId: string) {
  revalidatePath(`/jobs/${jobId}/stages`);
  revalidatePath('/board');
  revalidatePath('/jobs');
}

/* ------------------------------------------------------------------ */
/* Complete a stage — date-stamped with the acting User                */
/* ------------------------------------------------------------------ */

/**
 * Record a stage as complete: a `stage_records` row stamped `completed_at = now`
 * with the acting User, plus any chosen option values and a note. Rejected if
 * the stage key is unknown or the stage has already been recorded (immutable).
 */
export async function completeStage(jobId: string, stageKey: string, formData: FormData) {
  const user = await requireStageActor(jobId);

  const stage = getStage(stageKey);
  if (!stage) throw new Error('Unknown stage');
  if (['management_review_approval', 'convert_estimate_to_proposal', 'combine_estimate_with_proposal'].includes(stageKey)) throw new Error('Use the four-step review; approval stages cannot be completed or skipped manually');
  if (stageKey === 'select_pm') throw new Error('The responsible VP must select the PM from the Job overview');

  if (['completion', 'completed_job', 'assign_team_members', 'schedule_install_preassemble', 'notify_client', 'receive_from_client', 'record_client_response', 'generate_purchase_orders'].includes(stageKey)) throw new Error('Use the dedicated job action; this checklist does not perform business operations');
  if (stageKey === 'authorizing_project_manager') throw new Error('Authorize work from the Client PO section');

  const optionIds = (formData.getAll('optionId') as string[]).map((s) => s.trim()).filter(Boolean);

  await db.transaction(async (tx) => {
    await assertNotRecorded(tx, jobId, stageKey);
    const [record] = await tx
      .insert(stageRecords)
      .values({ stageKey, jobId, completedAt: new Date(), completedById: user.id, note: note(formData) })
      .returning();
    await attachSelections(tx, record.id, stageKey, optionIds);
  });

  revalidate(jobId);
}

/* ------------------------------------------------------------------ */
/* Mark a stage N/A — skipped without a completion timestamp           */
/* ------------------------------------------------------------------ */

/**
 * Skip a stage as Not Applicable: a `stage_records` row with `not_applicable =
 * true` and **no** completion timestamp (ADR 0002). The acting User is still
 * recorded for audit, and a note may explain the skip. Immutable like any
 * record — an already-tracked stage cannot be marked N/A.
 */
export async function markStageNotApplicable(jobId: string, stageKey: string, formData: FormData) {
  const user = await requireStageActor(jobId);

  const stage = getStage(stageKey);
  if (!stage) throw new Error('Unknown stage');
  if (['management_review_approval', 'convert_estimate_to_proposal', 'combine_estimate_with_proposal'].includes(stageKey)) throw new Error('Use the four-step review; approval stages cannot be completed or skipped manually');
  if (['completion', 'completed_job', 'assign_team_members', 'schedule_install_preassemble', 'notify_client', 'receive_from_client', 'record_client_response', 'generate_purchase_orders'].includes(stageKey)) throw new Error('Use the dedicated job action; this checklist does not perform business operations');
  if (stageKey === 'authorizing_project_manager') throw new Error('Work authorization cannot be skipped; use the Client PO section');
  if (stageKey === 'select_pm') throw new Error('PM selection cannot be skipped; the responsible VP must select a PM');

  await db.transaction(async (tx) => {
    await assertNotRecorded(tx, jobId, stageKey);
    await tx.insert(stageRecords).values({
      stageKey,
      jobId,
      notApplicable: true,
      completedAt: null,
      completedById: user.id,
      note: note(formData),
    });
  });

  revalidate(jobId);
}
