import { versioned } from './helpers/worksheet';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
const session: { user: Record<string, unknown> } = { user: {} };
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn((path: string) => { throw new Error(`REDIRECT ${path}`); }) }));

import pool, { db } from '@/lib/db';
import { clientCategories, clients, jobs, jobAssignments, users, serviceActivity, serviceLabor, serviceMaterials, notifications } from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import { createServiceTicket, reviewServiceCoverage, updateServiceCoverage, updateServiceStatus, addServiceNote, saveServiceWork, assignServiceTeam } from '@/lib/actions/services';
import { listJobsForViewer } from '@/lib/jobs/queries';
import { getDashboardForViewer } from '@/lib/dashboard/queries';
import { serviceFormOptions } from '@/lib/services/queries';
import { serviceAccess } from '@/lib/services/access';
import { serviceProgress } from '@/lib/services/constants';
import { createEstimate } from '@/lib/actions/estimates';
import { createProposal } from '@/lib/actions/proposals';
import { submitEstimateForReview } from '@/lib/actions/approvals';
import { completeStage } from '@/lib/actions/stages';
import { saveClientPo, authorizeWork } from '@/lib/actions/job-workflow';
import { createPoFromTemplate } from '@/lib/actions/purchase-orders';
import { recordClientResponse } from '@/lib/actions/client-notification';

const tag = randomUUID();
let employee: typeof users.$inferSelect;
let teammate: typeof users.$inferSelect;
let pm: typeof users.$inferSelect;
let otherPm: typeof users.$inferSelect;
let admin: typeof users.$inferSelect;
let clientId: string;
let otherClientId: string;
let categoryId: string;
let billableId: string;
let inactiveId: string;
let originalId: string;
let hiddenId: string;
const created: string[] = [];
function form(fields: Record<string, string>) { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; }
function act(user: typeof users.$inferSelect) { session.user = { ...user }; }
const read = async (id: string) => (await db.query.jobs.findFirst({ where: eq(jobs.id, id) }))!;
function intake(overrides: Record<string, string> = {}) { return form({ clientId, categoryId, coverageReason: 'warranty', originalProjectId: originalId, nonBillableReason: 'patient_staff_tv/room_tv_repairs', notes: `Service ${randomUUID()}`, serviceLocation: 'Room 201', ...overrides }); }
async function create(overrides: Record<string, string> = {}) {
  act(employee);
  try { const result = await createServiceTicket({}, intake(overrides)); throw new Error(result.error || 'Expected redirect'); }
  catch (error) {
    const match = (error as Error).message.match(/REDIRECT \/jobs\/([\w-]+)\/service/);
    if (!match) throw error;
    created.push(match[1]); return match[1];
  }
}
async function approve(id: string) { act(pm); expect(await reviewServiceCoverage(id, {}, form({ decision: 'approve' }))).toEqual({}); act(employee); }
async function start(id: string) { expect(await updateServiceStatus(id, {}, form({ status: 'in_progress' }))).toEqual({}); }
const laborForm = () => form({ kind: 'labor', workDate: '2026-10-29', description: 'Diagnosed and repaired room TV', hours: '1.25' });

beforeAll(async () => {
  [employee, teammate, pm, otherPm, admin] = await db.insert(users).values([
    { name: 'Service Employee', email: `${tag}-employee@example.test`, role: 'employee' as const },
    { name: 'Service Teammate', email: `${tag}-team@example.test`, role: 'employee' as const, isApprover: true, isFinance: true },
    { name: 'Service PM', email: `${tag}-pm@example.test`, role: 'project_manager' as const },
    { name: 'Unrelated PM', email: `${tag}-other@example.test`, role: 'project_manager' as const },
    { name: 'Service Admin', email: `${tag}-admin@example.test`, role: 'admin' as const, isFinance: true },
  ]).returning();
  const categories = await db.insert(clientCategories).values([{ name: `${tag} Non-billable`, isBillable: false }, { name: `${tag} Billable`, isBillable: true }, { name: `${tag} Disabled`, isBillable: false, isActive: false }]).returning();
  [categoryId, billableId, inactiveId] = categories.map(c => c.id);
  const cs = await db.insert(clients).values([{ name: `${tag} Client` }, { name: `${tag} Other client` }]).returning();
  [clientId, otherClientId] = cs.map(c => c.id);
  const projects = await db.insert(jobs).values([{ clientId, categoryId: billableId, pmId: pm.id, status: 'closed' }, { clientId, categoryId: billableId, pmId: otherPm.id }]).returning();
  [originalId, hiddenId] = projects.map(j => j.id);
  await db.insert(jobAssignments).values({ jobId: originalId, userId: employee.id });
});
afterAll(async () => {
  if (created.length) await db.delete(jobs).where(inArray(jobs.id, created));
  if (originalId) await db.delete(jobs).where(inArray(jobs.id, [originalId, hiddenId]));
  if (clientId) await db.delete(clients).where(inArray(clients.id, [clientId, otherClientId]));
  if (categoryId) await db.delete(clientCategories).where(inArray(clientCategories.id, [categoryId, billableId, inactiveId]));
  if (employee) await db.delete(users).where(inArray(users.id, [employee.id, teammate.id, pm.id, otherPm.id, admin.id]));
  await pool.end();
});

