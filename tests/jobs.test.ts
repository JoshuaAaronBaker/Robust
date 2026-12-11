import { createServiceTicket } from '@/lib/actions/services';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

const session: { user: Record<string, unknown> } = { user: {} };
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn((path: string) => { throw new Error(`REDIRECT ${path}`); }) }));
import {
  clientCategories,
  clients,
  jobAssignments,
  jobs,
  projectTypes,
  stageRecords,
  notifications,
  users,
} from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import { listJobsForViewer } from '@/lib/jobs/queries';
import { assignProjectManager, createJob } from '@/lib/actions/jobs';

// Integration test against the real database (mirrors tests/config.test.ts).
// Exercises issue #4's acceptance criteria: billable + non-billable intake and
// assignment-based visibility on the Job list.

const TAG = 'Intake Integration';
const PM_EMAIL = `pm-intake-integration@example.test`;

// Track everything we create so teardown is surgical.
let billableJobId: string;
let nonBillableJobId: string;
let vpJobId: string;
let pmUserId: string;
let vpUserId: string;
let clientId: string;
const categoryIds: string[] = [];
let projectTypeId: string;

async function cleanup() {
  if (clientId) await db.delete(jobs).where(eq(jobs.clientId, clientId));
  if (categoryIds.length) await db.delete(clientCategories).where(inArray(clientCategories.id, categoryIds));
  if (projectTypeId) await db.delete(projectTypes).where(eq(projectTypes.id, projectTypeId));
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  await db.delete(users).where(eq(users.email, PM_EMAIL));
  if (vpUserId) await db.delete(users).where(eq(users.id, vpUserId));
}

