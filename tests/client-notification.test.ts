import { freezeProposal } from '@/lib/proposals/snapshots';
import { readDocument } from '@/lib/storage/documents';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

// Drive the real action code against the real database; stub the session guard
// (a real PM User is created in beforeAll so stage stamps satisfy the FK) and
// revalidatePath (mirrors approvals.test.ts).
const session: { user: Record<string, unknown> } = {
  user: { id: 'unset', role: 'project_manager', isActive: true },
};
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import {
  clientCategories,
  clients,
  emailMessages,
  estimates,
  estimateApprovals,
  jobs,
  lineItems,
  proposals,
  stageOptions,
  stageRecords,
  users,
  vendors,
} from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import {
  notifyClient,
  recordClientResponse,
  uploadSignedProposal,
} from '@/lib/actions/client-notification';
import { setMailerForTests, type OutboundEmail } from '@/lib/email/mailer';
import { RECORD_CLIENT_RESPONSE_STAGE } from '@/lib/workflow/client-response';

const TAG = 'ClientNotif Integration';
const CONTACT_EMAIL = 'contact@clientnotif.test';

let pmId: string;
let vendorId: string;
let billableCategoryId: string;
let nonBillableCategoryId: string;
let clientId: string;
let billableJobId: string; // proposal 'sent' → full happy path
let nonBillableJobId: string; // accept → in_progress
let draftJobId: string; // proposal 'draft' → notify gate
let acceptedOptionId: string;
let awaitingOptionId: string;

const captured: OutboundEmail[] = [];
const reviewerIds: string[] = [];

/** Seed a Job with an Estimate (one material line) and a Proposal at `status`. */
async function seedJob(categoryId: string, status: 'draft' | 'sent') {
  const [job] = await db
    .insert(jobs)
    .values({ clientId, categoryId, pmId, status: 'approved', contactEmail: CONTACT_EMAIL, contactName: 'Pat Client' })
    .returning();
  const [estimate] = await db.insert(estimates).values({ jobId: job.id, approvedAt: status === 'sent' ? new Date() : null }).returning();
  if (status === 'sent') await db.insert(estimateApprovals).values(reviewerIds.map((reviewerId, position) => ({estimateId: estimate.id, position, reviewerId, approvedAt: new Date()})));
  await db.insert(lineItems).values({
    estimateId: estimate.id,
    kind: 'material',
    description: `${TAG} Speaker`,
    quantity: '1',
    wholesaleUnitCost: '100.00',
    clientUnitPrice: '150.00',
    position: 0,
  });
  await db.insert(proposals).values({ jobId: job.id, status, signedDocumentUrl: status === 'sent' ? '/documents/test-signed' : null });
  if (status === 'sent') await db.transaction(tx => freezeProposal(tx,job.id));
  return job.id;
}

async function cleanup() {
  for (const id of [billableJobId, nonBillableJobId, draftJobId].filter(Boolean)) {
    await db.delete(jobs).where(eq(jobs.id, id)); // cascades estimate, proposal, lines, stage records
  }
  await db
    .delete(stageOptions)
    .where(inArray(stageOptions.id, [acceptedOptionId, awaitingOptionId].filter(Boolean)));
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  for (const id of [billableCategoryId, nonBillableCategoryId].filter(Boolean)) {
    await db.delete(clientCategories).where(eq(clientCategories.id, id));
  }
  if (pmId) await db.delete(users).where(eq(users.id, pmId));
  if (reviewerIds.length) await db.delete(users).where(inArray(users.id, reviewerIds));
}

beforeAll(async () => {
  for (let i = 0; i < 4; i++) {
    const [reviewer] = await db.insert(users).values({email: `notification-reviewer-${i}@example.test`, isApprover: true}).returning();
    reviewerIds.push(reviewer.id);
  }
  const [pm] = await db
    .insert(users)
    .values({ email: `${TAG}-pm@example.com`, name: 'Test PM', role: 'project_manager', isActive: true })
    .returning();
  pmId = pm.id;
  session.user = { id: pmId, role: 'project_manager', isActive: true };

  const [vendor] = await db.insert(vendors).values({ name: `${TAG} Vendor` }).returning();
  vendorId = vendor.id;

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

  billableJobId = await seedJob(billableCategoryId, 'sent');
  nonBillableJobId = await seedJob(nonBillableCategoryId, 'sent');
  draftJobId = await seedJob(billableCategoryId, 'draft');

  // Stage-16 options. The "Accepted/signed" label is matched in code to trigger
  // the signing gate, so it must be exact.
  const [accepted] = await db
    .insert(stageOptions)
    .values({ stageKey: RECORD_CLIENT_RESPONSE_STAGE, label: 'Accepted/signed', position: 0 })
    .returning();
  acceptedOptionId = accepted.id;
  const [awaiting] = await db
    .insert(stageOptions)
    .values({ stageKey: RECORD_CLIENT_RESPONSE_STAGE, label: 'Awaiting response', position: 1 })
    .returning();
  awaitingOptionId = awaiting.id;
});