describe('Service creation, routing and access', () => {
  it('creates a distinct non-billable workflow routed to the original active PM', async () => {
    const id = await create(); const job = await read(id);
    expect(job).toMatchObject({ workflow: 'service', serviceStatus: 'coverage_pending', coverageReviewerId: pm.id, responsibleEmployeeId: employee.id, coverageReason: 'warranty', originalProjectId: originalId, vpId: null, pmId: null });
    expect(await db.query.notifications.findFirst({ where: and(eq(notifications.jobId, id), eq(notifications.userId, pm.id)) })).toBeTruthy();
    expect((await listJobsForViewer(employee)).map(j => j.id)).toContain(id);
    expect((await listJobsForViewer(pm)).map(j => j.id)).toContain(id);
    expect((await listJobsForViewer(teammate)).map(j => j.id)).not.toContain(id);
    expect((await serviceAccess(job, teammate)).view).toBe(false); // Approver/Finance do not grant service access.
  });
  it('accepts a written agreement reference or standalone maintenance and routes to admins', async () => {
    for (const overrides of [{ originalProjectId: '', serviceReference: 'Legacy warranty 123' }, { originalProjectId: '', coverageReason: 'maintenance' }] as Record<string, string>[]) {
      const id = await create(overrides); expect((await read(id)).coverageReviewerId).toBeNull();
      expect(await db.query.notifications.findFirst({ where: and(eq(notifications.jobId, id), eq(notifications.userId, admin.id)) })).toBeTruthy();
      act(admin); expect(await reviewServiceCoverage(id, {}, form({ decision: 'approve' }))).toEqual({});
    }
  });
  it('falls back to admins when the linked PM is inactive', async () => {
    await db.update(users).set({ isActive: false }).where(eq(users.id, pm.id));
    try { const id = await create(); expect((await read(id)).coverageReviewerId).toBeNull(); }
    finally { await db.update(users).set({ isActive: true }).where(eq(users.id, pm.id)); }
  });
  it('rejects billable/disabled categories, invalid service pairs, and missing coverage reference', async () => {
    act(employee);
    for (const overrides of [{ categoryId: billableId }, { categoryId: inactiveId }, { nonBillableReason: 'conference_rooms/antenna_farm' }, { originalProjectId: '' }] as Record<string, string>[]) {
      expect(await createServiceTicket({}, intake(overrides))).toMatchObject({ error: expect.any(String) });
    }
  });
  it('restricts original-project lookup and submissions to accessible projects of the same client', async () => {
    act(employee);
    const options = await serviceFormOptions(employee);
    expect(options.projects.map(p => p.id)).toContain(originalId);
    expect(options.projects.map(p => p.id)).not.toContain(hiddenId);
    expect(await createServiceTicket({}, intake({ originalProjectId: hiddenId }))).toMatchObject({ error: expect.stringMatching(/accessible/) });
    expect(await createServiceTicket({}, intake({ clientId: otherClientId }))).toMatchObject({ error: expect.stringMatching(/belonging to this client/) });
  });
  it('keeps services out of the project pipeline and estimate queues', async () => {
    const id = await create();
    const dash = await getDashboardForViewer({ ...pm, isApprover: true });
    expect(dash.services.map(j => j.id)).toContain(id);
    expect(dash.queues.coverageReview?.map(j => j.id)).toContain(id);
    expect(dash.serviceUpdates.map(n => n.jobId)).toContain(id);
    expect(dash.board.flatMap(c => c.cards).map(j => j.id)).not.toContain(id);
    expect(dash.queues.pendingApproval?.map(j => j.id)).not.toContain(id);
    expect((await read(originalId)).workflow).toBe('project');
  });
});

