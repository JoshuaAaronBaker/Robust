import { db } from '@/lib/db';
import { jobs, stageOptions, stageRecords } from '@/lib/db/schema';
import { asc, eq, inArray } from 'drizzle-orm';
import {
  PHASES,
  STAGES,
  getStage,
  phaseIndex,
  phaseOfStage,
  stagesInPhase,
  type PhaseDefinition,
  type PhaseKey,
  type StageDefinition,
} from '@/lib/workflow/stages';
import { listJobsForViewer, type JobListItem, type JobListViewer } from '@/lib/jobs/queries';

/**
 * The Job stage-tracking engine (ADR 0002). The ~26 stages are FIXED IN CODE
 * (`STAGES`) and ordered; this module projects a Job's `stage_records` onto that
 * fixed list to answer two questions the UI needs:
 *
 *   1. Per Job, what is the status of every stage — completed (with its date
 *      stamp, acting User, chosen option values, and note), skipped (N/A), or
 *      still pending?
 *   2. Where does a Job sit on the Kanban board — i.e. its **current stage**,
 *      defined as the furthest stage it has reached (the highest-ordered stage
 *      that carries a record, whether completed or N/A).
 *
 * Stage definitions never change at runtime; only the admin-configured option
 * values and the per-Job records do. Records are immutable once written, so the
 * projection is a pure read over append-only data.
 */

/** A stage's status on one Job, with the record detail when one exists. */
export type StageStatus = {
  stage: StageDefinition;
  state: 'completed' | 'na' | 'pending';
  recordId: string | null;
  completedAt: Date | null;
  completedBy: { id: string; name: string | null; email: string } | null;
  note: string | null;
  /** Chosen dropdown option value(s) for the record (multi-select supported). */
  selections: string[];
};

const STAGE_INDEX = new Map(STAGES.map((s, i) => [s.stageKey, i]));

/**
 * The Job's current stage = the highest-ordered stage that carries a record
 * (completed or N/A). Returns null when the Job has no records yet ("not
 * started"). This is exactly the Kanban column a Job's card belongs in.
 */
export function currentStageKey(recordedStageKeys: Iterable<string>): string | null {
  let bestIndex = -1;
  for (const key of Array.from(recordedStageKeys)) {
    const idx = STAGE_INDEX.get(key);
    if (idx !== undefined && idx > bestIndex) bestIndex = idx;
  }
  return bestIndex === -1 ? null : STAGES[bestIndex].stageKey;
}

/**
 * Full per-stage status for one Job, in fixed stage order, plus the Job context
 * and the admin-configured option values for each stage key. Returns undefined
 * if the Job does not exist.
 */
export async function getStageTrackerForJob(jobId: string) {
  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, jobId),
    with: { client: true, projectType: true, productionType: true, pm: true },
  });
  if (!job) return undefined;

  const records = await db.query.stageRecords.findMany({
    where: eq(stageRecords.jobId, jobId),
    with: {
      completedBy: { columns: { id: true, name: true, email: true } },
      selections: { with: { option: { columns: { label: true } } } },
    },
    orderBy: [asc(stageRecords.createdAt)],
  });

  // One status per stage occurrence. If a stage somehow has multiple records,
  // the most recent wins for display (records are append-only).
  const byStage = new Map<string, (typeof records)[number]>();
  for (const r of records) byStage.set(r.stageKey, r);

  const statuses: StageStatus[] = STAGES.map((stage) => {
    const r = byStage.get(stage.stageKey);
    if (!r) {
      return { stage, state: 'pending', recordId: null, completedAt: null, completedBy: null, note: null, selections: [] };
    }
    return {
      stage,
      state: r.notApplicable ? 'na' : 'completed',
      recordId: r.id,
      completedAt: r.completedAt,
      completedBy: r.completedBy ?? null,
      note: r.note,
      selections: r.selections.map((s) => s.option.label),
    };
  });

  const options = await getStageOptionsByKey();

  return {
    job,
    statuses,
    optionsByStage: options,
    currentStageKey: currentStageKey(Array.from(byStage.keys())),
    nextPendingStage: statuses.find((s) => s.state === 'pending')?.stage ?? null,
  };
}

export type StageTracker = NonNullable<Awaited<ReturnType<typeof getStageTrackerForJob>>>;

/** Active admin-configured option values grouped by stage key (ADR 0002). */
export async function getStageOptionsByKey() {
  const rows = await db
    .select({ id: stageOptions.id, stageKey: stageOptions.stageKey, label: stageOptions.label })
    .from(stageOptions)
    .where(eq(stageOptions.isActive, true))
    .orderBy(asc(stageOptions.position));

  const byKey = new Map<string, { id: string; label: string }[]>();
  for (const o of rows) {
    const list = byKey.get(o.stageKey) ?? [];
    list.push({ id: o.id, label: o.label });
    byKey.set(o.stageKey, list);
  }
  return byKey;
}

/* ------------------------------------------------------------------ */
/* Kanban board projection                                             */
/* ------------------------------------------------------------------ */

export type BoardCard = JobListItem & { currentStageKey: string | null };

export type BoardColumn = {
  /** null = the leading "Not started" column for Jobs with no records yet. */
  stage: StageDefinition | null;
  cards: BoardCard[];
};

