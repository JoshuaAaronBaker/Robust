import { describe, it, expect, beforeAll, afterAll } from 'vitest';

import {
  clientCategories,
  clients,
  jobAssignments,
  jobs,
  purchaseOrders,
  stageRecords,
  users,
  vendors,
} from '@/lib/db/schema';
import { eq, inArray } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import { getDashboardForViewer } from '@/lib/dashboard/queries';

const TAG = 'Dashboard Integration';

let adminId: string;
let pmId: string;
let empId: string;
let clientId: string;
let categoryId: string;
let vendorId: string;
let jobPendingId: string;
let jobDepositId: string;
let jobPoId: string;
let jobPmId: string;
let jobTeamId: string;
let poId: string;

beforeAll(async () => {
  const [admin] = await db.insert(users).values({ email: `${TAG}-admin@x.com`, name: 'Dash Admin', role: 'admin' }).returning();
  adminId = admin.id;
  const [pm] = await db.insert(users).values({ email: `${TAG}-pm@x.com`, name: 'Dash PM', role: 'project_manager' }).returning();
  pmId = pm.id;
  const [emp] = await db.insert(users).values({ email: `${TAG}-emp@x.com`, name: 'Dash Emp', role: 'employee' }).returning();
  empId = emp.id;

  const [cat] = await db.insert(clientCategories).values({ name: `${TAG} Cat`, isBillable: true }).returning();
  categoryId = cat.id;
  const [client] = await db.insert(clients).values({ name: `${TAG} Client` }).returning();
  clientId = client.id;
  const [vendor] = await db.insert(vendors).values({ name: `${TAG} Vendor` }).returning();
  vendorId = vendor.id;

  const mk = async (status: string, pmIdValue: string | null) => {
    const [j] = await db.insert(jobs).values({ clientId, categoryId, status: status as never, pmId: pmIdValue, approverId: status === 'pending_approval' ? adminId : null }).returning();
    return j.id;
  };
  jobPendingId = await mk('pending_approval', null);
  jobDepositId = await mk('awaiting_deposit', null);
  jobPoId = await mk('in_progress', null);
  jobPmId = await mk('in_progress', pmId);
  jobTeamId = await mk('in_progress', null);

  // A pending PO on jobPoId → Finance queue.
  const [po] = await db.insert(purchaseOrders).values({ jobId: jobPoId, vendorId, status: 'pending' }).returning();
  poId = po.id;

  // jobPm has a work-installation stage recorded → lands in that phase column.
  await db.insert(stageRecords).values({ stageKey: 'conduct_installation', jobId: jobPmId, completedAt: new Date(), completedById: pmId });

  // Employee is a team member on jobTeam.
  await db.insert(jobAssignments).values({ jobId: jobTeamId, userId: empId });
});

afterAll(async () => {
  await db.delete(jobs).where(eq(jobs.clientId, clientId));
  await db.delete(vendors).where(eq(vendors.id, vendorId));
  await db.delete(clients).where(eq(clients.id, clientId));
  await db.delete(clientCategories).where(eq(clientCategories.id, categoryId));
  await db.delete(users).where(inArray(users.id, [adminId, pmId, empId]));
  await pool.end();
});

describe('Dashboard read-model (issue #22)', () => {
  it('an Admin with Approver + Finance sees all capability queues', async () => {
    const dash = await getDashboardForViewer({ id: adminId, role: 'admin', isApprover: true, isFinance: true });

    expect(dash.queues.pendingApproval?.some((j) => j.id === jobPendingId)).toBe(true);
    expect(dash.queues.posToApprove?.some((p) => p.id === poId)).toBe(true);
    expect(dash.queues.clientPosToRecord?.some((j) => j.id === jobDepositId)).toBe(true);
    // Admin role isn't assignment-scoped, so no my/team queues.
    expect(dash.queues.myJobs).toBeUndefined();
    expect(dash.queues.teamJobs).toBeUndefined();
  });

  it('buckets a Job into its current phase column on the board', async () => {
    const dash = await getDashboardForViewer({ id: adminId, role: 'admin', isApprover: true, isFinance: true });
    const work = dash.board.find((c) => c.phase.key === 'work_installation')!;
    expect(work.cards.some((c) => c.id === jobPmId)).toBe(true);
    // Pipeline count for that phase matches its column.
    const pipe = dash.pipeline.find((p) => p.key === 'work_installation')!;
    expect(pipe.count).toBe(work.cards.length);
  });

  it('a plain PM sees only their own Jobs and no capability queues', async () => {
    const dash = await getDashboardForViewer({ id: pmId, role: 'project_manager', isApprover: false, isFinance: false });

    expect(dash.queues.pendingApproval).toBeUndefined();
    expect(dash.queues.posToApprove).toBeUndefined();
    expect(dash.queues.clientPosToRecord).toBeUndefined();
    expect(dash.queues.myJobs?.some((j) => j.id === jobPmId)).toBe(true);
    // The unassigned pending-approval Job is not this PM's.
    expect(dash.queues.myJobs?.some((j) => j.id === jobPendingId)).toBe(false);
  });

  it("an Employee sees only their team's Jobs", async () => {
    const dash = await getDashboardForViewer({ id: empId, role: 'employee', isApprover: false, isFinance: false });

    expect(dash.queues.teamJobs?.some((j) => j.id === jobTeamId)).toBe(true);
    expect(dash.queues.myJobs).toBeUndefined();
    expect(dash.queues.pendingApproval).toBeUndefined();
    // Team scope excludes Jobs they're not assigned to.
    expect(dash.queues.teamJobs?.some((j) => j.id === jobPmId)).toBe(false);
  });
});
