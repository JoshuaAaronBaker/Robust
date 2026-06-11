import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// The server actions read the session and call revalidatePath. We stub both and
// swap the mocked session's user between tests to play the PM, a non-Approver,
// and an Approver — driving the real action code against the real database
// (mirrors estimates.test.ts / proposals.test.ts).
const session: { user: Record<string, unknown> } = {
  user: { id: 'pm-test', role: 'project_manager', isApprover: false },
};
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import {
  clientCategories,
  clients,
  estimates,
  jobs,
  lineItems,
  notifications,
  proposals,
  stageRecords,
  users,
} from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import { approveEstimate, submitEstimateForReview } from '@/lib/actions/approvals';
import { sendProposal } from '@/lib/actions/proposals';

const TAG = 'Approval Integration';

let categoryId: string;
let clientId: string;
let jobId: string;
let estimateId: string;
let pmId: string;
let approverId: string;
let otherApproverId: string;

function actAs(user: Record<string, unknown>) {
  session.user = user;
}

async function cleanup() {
  if (jobId) await db.delete(jobs).where(eq(jobs.id, jobId)); // cascades estimate, proposal, lines, stage records, notifications
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  if (categoryId) await db.delete(clientCategories).where(eq(clientCategories.id, categoryId));
  const userIds = [pmId, approverId, otherApproverId].filter(Boolean);
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
}

beforeAll(async () => {
  const [pm] = await db
    .insert(users)
    .values({ email: `${TAG}-pm@example.com`, name: 'Test PM', role: 'project_manager' })
    .returning();
  pmId = pm.id;

  const [approver] = await db
    .insert(users)
    .values({
      email: `${TAG}-approver@example.com`,
      name: 'Test Approver',
      role: 'general_manager',
      isApprover: true,
    })
    .returning();
  approverId = approver.id;

  // A second active Approver who is NOT the one selected — must not be notified.
  const [other] = await db
    .insert(users)
    .values({
      email: `${TAG}-other-approver@example.com`,
      name: 'Other Approver',
      role: 'general_manager',
      isApprover: true,
    })
    .returning();
  otherApproverId = other.id;

  const [category] = await db
    .insert(clientCategories)
    .values({ name: `${TAG} Billable`, isBillable: true })
    .returning();
  categoryId = category.id;

  const [client] = await db.insert(clients).values({ name: `${TAG} Client` }).returning();
  clientId = client.id;

  // A Job assigned to our PM, with an Estimate (one material line) and a draft Proposal.
  const [job] = await db
    .insert(jobs)
    .values({ clientId, categoryId, pmId, status: 'estimating' })
    .returning();
  jobId = job.id;

  const [estimate] = await db.insert(estimates).values({ jobId }).returning();
  estimateId = estimate.id;

  await db.insert(lineItems).values({
    estimateId,
    kind: 'material',
    description: `${TAG} Projector`,
    quantity: '1',
    wholesaleUnitCost: '500.00',
    clientUnitPrice: '750.00',
    position: 0,
  });

  await db.insert(proposals).values({ jobId });
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe('Management approval gate (issue #7)', () => {
  it('rejects sending the Proposal before the Estimate is approved', async () => {
    actAs({ id: pmId, role: 'project_manager', isApprover: false });
    await expect(sendProposal(jobId)).rejects.toThrow(/approved/i);

    const [proposal] = await db.select().from(proposals).where(eq(proposals.jobId, jobId));
    expect(proposal.status).toBe('draft');
  });

  it('requires an Approver to be selected when submitting for review', async () => {
    actAs({ id: pmId, role: 'project_manager', isApprover: false });
    await expect(submitEstimateForReview(jobId, new FormData())).rejects.toThrow(/approver/i);
  });

  it('lets the PM submit to a chosen Approver and notifies only them', async () => {
    actAs({ id: pmId, role: 'project_manager', isApprover: false });
    const form = new FormData();
    form.set('approverId', approverId);
    await submitEstimateForReview(jobId, form);

    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
    expect(job.status).toBe('pending_approval');
    // The selection is recorded on the Job (stage-9 User-picker).
    expect(job.approverId).toBe(approverId);

    // The chosen Approver got an in-app notification (ADR 0011)…
    const approverNotes = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, approverId), eq(notifications.jobId, jobId)));
    expect(approverNotes.length).toBe(1);

    // …and the other Approver was NOT notified.
    const otherNotes = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, otherApproverId), eq(notifications.jobId, jobId)));
    expect(otherNotes.length).toBe(0);
  });

  it('forbids a User without the Approver capability from approving', async () => {
    actAs({ id: pmId, role: 'project_manager', isApprover: false });
    await expect(approveEstimate(jobId)).rejects.toThrow(/forbidden/i);

    // Even an Admin without the capability cannot approve (ADR 0006).
    actAs({ id: 'admin-test', role: 'admin', isApprover: false });
    await expect(approveEstimate(jobId)).rejects.toThrow(/forbidden/i);

    const [estimate] = await db.select().from(estimates).where(eq(estimates.id, estimateId));
    expect(estimate.approvedAt).toBeNull();
  });

  it('records the approval, stamps stages 9/10/11, advances the Job, and notifies the PM', async () => {
    actAs({ id: approverId, role: 'general_manager', isApprover: true });
    await approveEstimate(jobId);

    // Approval recorded with approver ID + timestamp.
    const [estimate] = await db.select().from(estimates).where(eq(estimates.id, estimateId));
    expect(estimate.approvedById).toBe(approverId);
    expect(estimate.approvedAt).toBeInstanceOf(Date);

    // Job advanced.
    const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
    expect(job.status).toBe('approved');

    // Stages 9, 10, 11 date-stamped by the Approver.
    const records = await db.select().from(stageRecords).where(eq(stageRecords.jobId, jobId));
    const stampedKeys = records.map((r) => r.stageKey).sort();
    expect(stampedKeys).toEqual(
      [
        'combine_estimate_with_proposal',
        'convert_estimate_to_proposal',
        'management_review_approval',
      ].sort(),
    );
    for (const r of records) {
      expect(r.completedAt).toBeInstanceOf(Date);
      expect(r.completedById).toBe(approverId);
    }

    // The assigned PM was notified.
    const pmNotes = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, pmId), eq(notifications.jobId, jobId)));
    expect(pmNotes.length).toBeGreaterThan(0);
  });

  it('refuses to approve an already-approved Estimate', async () => {
    actAs({ id: approverId, role: 'general_manager', isApprover: true });
    await expect(approveEstimate(jobId)).rejects.toThrow(/already approved/i);
  });

  it('allows sending the Proposal once the Estimate is approved', async () => {
    actAs({ id: pmId, role: 'project_manager', isApprover: false });
    await sendProposal(jobId);

    const [proposal] = await db.select().from(proposals).where(eq(proposals.jobId, jobId));
    expect(proposal.status).toBe('sent');
  });
});
