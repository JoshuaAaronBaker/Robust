import { versioned } from './helpers/worksheet';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
const session: { user: Record<string, unknown> } = { user: {} };
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
import pool, { db } from '@/lib/db';
import { clientCategories, clients, estimates, jobs, lineItems, proposals, users } from '@/lib/db/schema';
import { eq, inArray } from 'drizzle-orm';
import { saveLaborDiscount } from '@/lib/actions/job-workflow';
import { createProposal, setDiscount } from '@/lib/actions/proposals';
import { getProposalForJob, proposalTotals } from '@/lib/proposals/queries';
import { renderProposalPdf } from '@/lib/proposals/proposal-pdf';

let admin: typeof users.$inferSelect;
let pm: typeof users.$inferSelect;
let unrelated: typeof users.$inferSelect;
let jobId: string;
let clientId: string;
let categoryId: string;
let estimateId: string;
const form = (type: string, value: string) => { const f = new FormData(); f.set('laborDiscountType', type); f.set('laborDiscountValue', value); return f; };
const lines = [{ kind: 'material' as const, quantity: '1', clientUnitPrice: '1000' }, { kind: 'labor' as const, quantity: '5', clientUnitPrice: '100' }];
beforeAll(async () => {
  const tag = randomUUID();
  [admin, pm, unrelated] = await db.insert(users).values([
    { email: `${tag}-admin@example.test`, role: 'admin' as const },
    { email: `${tag}-pm@example.test`, role: 'project_manager' as const },
    { email: `${tag}-other@example.test`, role: 'project_manager' as const },
  ]).returning();
  const [category] = await db.insert(clientCategories).values({ name: `Discount ${tag}`, isBillable: true }).returning(); categoryId = category.id;
  const [client] = await db.insert(clients).values({ name: 'DEMO - Labor and Project Discounts' }).returning(); clientId = client.id;
  const [job] = await db.insert(jobs).values({ clientId, categoryId, pmId: pm.id, status: 'estimating' }).returning(); jobId = job.id;
  const [estimate] = await db.insert(estimates).values({ jobId }).returning(); estimateId = estimate.id;
  await db.insert(lineItems).values(lines.map((line, position) => ({ ...line, estimateId, position, description: line.kind === 'labor' ? 'Installation and testing' : 'Conference room display' })));
});
beforeEach(async () => {
  session.user = { ...admin };
  await db.update(jobs).set({ status: 'estimating' }).where(eq(jobs.id, jobId));
  await db.update(estimates).set({ laborDiscountType: null, laborDiscountValue: null, approvedAt: null }).where(eq(estimates.id, estimateId));
});
afterAll(async () => {
  if (jobId) await db.delete(jobs).where(eq(jobs.id, jobId));
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  if (categoryId) await db.delete(clientCategories).where(eq(clientCategories.id, categoryId));
  if (admin) await db.delete(users).where(inArray(users.id, [admin.id, pm.id, unrelated.id]));
  await pool.end();
});

describe('Labor discount calculation', () => {
  it('applies labor first, project second, and adds unchanged tax/shipping last', () => {
    expect(proposalTotals(lines, { laborDiscountType: 'percent', laborDiscountValue: '25', discountType: 'percent', discountValue: '10', taxAmount: '80', shippingAmount: '20' })).toMatchObject({
      materialsCents: 100000, laborCents: 50000, laborDiscountCents: 12500, netLaborCents: 37500, discountCents: 13750, grandTotalCents: 133750,
    });
  });
  it('caps a fixed labor discount at labor and never discounts materials with it', () => {
    expect(proposalTotals(lines, { laborDiscountType: 'amount', laborDiscountValue: '700', discountType: 'amount', discountValue: '100' })).toMatchObject({ laborDiscountCents: 50000, netLaborCents: 0, discountCents: 10000, grandTotalCents: 90000 });
    expect(proposalTotals([lines[0]], { laborDiscountType: 'amount', laborDiscountValue: '700', discountType: null, discountValue: null })).toMatchObject({ laborDiscountCents: 0, grandTotalCents: 100000 });
  });
  it('caps project discounts at the remaining subtotal and preserves legacy math without a labor discount', () => {
    expect(proposalTotals(lines, { laborDiscountType: 'percent', laborDiscountValue: '100', discountType: 'amount', discountValue: '2000', taxAmount: '80', shippingAmount: '20' })).toMatchObject({ discountCents: 100000, grandTotalCents: 10000 });
    expect(proposalTotals(lines, { discountType: 'percent', discountValue: '10' })).toMatchObject({ laborDiscountCents: 0, discountCents: 15000, grandTotalCents: 135000 });
  });
  it('rounds each percentage discount to whole cents', () => {
    expect(proposalTotals([{ kind: 'labor', quantity: '1', clientUnitPrice: '0.05' }], { laborDiscountType: 'percent', laborDiscountValue: '10', discountType: 'percent', discountValue: '50' })).toMatchObject({ laborDiscountCents: 1, netLaborCents: 4, discountCents: 2, grandTotalCents: 2 });
  });
});

