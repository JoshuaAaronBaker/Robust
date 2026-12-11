import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
const session: { user: Record<string, unknown> } = { user: {} };
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn((path: string) => { throw new Error(`REDIRECT ${path}`); }) }));
import pool, { db } from '@/lib/db';
import { cipAllowances, clientCategories, clients, jobs, jobAssignments, users, serviceLabor, serviceMaterials, serviceActivity, notifications, billingInvoices } from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import { createServiceTicket, reviewServiceCoverage, saveCipAllowance, saveServiceWork, assignServiceTeam } from '@/lib/actions/services';
import { issueInvoice } from '@/lib/actions/billing';
import { cipUsage, materialCostSummary } from '@/lib/services/cip';

const tag = randomUUID();
let admin: typeof users.$inferSelect, employee: typeof users.$inferSelect, teammate: typeof users.$inferSelect, stranger: typeof users.$inferSelect;
let clientId: string, categoryId: string;
const ids: string[] = [];
const form = (values: Record<string, string>) => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.set(key, value); return data; };
const act = (user: typeof users.$inferSelect) => { session.user = { ...user }; };
const job = async (id: string) => (await db.query.jobs.findFirst({ where: eq(jobs.id, id) }))!;
const periodForm = (overrides: Record<string, string> = {}) => form({ startsOn: '2026-01-01', endsOn: '2026-12-31', hours: '10', ...overrides });
async function create(approve = true) {
  act(employee);
  try {
    const result = await createServiceTicket({}, form({ isCip: 'true', clientId, categoryId, coverageReason: 'prior_agreement', serviceReference: 'Annual service contract', nonBillableReason: 'patient_staff_tv/room_tv_repairs', notes: `CIP ${tag}` }));
    throw new Error(result.error || 'Expected redirect');
  } catch (error) {
    const match = (error as Error).message.match(/REDIRECT \/jobs\/([\w-]+)\/service/);
    if (!match) throw error;
    ids.push(match[1]);
    if (approve) {
      act(admin);
      expect(await saveCipAllowance(match[1], {}, periodForm())).toEqual({});
      expect(await reviewServiceCoverage(match[1], {}, form({ decision: 'approve' }))).toEqual({});
    }
    return match[1];
  }
}
async function work(id: string, values: Record<string, string> = {}) {
  return form({ expectedVersion: (await job(id)).updatedAt.toISOString(), kind: 'labor', workDate: '2026-12-09', description: 'Contract work', hours: '1', ...values });
}
beforeAll(async () => {
  [admin, employee, teammate, stranger] = await db.insert(users).values([
    { email: `${tag}-admin@test.local`, role: 'admin' as const },
    { email: `${tag}-employee@test.local`, role: 'employee' as const },
    { email: `${tag}-team@test.local`, role: 'employee' as const },
    { email: `${tag}-stranger@test.local`, role: 'employee' as const },
  ]).returning();
  [clientId] = (await db.insert(clients).values({ name: tag }).returning()).map(c => c.id);
  [categoryId] = (await db.insert(clientCategories).values({ name: tag, isBillable: false }).returning()).map(c => c.id);
});
afterAll(async () => {
  if (ids.length) await db.delete(jobs).where(inArray(jobs.id, ids));
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  if (categoryId) await db.delete(clientCategories).where(eq(clientCategories.id, categoryId));
  if (admin) await db.delete(users).where(inArray(users.id, [admin.id, employee.id, teammate.id, stranger.id]));
  await pool.end();
});

