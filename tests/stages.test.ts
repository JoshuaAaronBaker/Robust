import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

// Drive the real action code against the real database; stub the session guard
// (real Users are created in beforeAll so stage stamps satisfy the FK) and
// revalidatePath (mirrors the other action tests). The session is mutated
// per-test to exercise the assignment-based authority guard.
const session: { user: Record<string, unknown> | null } = {
  user: { id: 'unset', role: 'project_manager', isActive: true },
};
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import {
  clientCategories,
  clients,
  jobs,
  stageOptions,
  stageRecords,
  users,
} from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import { completeStage, markStageNotApplicable } from '@/lib/actions/stages';
import {
  getStageTrackerForJob,
  getBoardForViewer,
  currentStageKey,
  getJobPhaseProgress,
} from '@/lib/workflow/stage-tracking';
import { PHASES, STAGES, phaseOfStage, stagesInPhase } from '@/lib/workflow/stages';

const TAG = 'Stages Integration';

let adminId: string;
let pmId: string;
let otherPmId: string;
let clientId: string;
let categoryId: string;
let jobId: string;
let assessmentOptionId: string;
let otherStageOptionId: string;

async function freshJob() {
  const [job] = await db
    .insert(jobs)
    .values({ clientId, categoryId, status: 'in_progress', pmId })
    .returning();
  return job.id;
}

beforeAll(async () => {
  const [admin] = await db.insert(users).values({ email: `${TAG}-admin@x.com`, name: 'Admin', role: 'admin', isActive: true }).returning();
  adminId = admin.id;
  const [pm] = await db.insert(users).values({ email: `${TAG}-pm@x.com`, name: 'Owner PM', role: 'project_manager', isActive: true }).returning();
  pmId = pm.id;
  const [other] = await db.insert(users).values({ email: `${TAG}-pm2@x.com`, name: 'Other PM', role: 'project_manager', isActive: true }).returning();
  otherPmId = other.id;

  const [category] = await db.insert(clientCategories).values({ name: `${TAG} Cat`, isBillable: true }).returning();
  categoryId = category.id;
  const [client] = await db.insert(clients).values({ name: `${TAG} Client` }).returning();
  clientId = client.id;

  // Two option values on a configurable stage; the second is on a different
  // stage to prove cross-stage options are rejected.
  const [opt] = await db.insert(stageOptions).values({ stageKey: 'project_assessment', label: 'Site walk', position: 0 }).returning();
  assessmentOptionId = opt.id;
  const [other2] = await db.insert(stageOptions).values({ stageKey: 'conduct_installation', label: 'Installed', position: 0 }).returning();
  otherStageOptionId = other2.id;
});

beforeEach(async () => {
  session.user = { id: pmId, role: 'project_manager', isActive: true };
  jobId = await freshJob();
});

afterAll(async () => {
  await db.delete(jobs).where(eq(jobs.clientId, clientId));
  await db.delete(stageOptions).where(inArray(stageOptions.id, [assessmentOptionId, otherStageOptionId]));
  await db.delete(clients).where(eq(clients.id, clientId));
  await db.delete(clientCategories).where(eq(clientCategories.id, categoryId));
  await db.delete(users).where(inArray(users.id, [adminId, pmId, otherPmId]));
  await pool.end();
});