beforeEach(() => {
  captured.length = 0;
  setMailerForTests({
    async send(email) {
      captured.push(email);
    },
  });
});

afterAll(async () => {
  setMailerForTests(null);
  await cleanup();
  if (vendorId) await db.delete(vendors).where(eq(vendors.id, vendorId));
  await pool.end();
});

describe('Client notification + signed Proposal upload (issue #8)', () => {
  it('refuses to notify the Client while the Proposal is still a draft', async () => {
    await expect(notifyClient(draftJobId)).rejects.toThrow(/sen|approve/i);
    expect(captured).toHaveLength(0);
  });

  it('emails the Proposal PDF, audits it, and date-stamps stage 14', async () => {
    await notifyClient(billableJobId);

    // Email captured with the PDF attached.
    expect(captured).toHaveLength(1);
    expect(captured[0].to).toBe(CONTACT_EMAIL);
    const attachment = captured[0].attachments?.[0];
    expect(attachment?.filename).toBe('proposal.pdf');
    expect(attachment!.content.subarray(0, 5).toString('latin1')).toBe('%PDF-');

    // Audit row.
    const audit = await db.select().from(emailMessages).where(eq(emailMessages.jobId, billableJobId));
    expect(audit).toHaveLength(1);
    expect(audit[0].toAddress).toBe(CONTACT_EMAIL);

    // Stage 14 stamped.
    const stamp = await db
      .select()
      .from(stageRecords)
      .where(and(eq(stageRecords.jobId, billableJobId), eq(stageRecords.stageKey, 'notify_client')));
    expect(stamp).toHaveLength(1);
    expect(stamp[0].completedAt).toBeInstanceOf(Date);
  });

  it('stores the uploaded signed Proposal URL and date-stamps stage 15', async () => {
    const form = new FormData();
    form.set('document', new File([Buffer.from('%PDF-1.4 signed')], 'signed.pdf', { type: 'application/pdf' }));
    await uploadSignedProposal(billableJobId, form);

    const proposal = await db.query.proposals.findFirst({ where: eq(proposals.jobId, billableJobId) });
    expect(proposal!.signedDocumentUrl).toMatch(/^\/documents\/[0-9a-f-]+$/);
    expect((await readDocument(proposal!.signedDocumentUrl!.split('/').pop()!)).bytes.subarray(0,5).toString()).toBe('%PDF-');

    const stamp = await db
      .select()
      .from(stageRecords)
      .where(and(eq(stageRecords.jobId, billableJobId), eq(stageRecords.stageKey, 'receive_from_client')));
    expect(stamp).toHaveLength(1);
  });

  it('records a non-accepting response without advancing the Job', async () => {
    const form = new FormData();
    form.set('optionId', awaitingOptionId);
    await recordClientResponse(billableJobId, form);

    const proposal = await db.query.proposals.findFirst({ where: eq(proposals.jobId, billableJobId) });
    expect(proposal!.status).toBe('sent');
    expect(proposal!.signedAt).toBeNull();

    const job = await db.query.jobs.findFirst({ where: eq(jobs.id, billableJobId) });
    expect(job!.status).toBe('approved');
  });

  it('"Accepted/signed" signs the Proposal and releases a billable Job to awaiting_client_po', async () => {
    const form = new FormData();
    form.set('optionId', acceptedOptionId);
    await recordClientResponse(billableJobId, form);

    const proposal = await db.query.proposals.findFirst({ where: eq(proposals.jobId, billableJobId) });
    expect(proposal!.status).toBe('signed');
    expect(proposal!.signedAt).toBeInstanceOf(Date);

    const job = await db.query.jobs.findFirst({ where: eq(jobs.id, billableJobId) });
    expect(job!.status).toBe('awaiting_client_po');
  });

  it('"Accepted/signed" releases a non-billable Job to explicit work authorization', async () => {
    const form = new FormData();
    form.set('optionId', acceptedOptionId);
    await recordClientResponse(nonBillableJobId, form);

    const job = await db.query.jobs.findFirst({ where: eq(jobs.id, nonBillableJobId) });
    expect(job!.status).toBe('awaiting_client_po');
  });
});
