import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  clientCategories,
  clients,
  jobAssignments,
  jobs,
  projectTypes,
  users,
} from '@/lib/db/schema';
import { eq, inArray } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import { listJobsForViewer } from '@/lib/jobs/queries';

// Integration test against the real database (mirrors tests/config.test.ts).
// Exercises issue #4's acceptance criteria: billable + non-billable intake and
// assignment-based visibility on the Job list.

const TAG = 'Intake Integration';
const PM_EMAIL = `pm-intake-integration@example.test`;

// Track everything we create so teardown is surgical.
let billableJobId: string;
let nonBillableJobId: string;
let pmUserId: string;
let clientId: string;
const categoryIds: string[] = [];
let projectTypeId: string;

async function cleanup() {
  await db.delete(jobs).where(inArray(jobs.id, [billableJobId, nonBillableJobId].filter(Boolean)));
  if (categoryIds.length) await db.delete(clientCategories).where(inArray(clientCategories.id, categoryIds));
  if (projectTypeId) await db.delete(projectTypes).where(eq(projectTypes.id, projectTypeId));
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  await db.delete(users).where(eq(users.email, PM_EMAIL));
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
});