describe('Labor discount persistence and guards', () => {
  it('can be saved on the worksheet before creating a proposal, and cleared', async () => {
    session.user = { ...pm };
    expect(await saveLaborDiscount(jobId, {}, await versioned(jobId, form('amount', '75.50')))).toEqual({});
    expect(await db.query.estimates.findFirst({ where: eq(estimates.id, estimateId) })).toMatchObject({ laborDiscountType: 'amount', laborDiscountValue: '75.50' });
    expect(await db.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) })).toBeUndefined();
    expect(await saveLaborDiscount(jobId, {}, await versioned(jobId, form('', '75.50')))).toEqual({});
    expect(await db.query.estimates.findFirst({ where: eq(estimates.id, estimateId) })).toMatchObject({ laborDiscountType: null, laborDiscountValue: null });
  });
  it.each([['percent', '101'], ['amount', '-1'], ['amount', 'NaN'], ['amount', '1.234'], ['amount', '10000000000'], ['percent', ''], ['unsupported', '5']])('rejects invalid discount %s %s', async (type, value) => {
    expect(await saveLaborDiscount(jobId, {}, await versioned(jobId, form(type, value)))).toHaveProperty('error');
    expect((await db.query.estimates.findFirst({ where: eq(estimates.id, estimateId) }))?.laborDiscountType).toBeNull();
  });
  it('rejects unrelated PMs, employees, and inactive sessions', async () => {
    for (const user of [{ ...unrelated }, { ...pm, role: 'employee' }, { ...admin, isActive: false }]) {
      if (user.id === pm.id) await db.update(users).set({ role: 'employee' }).where(eq(users.id, pm.id));
      session.user = user; expect(await saveLaborDiscount(jobId, {}, await versioned(jobId, form('percent', '10')))).toMatchObject({ error: 'Forbidden' });
    }
    await db.update(users).set({ role: 'project_manager' }).where(eq(users.id, pm.id));
  });
  it('locks discounts during review and after approval', async () => {
    await db.update(jobs).set({ status: 'pending_approval' }).where(eq(jobs.id, jobId));
    expect(await saveLaborDiscount(jobId, {}, await versioned(jobId, form('percent', '10')))).toMatchObject({ error: expect.stringMatching(/locked/) });
    await db.update(jobs).set({ status: 'estimating' }).where(eq(jobs.id, jobId));
    await db.update(estimates).set({ approvedAt: new Date() }).where(eq(estimates.id, estimateId));
    expect(await saveLaborDiscount(jobId, {}, await versioned(jobId, form('percent', '10')))).toMatchObject({ error: expect.stringMatching(/locked/) });
  });
  it('carries both discounts through the proposal query and PDF renderer', async () => {
    expect(await saveLaborDiscount(jobId, {}, await versioned(jobId, form('percent', '25')))).toEqual({});
    await createProposal(jobId);
    const project = new FormData(); project.set('discountType', 'percent'); project.set('discountValue', '10');
    await setDiscount(jobId, await versioned(jobId, project));
    await db.update(estimates).set({ taxAmount: '80', shippingAmount: '20' }).where(eq(estimates.id, estimateId));
    const proposal = (await getProposalForJob(jobId))!;
    expect(proposal).toMatchObject({ laborDiscountType: 'percent', laborDiscountValue: '25.00', discountType: 'percent', discountValue: '10.00' });
    expect(proposalTotals(proposal.lineItems, proposal).grandTotalCents).toBe(133750);
    const pdf = await renderProposalPdf(proposal);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    if (process.env.LABOR_DISCOUNT_PREVIEW) await writeFile(process.env.LABOR_DISCOUNT_PREVIEW, pdf);
  });
});