/**
 * The Kanban board for a viewer (ADR 0002/0006). Jobs are role-scoped exactly
 * like the Job list (Admin/GM all, PM their assigned, Employee their team —
 * read-only) and bucketed into one column per fixed stage, in stage order, with
 * a leading "Not started" column. Each Job's column is its current stage.
 *
 * Stage records for all visible Jobs are loaded in a single query and grouped in
 * memory, so the board is two queries regardless of Job count.
 */
export async function getBoardForViewer(viewer: JobListViewer): Promise<BoardColumn[]> {
  const visibleJobs = await listJobsForViewer(viewer);

  const stageByJob = new Map<string, string[]>();
  if (visibleJobs.length > 0) {
    const records = await db
      .select({ jobId: stageRecords.jobId, stageKey: stageRecords.stageKey })
      .from(stageRecords)
      .where(inArray(stageRecords.jobId, visibleJobs.map((j) => j.id)));
    for (const r of records) {
      const list = stageByJob.get(r.jobId) ?? [];
      list.push(r.stageKey);
      stageByJob.set(r.jobId, list);
    }
  }

  const cards: BoardCard[] = visibleJobs.map((job) => ({
    ...job,
    currentStageKey: currentStageKey(stageByJob.get(job.id) ?? []),
  }));

  // One column per fixed stage, in order, with a leading "Not started" bucket.
  const columns: BoardColumn[] = [
    { stage: null, cards: [] },
    ...STAGES.map((stage) => ({ stage, cards: [] as BoardCard[] })),
  ];
  const columnByKey = new Map<string | null, BoardColumn>();
  for (const col of columns) columnByKey.set(col.stage?.stageKey ?? null, col);

  for (const card of cards) {
    (columnByKey.get(card.currentStageKey) ?? columns[0]).cards.push(card);
  }

  return columns;
}

/* ------------------------------------------------------------------ */
/* Phase progress (issue #21)                                          */
/* ------------------------------------------------------------------ */

/** Job statuses that put a Job in the Collections phase (ADR 0001/0012). */
const COLLECTIONS_ACTIVE = new Set(['ready_to_invoice', 'invoiced']);
const COLLECTIONS_DONE = new Set(['paid', 'closed']);

/**
 * The single workflow phase a Job is currently in (issue #22). Collections (from
 * job status) takes precedence; otherwise it's the phase of the furthest stage
 * reached, defaulting to the first phase for a not-yet-started Job. Pure — used
 * to bucket Jobs into the Dashboard's phase board.
 */
export function phaseForJob(curStageKey: string | null, jobStatus: string): PhaseKey {
  if (COLLECTIONS_DONE.has(jobStatus) || COLLECTIONS_ACTIVE.has(jobStatus)) return 'collections';
  if (curStageKey) return phaseOfStage(curStageKey) ?? 'intake_estimate';
  return 'intake_estimate';
}

export type PhaseState = 'done' | 'current' | 'upcoming';
export type PhaseProgress = {
  phase: PhaseDefinition;
  state: PhaseState;
  completed: number; // recorded stages in this phase (0 for Collections)
  total: number; // total stages in this phase (0 for Collections)
};

/**
 * A Job's progress across the four workflow phases (issue #21). The three
 * stage-backed phases derive their state from the furthest stage reached; the
 * Collections phase derives from the Job's status (invoice/payment driven, ADR
 * 0001/0012), since no stage_records back it. Also returns the current stage and
 * the next not-yet-recorded stage (the Overview's next-action CTA). N/A stages
 * count as recorded — they're addressed, just skipped.
 */
export async function getJobPhaseProgress(jobId: string, jobStatus: string) {
  const records = await db
    .select({ stageKey: stageRecords.stageKey })
    .from(stageRecords)
    .where(eq(stageRecords.jobId, jobId));
  const recorded = new Set(records.map((r) => r.stageKey));

  const curStageKey = currentStageKey(Array.from(recorded));
  const collectionsDone = COLLECTIONS_DONE.has(jobStatus);

  // Which phase is the Job currently in?
  let currentPhaseIdx: number;
  if (collectionsDone || COLLECTIONS_ACTIVE.has(jobStatus)) {
    currentPhaseIdx = phaseIndex('collections');
  } else if (curStageKey) {
    currentPhaseIdx = phaseIndex(phaseOfStage(curStageKey)!);
  } else {
    currentPhaseIdx = 0; // not started — sits in the first phase
  }

  const phases: PhaseProgress[] = PHASES.map((phase, i) => {
    let completed = 0;
    let total = 0;
    if (phase.stageBacked) {
      const inPhase = stagesInPhase(phase.key as Exclude<typeof phase.key, 'collections'>);
      total = inPhase.length;
      completed = inPhase.filter((s) => recorded.has(s.stageKey)).length;
    }

    let state: PhaseState;
    if (phase.key === 'collections' && collectionsDone) state = 'done';
    else if (i < currentPhaseIdx) state = 'done';
    else if (i === currentPhaseIdx) state = 'current';
    else state = 'upcoming';

    return { phase, state, completed, total };
  });

  const nextPendingStage = STAGES.find((s) => !recorded.has(s.stageKey)) ?? null;

  return {
    phases,
    currentStage: curStageKey ? (getStage(curStageKey) ?? null) : null,
    nextPendingStage,
    collectionsDone,
  };
}

export type JobPhaseProgress = Awaited<ReturnType<typeof getJobPhaseProgress>>;
