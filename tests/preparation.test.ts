import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
const session: { user: Record<string, unknown> } = { user: {} };
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn((path: string) => { throw new Error(`REDIRECT ${path}`); }) }));
import pool, { db } from '@/lib/db';
import { approvalRoute, assessmentItems, clientCategories, clients, estimates, jobs, jobActivity, lineItems, notifications, stageOptions, users, vendors, purchaseOrders } from '@/lib/db/schema';
import { updateLaborLine, setDiscount, sendProposal } from '@/lib/actions/proposals';
import { saveLaborDiscount, saveCharges, saveClientPo, authorizeWork } from '@/lib/actions/job-workflow';
import { notifyClient, uploadSignedProposal, recordClientResponse } from '@/lib/actions/client-notification';
import { generatePurchaseOrders, approvePurchaseOrder, forwardPurchaseOrder } from '@/lib/actions/purchase-orders';
import { updateProjectWork } from '@/lib/actions/project-work';
import { issueInvoice, recordPayment, sendInvoice } from '@/lib/actions/billing';
import { getBilling } from '@/lib/billing/queries';
import { readDocument } from '@/lib/storage/documents';
import { setMailerForTests, type OutboundEmail } from '@/lib/email/mailer';
import { and, eq, inArray } from 'drizzle-orm';
import { createJob } from '@/lib/actions/jobs';
import { assignIntakeTeam, handoffWorksheet, saveAssessmentItem, saveEmployeeDraft, startWorksheetDraft } from '@/lib/actions/preparation';
import { requireJobAccess } from '@/lib/access/jobs';
import { addEstimateLine, updateEstimateLine } from '@/lib/actions/estimates';
import { configureApprovalRoute, submitEstimateForReview, approveEstimate, requestReviewChanges } from '@/lib/actions/approvals';
import { getDashboardForViewer } from '@/lib/dashboard/queries';
import { materialProfit } from '@/lib/estimates/material-profit';
import { jobIsBillable } from '@/lib/jobs/preparation';
import { jobProgress, projectNextAction } from '@/lib/jobs/workflow';

const tag = randomUUID();
let admin: typeof users.$inferSelect, pm: typeof users.$inferSelect, employee: typeof users.$inferSelect, other: typeof users.$inferSelect;
let reviewers: (typeof users.$inferSelect)[] = [];
let clientId: string, categoryId: string;
let route: (typeof approvalRoute.$inferSelect)[] = [];
const ids: string[] = [];
const form = (values: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(values)) f.set(k, v); return f; };
const act = (user: typeof users.$inferSelect) => { session.user = { ...user }; };
const read = async (id: string) => (await db.query.jobs.findFirst({ where: eq(jobs.id, id) }))!;
const estimate = async (id: string) => (await db.query.estimates.findFirst({ where: eq(estimates.jobId, id) }))!;
async function data(id: string, fields: Record<string, string> = {}) { return form({ jobVersion: (await read(id)).updatedAt.toISOString(), estimateVersion: (await estimate(id))?.updatedAt.toISOString() ?? '', ...fields }); }
async function create() {
  act(pm);
  try { const result = await createJob({}, form({ clientId, categoryId, notes: 'New billable installation', vpId: other.id, pmId: pm.id })); throw new Error(result.error || 'Expected redirect'); }
  catch (error) { const match = (error as Error).message.match(/REDIRECT \/jobs\/([\w-]+)/); if (!match) throw error; ids.push(match[1]); return match[1]; }
}
async function draft() {
  const id = await create(); act(admin);
  expect(await assignIntakeTeam(id, {}, await data(id, { pmId: pm.id, employeeId: employee.id }))).toEqual({});
  act(employee); expect(await startWorksheetDraft(id, {}, await data(id))).toEqual({});
  return id;
}
const material = { action: 'save', kind: 'material', description: 'Room display', quantity: '2' };
let routeLock: PoolClient;
beforeAll(async () => {
  routeLock = await pool.connect();
  await routeLock.query('SELECT pg_advisory_lock(76421002)');
  [admin, pm, employee, other] = await db.insert(users).values([
    { email: `${tag}-admin@test.local`, role: 'admin' as const }, { email: `${tag}-pm@test.local`, role: 'project_manager' as const },
    { email: `${tag}-employee@test.local`, role: 'employee' as const }, { email: `${tag}-other@test.local`, role: 'employee' as const },
  ]).returning();
  reviewers = await db.insert(users).values(['Oscar', 'Ricardo', 'Tim', 'Ganim'].map(name => ({ name, email: `${tag}-${name}@test.local`, role: 'employee' as const, isApprover: true }))).returning();
  [clientId] = (await db.insert(clients).values({ name: tag }).returning()).map(c => c.id);
  [categoryId] = (await db.insert(clientCategories).values({ name: tag, isBillable: true }).returning()).map(c => c.id);
  route = await db.select().from(approvalRoute);
  act(admin); expect(await configureApprovalRoute({}, form(Object.fromEntries(reviewers.map((user, i) => [`reviewer${i}`, user.id]))))).toEqual({});
});
afterAll(async () => {
  if (ids.length) await db.delete(jobs).where(inArray(jobs.id, ids));
  await db.delete(approvalRoute); if (route.length) await db.insert(approvalRoute).values(route);
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  if (categoryId) await db.delete(clientCategories).where(eq(clientCategories.id, categoryId));
  if (admin) await db.delete(users).where(inArray(users.id, [admin.id, pm.id, employee.id, other.id, ...reviewers.map(u => u.id)]));
  await routeLock.query('SELECT pg_advisory_unlock(76421002)'); routeLock.release();
  await pool.end();
});

