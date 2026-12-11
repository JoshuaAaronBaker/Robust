import { versioned, jobVersioned } from './helpers/worksheet';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Drive the real action code against the real database; stub the session guard
// and revalidatePath (mirrors client-notification.test.ts). `session.user` is
// mutated per test to switch between the GM (deposit work) and the PM
// (authorization) — the actions enforce their own role guards.
const session: { user: Record<string, unknown> } = {
  user: { id: 'unset', role: 'general_manager' },
};
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import {
  clientCategories,
  clients,
  estimates,
  jobs,
  lineItems,
  payments,
  proposals,
  stageOptions,
  stageRecords,
  users,
} from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import {
  authorizePm,
  recordDepositPayment,
  setDepositAmount,
} from '@/lib/actions/deposits';
import { saveClientPo, saveCharges, saveBlocker } from '@/lib/actions/job-workflow';
import { proposalTotals, getProposalForJob } from '@/lib/proposals/queries';
import { recordClientResponse } from '@/lib/actions/client-notification';
import { getDepositForJob } from '@/lib/deposits/queries';
import { renderDepositInvoicePdf } from '@/lib/deposits/deposit-invoice-pdf';
import { RECORD_CLIENT_RESPONSE_STAGE } from '@/lib/workflow/client-response';

const TAG = 'Deposit Integration';

let gmId: string;
let pmId: string;
let billableCategoryId: string;
let nonBillableCategoryId: string;
let clientId: string;
let billableJobId: string; // signed Proposal, awaiting_deposit → full happy path
let nonBillableJobId: string; // proposal sent → recordClientResponse bypass
let acceptedOptionId: string;

const asGm = () => (session.user = { id: gmId, role: 'general_manager', isActive: true });
const asPm = () => (session.user = { id: pmId, role: 'project_manager', isActive: true });

/** Seed a Job + Estimate (one $150 material line) + Proposal at the given state. */
async function seedJob(
  categoryId: string,
  jobStatus: 'awaiting_deposit' | 'approved',
  proposalStatus: 'sent' | 'signed',
) {
  const [job] = await db
    .insert(jobs)
    .values({ clientId, categoryId, pmId, status: jobStatus, contactEmail: 'c@deposit.test' })
    .returning();
  const [estimate] = await db.insert(estimates).values({ jobId: job.id }).returning();
  await db.insert(lineItems).values({
    estimateId: estimate.id,
    kind: 'material',
    description: `${TAG} Display`,
    quantity: '1',
    wholesaleUnitCost: '100.00',
    clientUnitPrice: '150.00',
    position: 0,
  });
  await db.insert(proposals).values({
    jobId: job.id,
    status: proposalStatus,
    ...(proposalStatus === 'signed' ? { signedAt: new Date() } : {}),
  });
  return job.id;
}

beforeAll(async () => {
  const [gm] = await db
    .insert(users)
    .values({ email: `${TAG}-gm@example.com`, name: 'Test GM', role: 'general_manager' })
    .returning();
  gmId = gm.id;
  const [pm] = await db
    .insert(users)
    .values({ email: `${TAG}-pm@example.com`, name: 'Test PM', role: 'project_manager' })
    .returning();
  pmId = pm.id;

  const [billable] = await db
    .insert(clientCategories)
    .values({ name: `${TAG} Billable`, isBillable: true })
    .returning();
  billableCategoryId = billable.id;
  const [nonBillable] = await db
    .insert(clientCategories)
    .values({ name: `${TAG} Non-billable`, isBillable: false })
    .returning();
  nonBillableCategoryId = nonBillable.id;

  const [client] = await db.insert(clients).values({ name: `${TAG} Client` }).returning();
  clientId = client.id;

  billableJobId = await seedJob(billableCategoryId, 'awaiting_deposit', 'signed');
  nonBillableJobId = await seedJob(nonBillableCategoryId, 'approved', 'sent');

  // Stage-16 "Accepted/signed" option, matched by label to sign the Proposal.
  const [accepted] = await db
    .insert(stageOptions)
    .values({ stageKey: RECORD_CLIENT_RESPONSE_STAGE, label: 'Accepted/signed', position: 0 })
    .returning();
  acceptedOptionId = accepted.id;
});

afterAll(async () => {
  for (const id of [billableJobId, nonBillableJobId].filter(Boolean)) {
    await db.delete(jobs).where(eq(jobs.id, id)); // cascades estimate, proposal, lines, invoices, payments, stage records
  }
  if (acceptedOptionId) await db.delete(stageOptions).where(eq(stageOptions.id, acceptedOptionId));
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  for (const id of [billableCategoryId, nonBillableCategoryId].filter(Boolean)) {
    await db.delete(clientCategories).where(eq(clientCategories.id, id));
  }
  await db.delete(users).where(inArray(users.id, [gmId, pmId].filter(Boolean)));
  await pool.end();
});

function depositForm(amount: string) {
  const form = new FormData();
  form.set('depositAmount', amount);
  return form;
}

