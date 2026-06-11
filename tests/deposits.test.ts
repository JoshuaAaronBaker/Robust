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
  invoices,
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

const asGm = () => (session.user = { id: gmId, role: 'general_manager' });
const asPm = () => (session.user = { id: pmId, role: 'project_manager' });

/** Seed a Job + Estimate (one $150 material line) + Proposal at the given state. */
async function seedJob(
  categoryId: string,
  jobStatus: 'awaiting_deposit' | 'approved',
  proposalStatus: 'sent' | 'signed',
) {
  const [job] = await db
    .insert(jobs)
    .values({ clientId, categoryId, status: jobStatus, contactEmail: 'c@deposit.test' })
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

describe('Deposit gate + Deposit Invoice (issue #9)', () => {
  it('refuses to set a deposit on a non-GM session', async () => {
    asPm();
    await expect(setDepositAmount(billableJobId, depositForm('500'))).rejects.toThrow(/forbidden/i);
  });

  it('GM sets the deposit amount on a billable Job awaiting deposit', async () => {
    asGm();
    await setDepositAmount(billableJobId, depositForm('500.00'));

    const job = await db.query.jobs.findFirst({ where: eq(jobs.id, billableJobId) });
    expect(job!.depositAmount).toBe('500.00');
  });

  it('generates a Deposit Invoice PDF derived from the Proposal grand total', async () => {
    const deposit = await getDepositForJob(billableJobId);
    // Proposal grand total = one $150 material line.
    expect(deposit!.proposalGrandTotalCents).toBe(15000);

    const pdf = await renderDepositInvoicePdf(deposit!);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('rejects PM authorization on a billable Job before the deposit is recorded', async () => {
    asPm();
    await expect(authorizePm(billableJobId)).rejects.toThrow(/deposit must be recorded/i);

    const stamps = await db
      .select()
      .from(stageRecords)
      .where(
        and(
          eq(stageRecords.jobId, billableJobId),
          eq(stageRecords.stageKey, 'authorizing_project_manager'),
        ),
      );
    expect(stamps).toHaveLength(0);
  });

  it('GM records the deposit: payment + invoice written, Job advances to in_progress', async () => {
    asGm();
    await recordDepositPayment(billableJobId);

    const payment = await db.query.payments.findFirst({
      where: and(eq(payments.jobId, billableJobId), eq(payments.kind, 'deposit')),
    });
    expect(payment!.status).toBe('received');
    expect(payment!.amount).toBe('500.00');
    expect(payment!.receivedAt).toBeInstanceOf(Date);
    expect(payment!.recordedById).toBe(gmId);

    const invoice = await db.query.invoices.findFirst({
      where: and(eq(invoices.jobId, billableJobId), eq(invoices.kind, 'deposit')),
    });
    expect(invoice!.amount).toBe('500.00');
    expect(payment!.invoiceId).toBe(invoice!.id);

    const job = await db.query.jobs.findFirst({ where: eq(jobs.id, billableJobId) });
    expect(job!.status).toBe('in_progress');
  });

  it('rejects a second deposit recording once the gate is cleared', async () => {
    asGm();
    await expect(recordDepositPayment(billableJobId)).rejects.toThrow(/not awaiting a deposit/i);
  });

  it('PM authorization is unblocked after the deposit is recorded', async () => {
    asPm();
    await authorizePm(billableJobId);

    const stamps = await db
      .select()
      .from(stageRecords)
      .where(
        and(
          eq(stageRecords.jobId, billableJobId),
          eq(stageRecords.stageKey, 'authorizing_project_manager'),
        ),
      );
    expect(stamps).toHaveLength(1);
    expect(stamps[0].completedById).toBe(pmId);
  });

  it('non-billable Job: signing the Proposal advances it without a deposit', async () => {
    asPm();
    const form = new FormData();
    form.set('optionId', acceptedOptionId);
    await recordClientResponse(nonBillableJobId, form);

    const job = await db.query.jobs.findFirst({ where: eq(jobs.id, nonBillableJobId) });
    expect(job!.status).toBe('in_progress');

    // No deposit payment exists for a non-billable Job.
    const payment = await db.query.payments.findFirst({
      where: eq(payments.jobId, nonBillableJobId),
    });
    expect(payment).toBeUndefined();
  });

  it('non-billable Job: setting a deposit is rejected, and PM authorization is not gated', async () => {
    asGm();
    await expect(setDepositAmount(nonBillableJobId, depositForm('100'))).rejects.toThrow(
      /non-billable/i,
    );

    asPm();
    await authorizePm(nonBillableJobId); // no deposit required
    const stamps = await db
      .select()
      .from(stageRecords)
      .where(
        and(
          eq(stageRecords.jobId, nonBillableJobId),
          eq(stageRecords.stageKey, 'authorizing_project_manager'),
        ),
      );
    expect(stamps).toHaveLength(1);
  });
});