describe('CIP annual contractual allowances', () => {
  it('requires a contract reference and manager allowance before coverage approval', async () => {
    act(employee);
    expect(await createServiceTicket({}, form({ isCip: 'true', clientId, categoryId, coverageReason: 'maintenance', nonBillableReason: 'patient_staff_tv/room_tv_repairs', notes: 'Missing contract' }))).toHaveProperty('error');
    const id = await create(false);
    expect(await job(id)).toMatchObject({ isCip: true, workflow: 'service', coverageReviewerId: null });
    expect(await saveCipAllowance(id, {}, periodForm())).toHaveProperty('error');
    act(admin);
    expect(await reviewServiceCoverage(id, {}, form({ decision: 'approve' }))).toMatchObject({ error: expect.stringMatching(/allowance/) });
    expect(await saveCipAllowance(id, {}, periodForm())).toEqual({});
    expect(await reviewServiceCoverage(id, {}, form({ decision: 'approve' }))).toEqual({});
  });
  it('shares the allowance between assigned employees and preserves annual history', async () => {
    const id = await create();
    expect(await assignServiceTeam(id, {}, form({ responsibleEmployeeId: employee.id, teamId: teammate.id }))).toEqual({});
    act(employee); expect(await saveServiceWork(id, {}, await work(id, { hours: '3' }))).toEqual({});
    act(teammate); expect(await saveServiceWork(id, {}, await work(id, { hours: '2' }))).toEqual({});
    act(admin); expect(await saveCipAllowance(id, {}, periodForm({ startsOn: '2027-01-01', endsOn: '2027-12-31', hours: '20' }))).toEqual({});
    act(employee); expect(await saveServiceWork(id, {}, await work(id, { hours: '4', workDate: '2027-01-01' }))).toEqual({});
    const periods = await db.select().from(cipAllowances).where(eq(cipAllowances.jobId, id));
    const entries = await db.select().from(serviceLabor).where(eq(serviceLabor.jobId, id));
    expect(cipUsage(periods.find(p => p.startsOn === '2026-01-01')!, entries)).toMatchObject({ used: 5, remaining: 5, employees: expect.arrayContaining([{ actorId: employee.id, hours: 3 }, { actorId: teammate.id, hours: 2 }]) });
    expect(cipUsage(periods.find(p => p.startsOn === '2027-01-01')!, entries)).toMatchObject({ used: 4, remaining: 16 });
  });
  it('rejects invalid dates and overlapping periods including concurrent submissions', async () => {
    const id = await create();
    for (const overrides of [{ startsOn: '2026-02-30' }, { startsOn: '2027-01-01', endsOn: '2026-01-01' }, { startsOn: '2026-12-31', endsOn: '2027-12-31' }, { hours: '0' }, { hours: '1.005' }] as Record<string, string>[]) expect(await saveCipAllowance(id, {}, periodForm(overrides))).toHaveProperty('error');
    const results = await Promise.all([1, 2].map(() => saveCipAllowance(id, {}, periodForm({ startsOn: '2027-01-01', endsOn: '2027-12-31' }))));
    expect(results.filter(r => !r.error)).toHaveLength(1);
  });
  it('warns at 80%, reached and exceeded; records real excess without invoices or duplicate notifications', async () => {
    const id = await create(); act(employee);
    for (const hours of ['8', '2', '1', '1']) expect(await saveServiceWork(id, {}, await work(id, { hours }))).toEqual({});
    const alerts = await db.select().from(notifications).where(and(eq(notifications.jobId, id), eq(notifications.userId, admin.id)));
    expect(alerts.filter(a => a.message.startsWith('CIP'))).toHaveLength(3);
    const [period] = await db.select().from(cipAllowances).where(eq(cipAllowances.jobId, id));
    expect(cipUsage(period, await db.select().from(serviceLabor).where(eq(serviceLabor.jobId, id)))).toMatchObject({ used: 12, remaining: 0, excess: 2 });
    act(admin);
    expect(await issueInvoice(id, {}, form({ kind: 'progress', amount: '10', requestKey: randomUUID() }))).toHaveProperty('error');
    expect(await db.select().from(billingInvoices).where(eq(billingInvoices.jobId, id))).toHaveLength(0);
  });
  it('preserves unallocated actual hours and reconciles them when a period is added', async () => {
    const id = await create(); act(employee);
    expect(await saveServiceWork(id, {}, await work(id, { workDate: '2027-02-01', hours: '3' }))).toEqual({});
    expect(await db.query.serviceActivity.findFirst({ where: and(eq(serviceActivity.jobId, id), eq(serviceActivity.event, 'cip_unallocated_alert')) })).toBeTruthy();
    act(admin); expect(await saveCipAllowance(id, {}, periodForm({ startsOn: '2027-01-01', endsOn: '2027-12-31' }))).toEqual({});
    const period = (await db.select().from(cipAllowances).where(eq(cipAllowances.jobId, id))).find(p => p.startsOn === '2027-01-01')!;
    expect(cipUsage(period, await db.select().from(serviceLabor).where(eq(serviceLabor.jobId, id))).used).toBe(3);
  });
  it('audits allowance changes and rejects stale or unauthorized edits', async () => {
    const id = await create();
    const [period] = await db.select().from(cipAllowances).where(eq(cipAllowances.jobId, id));
    const edit = form({ periodId: period.id, periodVersion: period.updatedAt.toISOString(), hours: '12', reason: 'Contract allowance correction' });
    act(employee); expect(await saveCipAllowance(id, {}, edit)).toHaveProperty('error');
    act(admin); expect(await saveCipAllowance(id, {}, edit)).toEqual({});
    expect(await saveCipAllowance(id, {}, edit)).toHaveProperty('error');
    const events = await db.select().from(serviceActivity).where(eq(serviceActivity.jobId, id));
    expect(events.some(e => e.description.includes('10.00 → 12.00') && e.description.includes('Contract allowance correction'))).toBe(true);
  });
  it('rejects stale duplicate work and audits corrections across annual boundaries', async () => {
    const id = await create(); act(employee);
    const data = await work(id, { hours: '2' });
    const results = await Promise.all([saveServiceWork(id, {}, data), saveServiceWork(id, {}, data)]);
    expect(results.filter(r => !r.error)).toHaveLength(1);
    const [entry] = await db.select().from(serviceLabor).where(eq(serviceLabor.jobId, id));
    expect(await saveServiceWork(id, {}, await work(id, { entryId: entry.id, workDate: '2027-01-01', hours: '1.5', correction: 'Correct work date and duration' }))).toEqual({});
    const [period] = await db.select().from(cipAllowances).where(eq(cipAllowances.jobId, id));
    expect(cipUsage(period, await db.select().from(serviceLabor).where(eq(serviceLabor.jobId, id))).used).toBe(0);
    expect((await db.query.serviceActivity.findFirst({ where: and(eq(serviceActivity.jobId, id), eq(serviceActivity.event, 'work_corrected')) }))?.description).toContain('2.00 hours');
  });
  it('records materials with unknown cost, restricts pricing to manager, and retains cost history', async () => {
    const id = await create(); act(employee);
    const material = { kind: 'material', description: 'Replacement cable', quantity: '2', unit: 'each' };
    expect(await saveServiceWork(id, {}, await work(id, { ...material, unitCost: '9' }))).toHaveProperty('error');
    expect(await saveServiceWork(id, {}, await work(id, material))).toEqual({});
    const [entry] = await db.select().from(serviceMaterials).where(eq(serviceMaterials.jobId, id));
    expect(materialCostSummary([entry])).toEqual({ cents: 0, missing: 1 });
    act(admin);
    expect(await saveServiceWork(id, {}, await work(id, { ...material, entryId: entry.id, unitCost: '12.35', correction: 'Supplier receipt received' }))).toEqual({});
    const updated = (await db.query.serviceMaterials.findFirst({ where: eq(serviceMaterials.id, entry.id) }))!;
    expect(materialCostSummary([updated])).toEqual({ cents: 2470, missing: 0 });
    expect((await db.query.serviceActivity.findFirst({ where: and(eq(serviceActivity.jobId, id), eq(serviceActivity.event, 'material_cost_changed')) }))?.description).toContain('unknown → 12.35');
  });
  it('denies unrelated and deactivated users even with stale sessions', async () => {
    const id = await create(); act(stranger);
    expect(await saveServiceWork(id, {}, await work(id))).toHaveProperty('error');
    act(employee); await db.update(users).set({ isActive: false }).where(eq(users.id, employee.id));
    try { expect(await saveServiceWork(id, {}, await work(id))).toHaveProperty('error'); }
    finally { await db.update(users).set({ isActive: true }).where(eq(users.id, employee.id)); }
    expect(await db.select().from(jobAssignments).where(eq(jobAssignments.jobId, id))).toHaveLength(0);
  });
});