describe('Client PO replaces the deposit gate', () => {
  it('rejects stale deposit forms without creating payments', async () => {
    asGm();
    await expect(setDepositAmount(billableJobId, depositForm('500'))).rejects.toThrow(/replaced by Client PO/i);
    await expect(recordDepositPayment(billableJobId)).rejects.toThrow(/replaced by Client PO/i);
    expect(await db.query.payments.findFirst({ where: eq(payments.jobId, billableJobId) })).toBeUndefined();
  });
  it('keeps historical deposit PDF generation available', async () => {
    const deposit = await getDepositForJob(billableJobId);
    expect(deposit!.proposalGrandTotalCents).toBe(15000);
    const pdf = await renderDepositInvoicePdf(deposit!);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
  it('blocks work until the PO requirement is confirmed', async () => {
    asPm();
    await expect(authorizePm(billableJobId, await jobVersioned(billableJobId))).rejects.toThrow(/Client PO requirement/i);
  });
  it('rejects employee and unrelated PM changes', async () => {
    const data = new FormData(); data.set('clientPoRequired', 'no');
    session.user = {id: gmId, role: 'employee', isActive: true};
    await db.update(users).set({ role: 'employee' }).where(eq(users.id, gmId));
    expect(await saveClientPo(billableJobId, {}, await jobVersioned(billableJobId, data))).toEqual({error: 'Forbidden'});
    session.user = {id: gmId, role: 'project_manager', isActive: true};
    await db.update(users).set({ role: 'project_manager' }).where(eq(users.id, gmId));
    expect(await saveClientPo(billableJobId, {}, await jobVersioned(billableJobId, data))).toEqual({error: 'Forbidden'});
    await db.update(users).set({ role: 'general_manager' }).where(eq(users.id, gmId));
  });
  it('requires a PO reference when the requirement is yes', async () => {
    asGm();
    const data = new FormData(); data.set('clientPoRequired', 'yes');
    expect(await saveClientPo(billableJobId, {}, await jobVersioned(billableJobId, data))).toEqual({});
    asPm();
    await expect(authorizePm(billableJobId, await jobVersioned(billableJobId))).rejects.toThrow(/record a PO number/i);
  });
  it('records the Client PO without creating a payment, then authorizes once', async () => {
    asGm();
    const data = new FormData(); data.set('clientPoRequired', 'yes'); data.set('clientPoNumber', 'CLIENT-42');
    expect(await saveClientPo(billableJobId, {}, await jobVersioned(billableJobId, data))).toEqual({});
    asPm();
    const blocker = new FormData(); blocker.set('blockerNote', 'Parts missing');
    expect(await saveBlocker(billableJobId, {}, await jobVersioned(billableJobId, blocker))).toEqual({});
    await expect(authorizePm(billableJobId, await jobVersioned(billableJobId))).rejects.toThrow(/blocker/i);
    expect(await saveBlocker(billableJobId, {}, await jobVersioned(billableJobId, new FormData()))).toEqual({});
    await authorizePm(billableJobId, await jobVersioned(billableJobId));
    await expect(authorizePm(billableJobId, await jobVersioned(billableJobId))).rejects.toThrow(/already been authorized/i);
    expect((await db.query.jobs.findFirst({ where: eq(jobs.id, billableJobId) }))!.status).toBe('in_progress');
    expect(await db.query.payments.findFirst({ where: eq(payments.jobId, billableJobId) })).toBeUndefined();
    expect(await saveClientPo(billableJobId, {}, await jobVersioned(billableJobId, data))).toMatchObject({error: expect.stringMatching(/locked/i)});
  });
  it('non-billable jobs skip the PO requirement after approval', async () => {
    asPm();
    const form = new FormData(); form.set('optionId', acceptedOptionId);
    await db.update(proposals).set({ signedDocumentUrl: '/documents/test' }).where(eq(proposals.jobId, nonBillableJobId));
    await recordClientResponse(nonBillableJobId, form);
    expect((await db.query.jobs.findFirst({ where: eq(jobs.id, nonBillableJobId) }))!.status).toBe('awaiting_client_po');
    await authorizePm(nonBillableJobId, await jobVersioned(nonBillableJobId));
    const stamps = await db.select().from(stageRecords).where(and(eq(stageRecords.jobId, nonBillableJobId), eq(stageRecords.stageKey, 'authorizing_project_manager')));
    expect(stamps).toHaveLength(1);
  });
  it('explicit no-PO decision permits billable work without payment', async () => {
    const id = await seedJob(billableCategoryId, 'awaiting_deposit', 'signed');
    try {
      asGm(); const data = new FormData(); data.set('clientPoRequired', 'no');
      expect(await saveClientPo(id, {}, await jobVersioned(id, data))).toEqual({});
      asPm(); await authorizePm(id, await jobVersioned(id));
      expect((await db.query.jobs.findFirst({where: eq(jobs.id, id)}))!.status).toBe('in_progress');
    } finally { await db.delete(jobs).where(eq(jobs.id, id)); }
  });
  it('stores validated charges, includes them in totals, and locks them at review', async () => {
    const id = await seedJob(billableCategoryId, 'approved', 'sent');
    try {
      asPm();
      const form = new FormData(); form.set('taxAmount', '12.34'); form.set('shippingAmount', '7.50');
      expect(await saveCharges(id, {}, await versioned(id, form))).toMatchObject({error: expect.stringMatching(/locked/i)});
      await db.update(jobs).set({status: 'estimating'}).where(eq(jobs.id, id));
      expect(await saveCharges(id, {}, await versioned(id, form))).toEqual({});
      const proposal = (await getProposalForJob(id))!;
      expect(proposalTotals(proposal.lineItems, proposal).grandTotalCents).toBe(16984);
      form.set('taxAmount', '-10');
      expect(await saveCharges(id, {}, await versioned(id, form))).toMatchObject({error: expect.stringMatching(/non-negative/i)});
      await db.update(jobs).set({status: 'pending_approval'}).where(eq(jobs.id, id));
      form.set('taxAmount', '20');
      expect(await saveCharges(id, {}, await versioned(id, form))).toMatchObject({error: expect.stringMatching(/locked/i)});
    } finally { await db.delete(jobs).where(eq(jobs.id, id)); }
  });
});