describe('Coverage and progress permissions', () => {
  it('allows clarification but prevents work before approval and rejects unrelated reviewers', async () => {
    const id = await create();
    expect(await addServiceNote(id, {}, form({ note: 'Covered by last year’s installation warranty.' }))).toEqual({});
    expect(await saveServiceWork(id, {}, laborForm())).toMatchObject({ error: expect.stringMatching(/approved coverage/) });
    expect(await updateServiceStatus(id, {}, form({ status: 'in_progress' }))).toHaveProperty('error');
    expect(await reviewServiceCoverage(id, {}, form({ decision: 'approve' }))).toHaveProperty('error');
    act(otherPm); expect(await reviewServiceCoverage(id, {}, form({ decision: 'approve' }))).toHaveProperty('error');
    act(pm); expect(await reviewServiceCoverage(id, {}, form({ decision: 'approve' }))).toEqual({});
    expect((await read(id)).coverageApprovedById).toBe(pm.id);
    expect(await db.query.notifications.findFirst({ where: and(eq(notifications.jobId, id), eq(notifications.userId, employee.id)) })).toBeTruthy();
  });
  it('requires an explanation to decline coverage, preserving cancellation history', async () => {
    const id = await create(); act(pm);
    expect(await reviewServiceCoverage(id, {}, form({ decision: 'decline' }))).toHaveProperty('error');
    expect(await reviewServiceCoverage(id, {}, form({ decision: 'decline', note: 'Warranty expired; request a separate project estimate.' }))).toEqual({});
    expect((await read(id)).serviceStatus).toBe('cancelled');
    act(employee); expect(await saveServiceWork(id, {}, laborForm())).toHaveProperty('error');
  });
  it('invalidates approval when coverage changes and locks coverage when work begins', async () => {
    const id = await create(); await approve(id);
    expect(await updateServiceCoverage(id, {}, intake({ coverageReason: 'prior_agreement' }))).toEqual({});
    expect(await read(id)).toMatchObject({ serviceStatus: 'coverage_pending', coverageApprovedAt: null, coverageApprovedById: null });
    await approve(id); await start(id);
    expect(await updateServiceCoverage(id, {}, intake({ serviceReference: 'Different coverage' }))).toMatchObject({ error: expect.stringMatching(/locked/) });
  });
  it('supports waiting, resume, employee completion, and manager reopening with explanations', async () => {
    const id = await create(); await approve(id); await start(id);
    expect(await updateServiceStatus(id, {}, form({ status: 'waiting' }))).toHaveProperty('error');
    expect(await updateServiceStatus(id, {}, form({ status: 'waiting', note: 'Replacement display on order' }))).toEqual({});
    expect((await read(id)).blockerNote).toBe('Replacement display on order');
    expect(await updateServiceStatus(id, {}, form({ status: 'completed', note: 'Done' }))).toHaveProperty('error');
    await start(id); expect((await read(id)).blockerNote).toBeNull();
    expect(await updateServiceStatus(id, {}, form({ status: 'completed', note: 'Installed replacement and verified picture.' }))).toEqual({});
    expect((await read(id)).serviceCompletedAt).toBeInstanceOf(Date);
    expect(await saveServiceWork(id, {}, laborForm())).toHaveProperty('error');
    expect(await updateServiceStatus(id, {}, form({ status: 'in_progress', note: 'Follow-up' }))).toHaveProperty('error');
    act(pm); expect(await updateServiceStatus(id, {}, form({ status: 'in_progress' }))).toHaveProperty('error');
    expect(await updateServiceStatus(id, {}, form({ status: 'in_progress', note: 'Verify additional room' }))).toEqual({});
    expect((await read(id)).serviceCompletedAt).toBeNull();
  });
  it('serializes concurrent approvals and rejects a stale review after coverage edits', async () => {
    const id = await create(); const version = (await read(id)).updatedAt.toISOString();
    expect(await updateServiceCoverage(id, {}, intake({ serviceReference: 'Revised warranty terms' }))).toEqual({});
    act(pm);
    expect(await reviewServiceCoverage(id, {}, form({ decision: 'approve', expectedVersion: version }))).toHaveProperty('error');
    const results = await Promise.all([reviewServiceCoverage(id, {}, form({ decision: 'approve' })), reviewServiceCoverage(id, {}, form({ decision: 'approve' }))]);
    expect(results.filter(r => !r.error)).toHaveLength(1);
    const approvals = await db.select().from(serviceActivity).where(and(eq(serviceActivity.jobId, id), eq(serviceActivity.event, 'coverage_approved')));
    expect(approvals).toHaveLength(1);
  });
  it('rechecks inactive actors in the database even with a stale active session', async () => {
    const id = await create();
    await db.update(users).set({ isActive: false }).where(eq(users.id, employee.id));
    try { expect(await addServiceNote(id, {}, form({ note: 'Should fail' }))).toHaveProperty('error'); }
    finally { await db.update(users).set({ isActive: true }).where(eq(users.id, employee.id)); }
  });
  it('records completion only once when two updates arrive together', async () => {
    const id = await create(); await approve(id); await start(id);
    const results = await Promise.all([1, 2].map(() => updateServiceStatus(id, {}, form({ status: 'completed', expectedStatus: 'in_progress', note: 'Verified working' }))));
    expect(results.filter(r => !r.error)).toHaveLength(1);
    expect((await read(id)).serviceStatus).toBe('completed');
    const events = await db.select().from(serviceActivity).where(and(eq(serviceActivity.jobId, id), eq(serviceActivity.event, 'status_changed')));
    expect(events.filter(e => e.description.includes('→ Completed'))).toHaveLength(1);
  });
});

