import { db } from '@/lib/db';
import { jobs, purchaseOrders, stageRecords } from '@/lib/db/schema';
import { desc, eq, inArray, type SQL } from 'drizzle-orm';
import { listJobsForViewer, type JobListItem, type JobListViewer } from '@/lib/jobs/queries';
import { currentStageKey, phaseForJob } from '@/lib/workflow/stage-tracking';
import { PHASES, type PhaseDefinition, type PhaseKey } from '@/lib/workflow/stages';

/**
 * The role-aware Dashboard read-model (issue #22, ADR 0002/0006). One viewer
 * gets three things:
 *
 *   1. A **phase board** — the Jobs they may see (role-scoped exactly like the
 *      Job list) bucketed into the four workflow phases.
 *   2. A **pipeline** snapshot (Job counts per phase), derived from the board.
 *   3. **Action queues** scoped by *capability*, not role visibility, since
 *      capabilities are cross-cutting (ADR 0006): an Approver sees every Estimate
 *      pending review; a Finance user sees every pending PO and deposit-gated Job;
 *      a PM sees their own Jobs; an Employee sees their team's Jobs.
 *
 * Built from the role-scoped Job list plus a single batched stage-record read,
 * then a couple of capability-gated queries — bounded query count regardless of
 * Job volume.
 */

export type DashboardViewer = {
  id: string;
  role: 'admin' | 'general_manager' | 'project_manager' | 'employee';
  isApprover: boolean;
  isFinance: boolean;
};

export type DashboardCard = JobListItem & { phaseKey: PhaseKey };

export type PhaseColumn = { phase: PhaseDefinition; cards: DashboardCard[] };

export type PendingPo = {
  id: string;
  jobId: string;
  clientName: string | null;
  vendorName: string;
};

export type JobRef = { id: string; clientName: string | null; status: string };

export type Dashboard = {
  board: PhaseColumn[];
  pipeline: { key: PhaseKey; name: string; count: number }[];
  queues: {
    pendingApproval?: JobRef[];
    posToApprove?: PendingPo[];
    depositsToRecord?: JobRef[];
    myJobs?: DashboardCard[];
    teamJobs?: DashboardCard[];
  };
};

/**
 * Role-scoped Jobs augmented with their current workflow phase (issue #22/#23).
 * Shared by the Dashboard (phase board) and the Jobs list (phase filter). One
 * batched stage-record read regardless of Job count.
 */
export async function getJobCardsForViewer(viewer: JobListViewer): Promise<DashboardCard[]> {
  const visible = await listJobsForViewer(viewer);

  const stageByJob = new Map<string, string[]>();
  if (visible.length > 0) {
    const recs = await db
      .select({ jobId: stageRecords.jobId, stageKey: stageRecords.stageKey })
      .from(stageRecords)
      .where(inArray(stageRecords.jobId, visible.map((j) => j.id)));
    for (const r of recs) {
      const list = stageByJob.get(r.jobId) ?? [];
      list.push(r.stageKey);
      stageByJob.set(r.jobId, list);
    }
  }

  return visible.map((job) => ({
    ...job,
    phaseKey: phaseForJob(currentStageKey(stageByJob.get(job.id) ?? []), job.status),
  }));
}

export async function getDashboardForViewer(viewer: DashboardViewer): Promise<Dashboard> {
  const cards = await getJobCardsForViewer({ id: viewer.id, role: viewer.role });

  const board: PhaseColumn[] = PHASES.map((phase) => ({
    phase,
    cards: cards.filter((c) => c.phaseKey === phase.key),
  }));
  const pipeline = board.map((c) => ({ key: c.phase.key, name: c.phase.name, count: c.cards.length }));

  const queues: Dashboard['queues'] = {};

  // Approver capability: every Estimate awaiting review (Job in pending_approval).
  if (viewer.isApprover) {
    queues.pendingApproval = await jobRefs(eq(jobs.status, 'pending_approval'));
  }

  // Finance capability: pending POs to approve + deposit-gated Jobs to collect.
  if (viewer.isFinance) {
    const pos = await db.query.purchaseOrders.findMany({
      where: eq(purchaseOrders.status, 'pending'),
      with: { vendor: { columns: { name: true } }, job: { with: { client: { columns: { name: true } } } } },
      orderBy: [desc(purchaseOrders.createdAt)],
    });
    queues.posToApprove = pos.map((po) => ({
      id: po.id,
      jobId: po.jobId,
      clientName: po.job.client?.name ?? null,
      vendorName: po.vendor.name,
    }));
    queues.depositsToRecord = await jobRefs(eq(jobs.status, 'awaiting_deposit'));
  }

  // Assignment-based queues.
  if (viewer.role === 'project_manager') {
    queues.myJobs = cards; // listJobsForViewer already scoped to this PM's Jobs
  } else if (viewer.role === 'employee') {
    queues.teamJobs = cards; // scoped to the Employee's team Jobs
  }

  return { board, pipeline, queues };
}

/** Small Job references for an action queue (client + status), newest first. */
async function jobRefs(where: SQL) {
  const rows = await db.query.jobs.findMany({
    where,
    columns: { id: true, status: true },
    with: { client: { columns: { name: true } } },
    orderBy: [desc(jobs.updatedAt)],
  });
  return rows.map((j) => ({ id: j.id, clientName: j.client?.name ?? null, status: j.status }));
}