describe('Admin intake, assessment and employee draft', () => {
  it('completes a new billable job through four approvals, client acceptance, purchasing and settlement', async () => {
    const captured: OutboundEmail[] = [];
    setMailerForTests({ send: async email => { captured.push(email); } });
    const [vendor] = await db.insert(vendors).values({ name: tag, email: 'vendor@example.test' }).returning();
    const [accepted] = await db.insert(stageOptions).values({ stageKey: 'record_client_response', label: 'Accepted/signed', position: 99 }).returning();
    const id = await draft();
    const priced = async (fields: Record<string, string> = {}) => form({ expectedVersion: (await estimate(id)).updatedAt.toISOString(), ...fields });
    const work = async (fields: Record<string, string> = {}) => form({ expectedVersion: (await read(id)).updatedAt.toISOString(), version: (await read(id)).updatedAt.toISOString(), ...fields });
    try {
      await db.update(jobs).set({ contactEmail: 'client@example.test' }).where(eq(jobs.id, id));
      expect(await saveEmployeeDraft(id, {}, await data(id, { ...material, quantity: '1' }))).toEqual({});
      expect(await saveEmployeeDraft(id, {}, await data(id, { action: 'save', kind: 'labor', description: 'Installation', quantity: '2' }))).toEqual({});
      expect(await handoffWorksheet(id, {}, await data(id))).toEqual({});
      act(pm);
      const lines = await db.select().from(lineItems).where(eq(lineItems.estimateId, (await estimate(id)).id));
      await updateEstimateLine(lines.find(l => l.kind === 'material')!.id, id, await priced({ description: 'Room display', quantity: '1', wholesaleUnitCost: '50', clientUnitPrice: '100', vendorId: vendor.id }));
      await updateLaborLine(lines.find(l => l.kind === 'labor')!.id, id, await priced({ description: 'Installation', quantity: '2', clientUnitPrice: '50' }));
      expect(await saveLaborDiscount(id, {}, await priced({ laborDiscountType: 'percent', laborDiscountValue: '20' }))).toEqual({});
      await setDiscount(id, await priced({ discountType: 'percent', discountValue: '10' }));
      expect(await saveCharges(id, {}, await priced({ taxAmount: '10', shippingAmount: '5' }))).toEqual({});
      await submitEstimateForReview(id, await priced());
      for (const reviewer of reviewers) { act(reviewer); await approveEstimate(id, await priced()); }
      act(pm); await sendProposal(id); await notifyClient(id);
      expect(captured).toHaveLength(1);
      const released = (await readDocument((await getBilling(id)).snapshot!.documentId)).bytes;
      const upload = new FormData(); upload.set('document', new File([new Uint8Array(released)], 'signed.pdf', { type: 'application/pdf' }));
      await uploadSignedProposal(id, upload);
      await recordClientResponse(id, form({ optionId: accepted.id }));
      expect((await read(id)).status).toBe('awaiting_client_po');
      expect(await authorizeWork(id, {}, await work())).toHaveProperty('error');
      expect(await saveClientPo(id, {}, await work({ clientPoRequired: 'yes', clientPoNumber: 'CLIENT-123' }))).toEqual({});
      await db.update(users).set({ isFinance: true }).where(eq(users.id, admin.id)); act(admin);
      await generatePurchaseOrders(id);
      const po = (await db.query.purchaseOrders.findFirst({ where: eq(purchaseOrders.jobId, id), with: { lines: true } }))!;
      expect(po.lines).toHaveLength(1); expect(Number(po.lines[0].wholesaleUnitCost)).toBe(50);
      await approvePurchaseOrder(po.id, id); await forwardPurchaseOrder(po.id, id, new FormData());
      const invoice = async (kind: string, amount = '') => issueInvoice(id, {}, form({ requestKey: randomUUID(), kind, amount, dueDate: '2099-01-01' }));
      expect(await invoice('progress', '50')).toEqual({});
      expect((await read(id)).status).toBe('awaiting_client_po');
      expect(await invoice('final')).toHaveProperty('error');
      act(pm); expect(await authorizeWork(id, {}, await work())).toEqual({});
      expect(await updateProjectWork(id, {}, await work({ action: 'schedule', date: '2026-12-15' }))).toEqual({});
      expect(await updateProjectWork(id, {}, await work({ action: 'complete', note: 'Installed and tested' }))).toEqual({});
      expect((await read(id)).status).toBe('ready_to_invoice');
      act(admin); expect(await invoice('final')).toEqual({});
      const balance = await getBilling(id);
      expect(balance).toMatchObject({ totalCents: 17700, invoicedCents: 17700, paidCents: 0, outstandingCents: 17700, uninvoicedCents: 0 });
      expect(balance.invoices.map(i => i.amountCents).sort((a,b) => a-b)).toEqual([5000, 12700]);
      const today = new Date().toISOString().slice(0,10);
      for (const invoice of balance.invoices) {
        expect(await sendInvoice(id, invoice.id, {}, form({ recipient: 'client@example.test' }))).toEqual({});
        expect(await recordPayment(id, invoice.id, {}, form({ requestKey: randomUUID(), amount: (invoice.amountCents/100).toString(), receivedDate: today, reference: invoice.number }))).toEqual({});
      }
      expect((await read(id)).status).toBe('closed');
      expect(await getBilling(id)).toMatchObject({ outstandingCents: 0, uninvoicedCents: 0 });
      expect(captured).toHaveLength(4); expect(captured.every(e => e.attachments?.[0].content.subarray(0,5).toString() === '%PDF-')).toBe(true);
      expect((await readDocument(balance.snapshot!.documentId)).bytes).toEqual(released);
      expect(jobProgress(await read(id)).steps.every(step => step.state === 'done')).toBe(true);
    } finally {
      setMailerForTests(null);
      await db.delete(jobs).where(eq(jobs.id, id));
      await db.delete(stageOptions).where(eq(stageOptions.id, accepted.id));
      await db.delete(vendors).where(eq(vendors.id, vendor.id));
    }
  });
  it('creates a billable job in Admin intake and ignores forged assignments', async () => {
    const id = await create(); expect(await read(id)).toMatchObject({ preparationStatus: 'admin_intake', isBillable: true, pmId: null, vpId: null });
    expect(await db.query.notifications.findFirst({ where: and(eq(notifications.jobId, id), eq(notifications.userId, admin.id)) })).toBeTruthy();
    expect((await getDashboardForViewer(admin)).queues.preparation?.some(j => j.id === id)).toBe(true);
    act(employee); expect(await createJob({}, form({ clientId, categoryId }))).toHaveProperty('error');
  });
  it('requires Admin, active staff with correct roles, and serializes assignment', async () => {
    const id = await create();
    expect(await assignIntakeTeam(id, {}, await data(id, { pmId: pm.id, employeeId: employee.id }))).toHaveProperty('error');
    act(admin); expect(await assignIntakeTeam(id, {}, await data(id, { pmId: employee.id, employeeId: pm.id }))).toHaveProperty('error');
    const request = await data(id, { pmId: pm.id, employeeId: employee.id });
    const results = await Promise.all([assignIntakeTeam(id, {}, request), assignIntakeTeam(id, {}, request)]);
    expect(results.filter(r => !r.error)).toHaveLength(1);
    expect((await read(id)).preparationStatus).toBe('assessment');
    act(employee); await expect(requireJobAccess(id)).resolves.toBeTruthy();
    act(other); await expect(requireJobAccess(id)).rejects.toThrow('Forbidden');
  });
  it('copies the assessment template and preserves findings and corrections', async () => {
    const [option] = await db.insert(stageOptions).values({ stageKey: 'project_assessment', label: `Survey ${tag}`, position: 90 }).returning();
    try {
      const id = await create(); act(admin); await assignIntakeTeam(id, {}, await data(id, { pmId: pm.id, employeeId: employee.id }));
      const item = (await db.select().from(assessmentItems).where(eq(assessmentItems.jobId, id))).find(i => i.label === option.label)!;
      await db.update(stageOptions).set({ label: 'Changed template' }).where(eq(stageOptions.id, option.id));
      act(employee); expect(await saveAssessmentItem(id, {}, await data(id, { itemId: item.id, notes: 'Screen measured', completed: 'on' }))).toEqual({});
      expect(await saveAssessmentItem(id, {}, await data(id, { itemId: item.id, notes: 'Corrected measurement' }))).toEqual({});
      expect((await db.query.assessmentItems.findFirst({ where: eq(assessmentItems.id, item.id) }))?.label).toBe(option.label);
      const events = await db.select().from(jobActivity).where(eq(jobActivity.jobId, id));
      expect(events.some(e => e.detail.includes('Screen measured') && e.detail.includes('Corrected measurement'))).toBe(true);
      expect(await startWorksheetDraft(id, {}, await data(id))).toEqual({}); // no mandatory checklist gate
    } finally { await db.delete(stageOptions).where(eq(stageOptions.id, option.id)); }
  });
  it('records scope and hours while rejecting employee financial reads and mutations', async () => {
    const id = await draft();
    expect(await saveEmployeeDraft(id, {}, await data(id, { ...material, clientUnitPrice: '1' }))).toHaveProperty('error');
    expect(await saveEmployeeDraft(id, {}, await data(id, material))).toEqual({});
    expect(await saveEmployeeDraft(id, {}, await data(id, { action: 'save', kind: 'labor', description: 'Install', quantity: '4.25' }))).toEqual({});
    await expect(requireJobAccess(id, 'pricing')).rejects.toThrow('Forbidden');
    await expect(addEstimateLine((await estimate(id)).id, id, form({ description: 'Unauthorized', expectedVersion: (await estimate(id)).updatedAt.toISOString() }))).rejects.toThrow('Forbidden');
    const lines = await db.select().from(lineItems).where(eq(lineItems.estimateId, (await estimate(id)).id));
    expect(lines.every(line => line.clientUnitPrice === null && line.wholesaleUnitCost === null)).toBe(true);
  });
  it('locks submitted drafts, requires return reasons, and retains manager pricing through employee corrections', async () => {
    const id = await draft(); await saveEmployeeDraft(id, {}, await data(id, material));
    expect(await handoffWorksheet(id, {}, await data(id))).toEqual({});
    expect(await saveEmployeeDraft(id, {}, await data(id, material))).toHaveProperty('error');
    act(pm); const est = await estimate(id); const line = (await db.query.lineItems.findFirst({ where: eq(lineItems.estimateId, est.id) }))!;
    await updateEstimateLine(line.id, id, form({ expectedVersion: est.updatedAt.toISOString(), description: line.description, quantity: '2', wholesaleUnitCost: '125', clientUnitPrice: '200' }));
    expect(await handoffWorksheet(id, {}, await data(id, { action: 'return' }))).toHaveProperty('error');
    expect(await handoffWorksheet(id, {}, await data(id, { action: 'return', reason: 'Confirm number of displays' }))).toEqual({});
    act(employee); expect(await saveEmployeeDraft(id, {}, await data(id, { ...material, lineId: line.id, quantity: '3' }))).toEqual({});
    expect(await db.query.lineItems.findFirst({ where: eq(lineItems.id, line.id) })).toMatchObject({ quantity: '3.00', wholesaleUnitCost: '125.00', clientUnitPrice: '200.00' });
    expect(await handoffWorksheet(id, {}, await data(id))).toEqual({});
    expect((await getDashboardForViewer(pm)).queues.preparation?.some(j => j.id === id)).toBe(true);
  });
  it('revokes old employee access after reassignment and rejects stale drafts', async () => {
    const id = await draft(); const stale = await data(id, material);
    act(admin); expect(await assignIntakeTeam(id, {}, await data(id, { pmId: pm.id, employeeId: other.id, reason: 'Coverage change' }))).toEqual({});
    act(employee); expect(await saveEmployeeDraft(id, {}, stale)).toHaveProperty('error');
    expect(await saveEmployeeDraft(id, {}, await data(id, material))).toHaveProperty('error');
    await expect(requireJobAccess(id)).rejects.toThrow('Forbidden');
    act(other); expect(await saveEmployeeDraft(id, {}, await data(id, material))).toEqual({});
  });
  it('requires handoff and priced lines, preserves the four approvals and revision restart rules', async () => {
    const id = await draft(); await saveEmployeeDraft(id, {}, await data(id, material));
    act(pm); await expect(submitEstimateForReview(id, form({ expectedVersion: (await estimate(id)).updatedAt.toISOString() }))).rejects.toThrow(/submit the draft/);
    act(employee); await handoffWorksheet(id, {}, await data(id));
    act(pm); await expect(submitEstimateForReview(id, form({ expectedVersion: (await estimate(id)).updatedAt.toISOString() }))).rejects.toThrow(/Price every/);
    const line = (await db.query.lineItems.findFirst({ where: eq(lineItems.estimateId, (await estimate(id)).id) }))!;
    await updateEstimateLine(line.id, id, form({ expectedVersion: (await estimate(id)).updatedAt.toISOString(), description: line.description, quantity: '2', wholesaleUnitCost: '100', clientUnitPrice: '150' }));
    await submitEstimateForReview(id, form({ expectedVersion: (await estimate(id)).updatedAt.toISOString() }));
    act(reviewers[0]); await expect(requireJobAccess(id, 'pricing')).resolves.toBeTruthy();
    await approveEstimate(id, form({ expectedVersion: (await estimate(id)).updatedAt.toISOString() }));
    act(reviewers[1]); expect(await requestReviewChanges(id, {}, form({ expectedVersion: (await estimate(id)).updatedAt.toISOString(), reason: 'Revise quantity' }))).toEqual({});
    act(pm); expect(await handoffWorksheet(id, {}, await data(id, { action: 'return', reason: 'Recheck quantity on site' }))).toEqual({});
    act(employee); await saveEmployeeDraft(id, {}, await data(id, { ...material, lineId: line.id, quantity: '3' })); await handoffWorksheet(id, {}, await data(id));
    act(pm); await submitEstimateForReview(id, form({ expectedVersion: (await estimate(id)).updatedAt.toISOString() }));
    expect((await read(id)).approverId).toBe(reviewers[0].id);
    for (const reviewer of reviewers) { act(reviewer); await approveEstimate(id, form({ expectedVersion: (await estimate(id)).updatedAt.toISOString() })); }
    expect((await read(id)).status).toBe('approved');
    act(employee); expect(await saveEmployeeDraft(id, {}, await data(id, material))).toHaveProperty('error');
  });
  it('rejects inactive users even when their old session remains active', async () => {
    const id = await draft(); await db.update(users).set({ isActive: false }).where(eq(users.id, employee.id));
    try { expect(await saveEmployeeDraft(id, {}, await data(id, material))).toHaveProperty('error'); await expect(requireJobAccess(id)).rejects.toThrow('Forbidden'); }
    finally { await db.update(users).set({ isActive: true }).where(eq(users.id, employee.id)); }
  });
  it('keeps progress and next actions aligned with preparation state', async () => {
    const id = await draft(); const job = await read(id);
    expect(projectNextAction(job.status, null, job.preparationStatus)).toMatchObject({ label: 'Draft worksheet', section: '/estimate' });
    expect(jobProgress(job).steps.find(step => step.state === 'current')?.label).toBe('Worksheet / PM review');
    expect(jobIsBillable({ isBillable: true, category: { isBillable: false } })).toBe(true);
  });
});

describe('Materials profit', () => {
  const lines = [{ kind: 'material' as const, quantity: '1', wholesaleUnitCost: '1000', clientUnitPrice: '1500' }, { kind: 'labor' as const, quantity: '10', wholesaleUnitCost: null, clientUnitPrice: '100' }];
  it('allocates a fixed project discount after the labor discount and excludes tax/shipping', () => {
    expect(materialProfit(lines, { discountType: 'amount', discountValue: '230', laborDiscountType: 'percent', laborDiscountValue: '20', taxAmount: '99', shippingAmount: '50' })).toMatchObject({ cost: 100000, price: 150000, allocatedDiscount: 15000, before: 50000, after: 35000 });
  });
  it('does not pretend missing costs are free or invent profit', () => {
    expect(materialProfit([{ ...lines[0], wholesaleUnitCost: null }], { discountType: null, discountValue: null })).toMatchObject({ incomplete: 1, before: null, after: null });
  });
  it('caps discounts and handles a zero selling-price base', () => {
    expect(materialProfit([{ ...lines[0], clientUnitPrice: '0' }], { discountType: 'amount', discountValue: '500' })).toMatchObject({ allocatedDiscount: 0, before: -100000, after: -100000 });
  });
});