describe('Actual work, team assignment and isolation', () => {
  it('records labor and materials, audits corrections, and locks coverage on first usage', async () => {
    const id = await create(); await approve(id);
    expect(await saveServiceWork(id, {}, laborForm())).toEqual({});
    expect(await read(id)).toMatchObject({ serviceStatus: 'in_progress', serviceStartedAt: expect.any(Date) });
    expect(await saveServiceWork(id, {}, form({ kind: 'material', workDate: '2026-10-29', description: 'HDMI cable', quantity: '2', unit: 'each' }))).toEqual({});
    const [line] = await db.select().from(serviceLabor).where(eq(serviceLabor.jobId, id));
    const correction = laborForm(); correction.set('entryId', line.id); correction.set('hours', '1.50');
    expect(await saveServiceWork(id, {}, correction)).toHaveProperty('error');
    correction.set('correction', 'Included final testing time'); expect(await saveServiceWork(id, {}, correction)).toEqual({});
    expect((await db.query.serviceLabor.findFirst({ where: eq(serviceLabor.id, line.id) }))?.hours).toBe('1.50');
    const audit = await db.query.serviceActivity.findFirst({ where: and(eq(serviceActivity.jobId, id), eq(serviceActivity.event, 'work_corrected')) });
    expect(audit?.description).toContain('1.25');
    expect(audit?.description).toContain('Included final testing time');
    expect((await db.query.serviceMaterials.findFirst({ where: eq(serviceMaterials.jobId, id) }))?.quantity).toBe('2.00');
  });
  it('validates dates and actual quantities, and rejects records from another ticket', async () => {
    const id = await create(); await approve(id);
    for (const [key, value] of [['hours', '-1'], ['hours', '25'], ['hours', 'NaN'], ['hours', '1.234'], ['workDate', '2026-02-30']]) {
      const f = laborForm(); f.set(key, value); expect(await saveServiceWork(id, {}, f)).toHaveProperty('error');
    }
    await saveServiceWork(id, {}, laborForm());
    const line = (await db.query.serviceLabor.findFirst({ where: eq(serviceLabor.jobId, id) }))!;
    const second = await create(); await approve(second);
    const f = laborForm(); f.set('entryId', line.id); f.set('correction', 'Attempt wrong job');
    expect(await saveServiceWork(second, {}, f)).toMatchObject({ error: expect.stringMatching(/not found/) });
  });
  it('allows assigned teammates to log work but only the responsible employee to complete it', async () => {
    const id = await create(); await approve(id); act(pm);
    const assignments = form({ responsibleEmployeeId: employee.id, teamId: teammate.id });
    expect(await assignServiceTeam(id, {}, assignments)).toEqual({});
    act(teammate); expect((await listJobsForViewer(teammate)).map(j => j.id)).toContain(id);
    expect(await saveServiceWork(id, {}, laborForm())).toEqual({});
    expect(await updateServiceStatus(id, {}, form({ status: 'completed', note: 'Done' }))).toHaveProperty('error');
    act(pm); expect(await assignServiceTeam(id, {}, form({ responsibleEmployeeId: teammate.id }))).toEqual({});
    act(teammate); expect(await updateServiceStatus(id, {}, form({ status: 'completed', note: 'All work verified.' }))).toEqual({});
    expect((await serviceFormOptions(teammate)).projects.map(p => p.id)).not.toContain(originalId);
  });
  it('blocks estimate, proposal, review, stage, Client PO and vendor PO actions on services', async () => {
    const id = await create(); act(admin);
    for (const run of [() => createEstimate(id, new FormData()), () => createProposal(id), async () => submitEstimateForReview(id, await versioned(id)), () => completeStage(id, 'incoming_job', new FormData()), () => createPoFromTemplate(id, new FormData()), () => recordClientResponse(id, new FormData())]) {
      await expect(run()).rejects.toThrow(/service-ticket workflow|Forbidden/);
    }
    expect(await saveClientPo(id, {}, new FormData())).toMatchObject({ error: expect.stringMatching(/service-ticket workflow|Forbidden/) });
    expect(await authorizeWork(id, {}, new FormData())).toMatchObject({ error: expect.stringMatching(/service-ticket workflow|Forbidden/) });
  });
  it('uses readable progress states for pending, waiting, completed and cancelled tickets', () => {
    expect(serviceProgress('coverage_pending')[0].state).toBe('waiting');
    expect(serviceProgress('waiting')[2].state).toBe('waiting');
    expect(serviceProgress('completed').every(s => s.state === 'done')).toBe(true);
    expect(serviceProgress('cancelled').every(s => s.state === 'cancelled')).toBe(true);
  });
});