describe('Job stage tracking + Kanban position (issue #11)', () => {
  it('advances a Job through 5 stages incl. one N/A; records timestamps, users, and Kanban position', async () => {
    // 1. incoming_job — completed
    await completeStage(jobId, 'incoming_job', new FormData());
    // 2. select_category — completed
    await completeStage(jobId, 'select_category', new FormData());
    // 3. project_assessment — completed with an option value + note
    const f = new FormData();
    f.append('optionId', assessmentOptionId);
    f.set('note', 'Surveyed the east wing');
    await completeStage(jobId, 'project_assessment', f);
    // 4. production_proposal_template — N/A (no Production Type on this Job)
    const naForm = new FormData();
    naForm.set('note', 'No production type');
    await markStageNotApplicable(jobId, 'production_proposal_template', naForm);
    // 5. develop_estimate_worksheet — completed
    await completeStage(jobId, 'develop_estimate_worksheet', new FormData());

    const tracker = (await getStageTrackerForJob(jobId))!;
    const byKey = new Map(tracker.statuses.map((s) => [s.stage.stageKey, s]));

    // Completions: timestamp + acting User recorded.
    const assessment = byKey.get('project_assessment')!;
    expect(assessment.state).toBe('completed');
    expect(assessment.completedAt).toBeInstanceOf(Date);
    expect(assessment.completedBy?.id).toBe(pmId);
    expect(assessment.selections).toEqual(['Site walk']);
    expect(assessment.note).toBe('Surveyed the east wing');

    // N/A: skipped, no completion timestamp, but actor recorded.
    const na = byKey.get('production_proposal_template')!;
    expect(na.state).toBe('na');
    expect(na.completedAt).toBeNull();
    expect(na.completedBy?.id).toBe(pmId);
    expect(na.note).toBe('No production type');

    // Untouched stage stays pending.
    expect(byKey.get('conduct_installation')!.state).toBe('pending');

    // Kanban position = the furthest stage *reached* = the highest-ordered
    // recorded stage. production_proposal_template (#7, N/A) outranks the
    // completed develop_estimate_worksheet (#6), so it's the current stage.
    expect(tracker.currentStageKey).toBe('production_proposal_template');
    // nextPendingStage = the first stage in order with no record yet. Stages 1,
    // 2 are done but select_vp (#3) was skipped over, so it's the next gap.
    expect(tracker.nextPendingStage?.stageKey).toBe('select_vp');
  });

  it('makes stage records immutable — re-recording a stage is rejected', async () => {
    await completeStage(jobId, 'incoming_job', new FormData());
    await expect(completeStage(jobId, 'incoming_job', new FormData())).rejects.toThrow(/already been recorded/i);
    await expect(markStageNotApplicable(jobId, 'incoming_job', new FormData())).rejects.toThrow(/already been recorded/i);

    const records = await db
      .select()
      .from(stageRecords)
      .where(and(eq(stageRecords.jobId, jobId), eq(stageRecords.stageKey, 'incoming_job')));
    expect(records).toHaveLength(1);
  });

  it('rejects an option value that belongs to a different stage', async () => {
    const f = new FormData();
    f.append('optionId', otherStageOptionId); // belongs to conduct_installation
    await expect(completeStage(jobId, 'project_assessment', f)).rejects.toThrow(/not valid for this stage/i);

    // The whole record rolled back — the stage is still pending.
    const tracker = (await getStageTrackerForJob(jobId))!;
    expect(tracker.statuses.find((s) => s.stage.stageKey === 'project_assessment')!.state).toBe('pending');
  });

  it('rejects an unknown stage key', async () => {
    await expect(completeStage(jobId, 'not_a_real_stage', new FormData())).rejects.toThrow(/unknown stage/i);
  });

  it('forbids a PM who is not the Job’s assigned PM', async () => {
    session.user = { id: otherPmId, role: 'project_manager', isActive: true };
    await expect(completeStage(jobId, 'incoming_job', new FormData())).rejects.toThrow(/forbidden/i);
  });

  it('lets an Admin act on any Job', async () => {
    session.user = { id: adminId, role: 'admin', isActive: true };
    await completeStage(jobId, 'incoming_job', new FormData());
    const tracker = (await getStageTrackerForJob(jobId))!;
    expect(tracker.statuses.find((s) => s.stage.stageKey === 'incoming_job')!.completedBy?.id).toBe(adminId);
  });

  it('places the Job in the right Kanban column for the viewer', async () => {
    await completeStage(jobId, 'select_category', new FormData());

    // Admin board sees the Job, bucketed under its current stage.
    const board = await getBoardForViewer({ id: adminId, role: 'admin' });
    const col = board.find((c) => c.stage?.stageKey === 'select_category');
    expect(col?.cards.some((card) => card.id === jobId)).toBe(true);

    // A fresh Job with no records sits in the leading "Not started" column.
    const freshId = await freshJob();
    const board2 = await getBoardForViewer({ id: adminId, role: 'admin' });
    const notStarted = board2.find((c) => c.stage === null)!;
    expect(notStarted.cards.some((card) => card.id === freshId)).toBe(true);
  });

  it('currentStageKey picks the furthest stage regardless of recording order', () => {
    expect(currentStageKey([])).toBeNull();
    expect(currentStageKey(['select_category', 'incoming_job'])).toBe('select_category');
    expect(currentStageKey(['conduct_installation', 'incoming_job'])).toBe('conduct_installation');
  });
});

describe('Phase model + progress (issue #21)', () => {
  it('maps every stage to a phase, with correct per-phase counts', () => {
    for (const s of STAGES) expect(s.phase).toBeTruthy();
    expect(stagesInPhase('intake_estimate')).toHaveLength(12);
    expect(stagesInPhase('client_action')).toHaveLength(3);
    expect(stagesInPhase('work_installation')).toHaveLength(10);
    expect(PHASES).toHaveLength(4);
    expect(PHASES[3].key).toBe('collections');
    expect(PHASES[3].stageBacked).toBe(false);
    expect(phaseOfStage('incoming_job')).toBe('intake_estimate');
    expect(phaseOfStage('notify_client')).toBe('client_action');
    expect(phaseOfStage('completion')).toBe('work_installation');
  });

  it('derives the current phase from the furthest stage reached', async () => {
    await db.insert(stageRecords).values([
      { stageKey: 'incoming_job', jobId, completedAt: new Date(), completedById: pmId },
      { stageKey: 'authorizing_project_manager', jobId, completedAt: new Date(), completedById: pmId },
    ]);
    const p = await getJobPhaseProgress(jobId, 'in_progress');
    const state = Object.fromEntries(p.phases.map((x) => [x.phase.key, x.state]));
    expect(state.intake_estimate).toBe('done');
    expect(state.client_action).toBe('done');
    expect(state.work_installation).toBe('current');
    expect(state.collections).toBe('upcoming');
    expect(p.currentStage?.stageKey).toBe('authorizing_project_manager');
    // First not-yet-recorded stage in order is select_category (#2).
    expect(p.nextPendingStage?.stageKey).toBe('select_category');
    // Phase counts reflect recorded stages.
    expect(p.phases.find((x) => x.phase.key === 'work_installation')!.completed).toBe(1);
    expect(p.phases.find((x) => x.phase.key === 'work_installation')!.total).toBe(10);
  });

  it('places the Job in Collections from its status, and marks it done when paid', async () => {
    const active = await getJobPhaseProgress(jobId, 'invoiced');
    expect(active.phases.find((x) => x.phase.key === 'collections')!.state).toBe('current');

    const done = await getJobPhaseProgress(jobId, 'paid');
    expect(done.phases.find((x) => x.phase.key === 'collections')!.state).toBe('done');
    expect(done.phases.find((x) => x.phase.key === 'intake_estimate')!.state).toBe('done');
  });
});