beforeAll(async () => {
  const [billableCat] = await db
    .insert(clientCategories)
    .values({ name: `${TAG} Billable`, isBillable: true })
    .returning();
  const [nonBillableCat] = await db
    .insert(clientCategories)
    .values({ name: `${TAG} Non-billable`, isBillable: false })
    .returning();
  categoryIds.push(billableCat.id, nonBillableCat.id);

  const [client] = await db.insert(clients).values({ name: `${TAG} Client` }).returning();
  clientId = client.id;

  const [projType] = await db.insert(projectTypes).values({ name: `${TAG} MATV` }).returning();
  projectTypeId = projType.id;

  const [pm] = await db
    .insert(users)
    .values({ email: PM_EMAIL, name: 'Intake PM', role: 'project_manager' })
    .returning();
  pmUserId = pm.id;

  const [vp] = await db.insert(users).values({ email: 'vp-intake-integration@example.test', name: 'Intake VP', role: 'employee' }).returning();
  vpUserId = vp.id;

  // Admin creates a billable Job (PM assigned) and a non-billable Job.
  const [billable] = await db
    .insert(jobs)
    .values({ clientId, categoryId: billableCat.id, projectTypeId, pmId: pmUserId })
    .returning();
  billableJobId = billable.id;

  const [nonBillable] = await db
    .insert(jobs)
    .values({ clientId, categoryId: nonBillableCat.id, projectTypeId })
    .returning();
  nonBillableJobId = nonBillable.id;
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe('Job intake & creation (issue #4)', () => {
  it('creates Jobs in the intake status', async () => {
    const [reloaded] = await db.select().from(jobs).where(eq(jobs.id, billableJobId)).limit(1);
    expect(reloaded.status).toBe('intake');
  });

  it('drives the billable fork from the Client Category', async () => {
    const ours = await db.query.jobs.findMany({
      where: inArray(jobs.id, [billableJobId, nonBillableJobId]),
      with: { category: true },
    });
    const byId = Object.fromEntries(ours.map((j) => [j.id, j]));
    expect(byId[billableJobId].category.isBillable).toBe(true);
    expect(byId[nonBillableJobId].category.isBillable).toBe(false);
  });

  it('shows an Admin every Job', async () => {
    const visible = await listJobsForViewer({ id: 'admin-id', role: 'admin' });
    const ids = visible.map((j) => j.id);
    expect(ids).toContain(billableJobId);
    expect(ids).toContain(nonBillableJobId);
  });

  it('shows a PM only the Jobs they are assigned to', async () => {
    const visible = await listJobsForViewer({ id: pmUserId, role: 'project_manager' });
    const ids = visible.map((j) => j.id);
    expect(ids).toContain(billableJobId);
    expect(ids).not.toContain(nonBillableJobId);
  });

  it('shows an Employee no Jobs until team assignment exists', async () => {
    const visible = await listJobsForViewer({ id: pmUserId, role: 'employee' });
    expect(visible).toHaveLength(0);

    // And once assigned as a Team member, the Job appears.
    await db.insert(jobAssignments).values({ jobId: nonBillableJobId, userId: pmUserId });
    const afterAssign = await listJobsForViewer({ id: pmUserId, role: 'employee' });
    expect(afterAssign.map((j) => j.id)).toEqual([nonBillableJobId]);
  });

  it('routes new jobs to Admin intake, ignoring forged VP and PM assignments', async () => {
    session.user = { id: pmUserId, role: 'project_manager', isActive: true };
    const data = new FormData();
    data.set('clientId', clientId);
    data.set('categoryId', categoryIds[0]);
    data.set('vpId', vpUserId);
    data.set('pmId', pmUserId);
    await expect(createJob({}, data)).rejects.toThrow(/REDIRECT \/jobs\//);

    const [incoming] = await db.select().from(jobs).where(and(eq(jobs.clientId, clientId), eq(jobs.preparationStatus, 'admin_intake')));
    expect(incoming.pmId).toBeNull(); expect(incoming.vpId).toBeNull(); expect(incoming.isBillable).toBe(true);
    expect(incoming.projectTypeId).toBeNull();
    const records = await db.select().from(stageRecords).where(eq(stageRecords.jobId, incoming.id));
    expect(records.map(record => record.stageKey).sort()).toEqual(['incoming_job', 'select_category']);
    // Historical VP-led jobs remain on their existing assignment path.
    const [legacy] = await db.insert(jobs).values({ clientId, categoryId: categoryIds[0], vpId: vpUserId }).returning();
    vpJobId = legacy.id;
  });

  it('shows a selected VP their incoming Job before any PM or team assignment', async () => {
    const visible = await listJobsForViewer({ id: vpUserId, role: 'employee' });
    expect(visible.map((job) => job.id)).toEqual([vpJobId]);
    const pmVisible = await listJobsForViewer({ id: pmUserId, role: 'project_manager' });
    expect(pmVisible.map((job) => job.id)).not.toContain(vpJobId);
  });

  it('only lets the selected VP assign the PM, even when another User is Admin', async () => {
    const data = new FormData();
    data.set('pmId', pmUserId);
    session.user = { id: pmUserId, role: 'admin', isActive: true };
    await expect(assignProjectManager(vpJobId, {}, data)).rejects.toThrow('Forbidden');
    const [incoming] = await db.select().from(jobs).where(eq(jobs.id, vpJobId));
    expect(incoming.pmId).toBeNull();

    session.user = { id: vpUserId, role: 'employee', isActive: true };
    const selections = await Promise.all([
      assignProjectManager(vpJobId, {}, data),
      assignProjectManager(vpJobId, {}, data),
    ]);
    expect(selections.filter((state) => !state.error)).toHaveLength(1);
    expect(selections.filter((state) => state.error)).toHaveLength(1);
    const [assigned] = await db.select().from(jobs).where(eq(jobs.id, vpJobId));
    expect(assigned.pmId).toBe(pmUserId);
    expect(assigned.status).toBe('intake');
    const records = await db.select().from(stageRecords).where(and(eq(stageRecords.jobId, vpJobId), eq(stageRecords.stageKey, 'select_pm')));
    expect(records).toHaveLength(1);
    expect(records[0].completedById).toBe(vpUserId);
    const inbox = await db.select().from(notifications).where(and(eq(notifications.jobId, vpJobId), eq(notifications.userId, pmUserId)));
    expect(inbox).toHaveLength(1);
    const pmVisible = await listJobsForViewer({ id: pmUserId, role: 'project_manager' });
    expect(pmVisible.map((job) => job.id)).toContain(vpJobId);
  });
  it('employees can see their own non-billable tickets without a team assignment', async () => {
    session.user = { id: vpUserId, role: 'employee', isActive: true };
    const form = new FormData();
    form.set('clientId', clientId); form.set('categoryId', categoryIds[1]); form.set('vpId', pmUserId);
    form.set('coverageReason', 'prior_agreement'); form.set('notes', 'Maintenance request'); form.set('nonBillableReason', 'patient_staff_tv/room_tv_repairs'); form.set('serviceReference', 'Previous install 42');
    await expect(createServiceTicket({}, form)).rejects.toThrow('REDIRECT');
    const [ticket] = await db.select().from(jobs).where(and(eq(jobs.clientId, clientId), eq(jobs.createdById, vpUserId)));
    expect(ticket.nonBillableReason).toBe('patient_staff_tv/room_tv_repairs');
    expect(ticket.pmId).toBeNull();
    expect((await listJobsForViewer({id: vpUserId, role: 'employee'})).some(j => j.id === ticket.id)).toBe(true);
    expect(await db.query.jobAssignments.findFirst({where: eq(jobAssignments.jobId, ticket.id)})).toBeUndefined();
    form.set('categoryId', categoryIds[0]);
    expect(await createJob({}, form)).toMatchObject({error: expect.stringMatching(/non-billable/i)});
  });

});
