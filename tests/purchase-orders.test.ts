import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

// Drive the real action code against the real database; stub the session guard
// (a real Finance User is created in beforeAll so stage stamps satisfy the FK)
// and revalidatePath (mirrors client-notification.test.ts). The session object
// is mutated per-test to flip the Finance capability for the 403 case.
const session: { user: Record<string, unknown> } = {
  user: { id: 'unset', role: 'project_manager', isActive: true, isFinance: true },
};
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => session) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import {
  clientCategories,
  clients,
  emailMessages,
  estimates,
  jobs,
  lineItems,
  poTemplates,
  proposals,
  purchaseOrderLines,
  purchaseOrders,
  stageRecords,
  users,
  vendors,
} from '@/lib/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import {
  addPoLine,
  approvePurchaseOrder,
  cancelPurchaseOrder,
  createPoFromTemplate,
  deletePoLine,
  deletePurchaseOrder,
  forwardPurchaseOrder,
  generatePurchaseOrders,
  importPoLinesCsv,
  savePoAsTemplate,
  updatePoLine,
} from '@/lib/actions/purchase-orders';
import { setMailerForTests, type OutboundEmail } from '@/lib/email/mailer';

const TAG = 'PO Integration';

let financeId: string;
let clientId: string;
let categoryId: string;
let vendorAId: string;
let vendorBId: string;
const vendorAEmail = 'vendor-a@po.test';

const captured: OutboundEmail[] = [];

/** Seed a Job with an Estimate; `approved` stamps the Estimate approval. */
async function seedJob(opts: { approved: boolean; withVendors: boolean; accepted?: boolean }) {
  const [job] = await db
    .insert(jobs)
    .values({ clientId, categoryId, status: 'approved' })
    .returning();
  await db.insert(proposals).values({ jobId: job.id, status: opts.accepted === false ? 'sent' : 'signed', signedAt: opts.accepted === false ? null : new Date() });
  const [estimate] = await db
    .insert(estimates)
    .values({ jobId: job.id, approvedAt: opts.approved ? new Date() : null })
    .returning();

  const lines = await db
    .insert(lineItems)
    .values([
      {
        estimateId: estimate.id,
        kind: 'material' as const,
        description: `${TAG} Projector`,
        modelNumber: 'PJ-100',
        vendorId: opts.withVendors ? vendorAId : null,
        quantity: '2',
        wholesaleUnitCost: '500.00',
        position: 0,
      },
      {
        estimateId: estimate.id,
        kind: 'material' as const,
        description: `${TAG} Speaker`,
        modelNumber: 'SP-9',
        vendorId: opts.withVendors ? vendorBId : null,
        quantity: '4',
        wholesaleUnitCost: '125.00',
        position: 1,
      },
      // Labor line — must never appear on a PO.
      {
        estimateId: estimate.id,
        kind: 'labor' as const,
        description: `${TAG} Install labor`,
        quantity: '8',
        clientUnitPrice: '95.00',
        position: 2,
      },
    ])
    .returning();
  return { jobId: job.id, lineAId: lines[0].id, lineBId: lines[1].id };
}

beforeAll(async () => {
  const [finance] = await db
    .insert(users)
    .values({ email: `${TAG}-finance@example.com`, name: 'Test Finance', role: 'project_manager', isActive: true, isFinance: true })
    .returning();
  financeId = finance.id;
  session.user = { id: financeId, role: 'project_manager', isActive: true, isFinance: true };

  const [vendorA] = await db
    .insert(vendors)
    .values({ name: `${TAG} Vendor A`, email: vendorAEmail })
    .returning();
  vendorAId = vendorA.id;
  const [vendorB] = await db.insert(vendors).values({ name: `${TAG} Vendor B` }).returning();
  vendorBId = vendorB.id;

  const [category] = await db
    .insert(clientCategories)
    .values({ name: `${TAG} Billable`, isBillable: true })
    .returning();
  categoryId = category.id;

  const [client] = await db.insert(clients).values({ name: `${TAG} Client` }).returning();
  clientId = client.id;
});

beforeEach(async () => {
  await db.update(users).set({ isActive: true, isFinance: true }).where(eq(users.id, financeId));
  session.user = { id: financeId, role: 'project_manager', isActive: true, isFinance: true };
  captured.length = 0;
  setMailerForTests({
    async send(email) {
      captured.push(email);
    },
  });
});

afterAll(async () => {
  setMailerForTests(null);
  // Clean up every Job seeded by this suite (cascades estimates, lines, POs).
  const seeded = await db
    .select({ id: jobs.id })
    .from(jobs)
    .innerJoin(clients, eq(jobs.clientId, clients.id))
    .where(eq(clients.id, clientId));
  for (const { id } of seeded) await db.delete(jobs).where(eq(jobs.id, id));

  await db.delete(poTemplates).where(inArray(poTemplates.name, [`${TAG} Tmpl`]));
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  if (categoryId) await db.delete(clientCategories).where(eq(clientCategories.id, categoryId));
  for (const id of [vendorAId, vendorBId].filter(Boolean)) {
    await db.delete(vendors).where(eq(vendors.id, id));
  }
  if (financeId) await db.delete(users).where(eq(users.id, financeId));
  await pool.end();
});

describe('Purchase Order generation + PO PDF (issue #10)', () => {
  it('refuses to generate POs until the Estimate is approved', async () => {
    const { jobId } = await seedJob({ approved: false, withVendors: true });
    await expect(generatePurchaseOrders(jobId)).rejects.toThrow(/approval/i);
    const pos = await db.select().from(purchaseOrders).where(eq(purchaseOrders.jobId, jobId));
    expect(pos).toHaveLength(0);
  });

  it('requires client acceptance for generation and templates, not just management approval', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true, accepted: false });
    const form = new FormData(); form.set('templateId', crypto.randomUUID()); form.set('vendorId', vendorAId);
    await expect(generatePurchaseOrders(jobId)).rejects.toThrow(/client approval/i);
    await expect(createPoFromTemplate(jobId, form)).rejects.toThrow(/client approval/i);
    expect(await db.select().from(purchaseOrders).where(eq(purchaseOrders.jobId, jobId))).toHaveLength(0);
    await db.update(proposals).set({ status: 'signed', signedAt: new Date() }).where(eq(proposals.jobId, jobId));
    const results = await Promise.allSettled([generatePurchaseOrders(jobId), generatePurchaseOrders(jobId)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.select().from(purchaseOrders).where(eq(purchaseOrders.jobId, jobId))).toHaveLength(2);
  });

  it('blocks pending order edits, approval and forwarding when client acceptance is missing', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(jobId);
    const po = (await db.query.purchaseOrders.findFirst({ where: eq(purchaseOrders.jobId, jobId) }))!;
    await db.update(proposals).set({ status: 'sent', signedAt: null }).where(eq(proposals.jobId, jobId));
    const form = new FormData(); form.set('description', 'Blocked edit');
    await expect(addPoLine(po.id, jobId, form)).rejects.toThrow(/client approval/i);
    await expect(approvePurchaseOrder(po.id, jobId)).rejects.toThrow(/client approval/i);
    await expect(forwardPurchaseOrder(po.id, jobId, form)).rejects.toThrow(/client approval/i);
    await cancelPurchaseOrder(po.id, jobId); // cleanup remains possible
  });

  it('rejects deactivated Finance accounts and closed or non-billable jobs', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true });
    await db.update(users).set({ isActive: false }).where(eq(users.id, financeId));
    await expect(generatePurchaseOrders(jobId)).rejects.toThrow(/Forbidden/);
    await db.update(users).set({ isActive: true }).where(eq(users.id, financeId));
    for (const status of ['cancelled', 'closed', 'paid'] as const) {
      await db.update(jobs).set({ status }).where(eq(jobs.id, jobId));
      await expect(generatePurchaseOrders(jobId)).rejects.toThrow(/closed/);
    }
    await db.update(jobs).set({ status: 'approved', isBillable: false }).where(eq(jobs.id, jobId));
    await expect(generatePurchaseOrders(jobId)).rejects.toThrow(/billable project/);
  });

  it('splits the approved Estimate into one PO per Vendor, keeping source line refs', async () => {
    const seed = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(seed.jobId);

    const pos = await db.query.purchaseOrders.findMany({
      where: eq(purchaseOrders.jobId, seed.jobId),
      with: { lines: true },
    });
    expect(pos).toHaveLength(2); // 2 vendors → 2 POs

    const vendorAPo = pos.find((p) => p.vendorId === vendorAId)!;
    const vendorBPo = pos.find((p) => p.vendorId === vendorBId)!;
    expect(vendorAPo.lines).toHaveLength(1);
    expect(vendorBPo.lines).toHaveLength(1);

    // No labor line ever lands on a PO.
    const allLines = pos.flatMap((p) => p.lines);
    expect(allLines.some((l) => /labor/i.test(l.description))).toBe(false);

    // Each PO line references its source Estimate line.
    expect(vendorAPo.lines[0].sourceLineItemId).toBe(seed.lineAId);
    expect(vendorBPo.lines[0].sourceLineItemId).toBe(seed.lineBId);

    // Wholesale cost is carried over (2 × 500.00).
    expect(Number(vendorAPo.lines[0].wholesaleUnitCost)).toBe(500);
    expect(Number(vendorAPo.lines[0].quantity)).toBe(2);

    // Stage 19 is date-stamped.
    const stamp = await db
      .select()
      .from(stageRecords)
      .where(and(eq(stageRecords.jobId, seed.jobId), eq(stageRecords.stageKey, 'generate_purchase_orders')));
    expect(stamp).toHaveLength(1);
  });

  it('skips Vendors that already have a PO on re-run', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(jobId);
    // Second run: every Vendor already has a PO → rejected, no duplicates.
    await expect(generatePurchaseOrders(jobId)).rejects.toThrow(/already/i);
    const pos = await db.select().from(purchaseOrders).where(eq(purchaseOrders.jobId, jobId));
    expect(pos).toHaveLength(2);
  });

  it('lets Finance edit pending PO lines (add, update, delete)', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(jobId);
    const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.jobId, jobId)).limit(1);

    const addForm = new FormData();
    addForm.set('description', 'Extra cable');
    addForm.set('quantity', '10');
    addForm.set('wholesaleUnitCost', '3.50');
    await addPoLine(po.id, jobId, addForm);

    let lines = await db
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
    const added = lines.find((l) => l.description === 'Extra cable')!;
    expect(added).toBeTruthy();

    const updForm = new FormData();
    updForm.set('description', 'Extra cable XL');
    updForm.set('quantity', '12');
    updForm.set('wholesaleUnitCost', '4.00');
    await updatePoLine(added.id, po.id, jobId, updForm);

    const [reread] = await db
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.id, added.id));
    expect(reread.description).toBe('Extra cable XL');
    expect(Number(reread.quantity)).toBe(12);

    await deletePoLine(added.id, po.id, jobId);
    lines = await db
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
    expect(lines.some((l) => l.id === added.id)).toBe(false);
  });

  it('imports PO lines from a CSV upload', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(jobId);
    const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.jobId, jobId)).limit(1);
    const before = (
      await db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, po.id))
    ).length;

    const csv = 'description,model #,quantity,unit cost\n"HDMI cable, 50ft",HD-50,3,$12.99\nWall mount,WM-1,2,45\n';
    const form = new FormData();
    form.set('file', new File([csv], 'lines.csv', { type: 'text/csv' }));
    await importPoLinesCsv(po.id, jobId, form);

    const lines = await db
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.purchaseOrderId, po.id));
    expect(lines).toHaveLength(before + 2);
    const hdmi = lines.find((l) => l.description === 'HDMI cable, 50ft')!;
    expect(Number(hdmi.quantity)).toBe(3);
    expect(Number(hdmi.wholesaleUnitCost)).toBe(12.99);
  });

  it('saves PO lines as a template and creates a new PO from it', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(jobId);
    const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.jobId, jobId)).limit(1);

    const saveForm = new FormData();
    saveForm.set('name', `${TAG} Tmpl`);
    await savePoAsTemplate(po.id, jobId, saveForm);

    const template = await db.query.poTemplates.findFirst({
      where: eq(poTemplates.name, `${TAG} Tmpl`),
      with: { lines: true },
    });
    expect(template).toBeTruthy();
    expect(template!.lines.length).toBeGreaterThan(0);

    const createForm = new FormData();
    createForm.set('templateId', template!.id);
    createForm.set('vendorId', vendorBId);
    await createPoFromTemplate(jobId, createForm);

    // A new PO for vendor B seeded from the template's lines.
    const vendorBPos = await db.query.purchaseOrders.findMany({
      where: and(eq(purchaseOrders.jobId, jobId), eq(purchaseOrders.vendorId, vendorBId)),
      with: { lines: true },
    });
    // One from generation (lines reference a source Estimate line) + one from
    // the template (no source line). Identify by the absence of source refs.
    expect(vendorBPos.length).toBe(2);
    const fromTemplate = vendorBPos.find((p) =>
      p.lines.every((l) => l.sourceLineItemId === null),
    )!;
    expect(fromTemplate).toBeTruthy();
    expect(fromTemplate.lines).toHaveLength(template!.lines.length);
  });

  it('approves one PO, cancels another, and locks the approved PO from editing', async () => {
    const seed = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(seed.jobId);
    const pos = await db.select().from(purchaseOrders).where(eq(purchaseOrders.jobId, seed.jobId));
    const [poApprove, poCancel] = pos;

    await approvePurchaseOrder(poApprove.id, seed.jobId);
    await cancelPurchaseOrder(poCancel.id, seed.jobId);

    const [approved] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, poApprove.id));
    expect(approved.status).toBe('approved');
    expect(approved.approvedById).toBe(financeId);
    expect(approved.approvedAt).toBeInstanceOf(Date);

    const [cancelled] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, poCancel.id));
    expect(cancelled.status).toBe('cancelled');

    // Approved PO is locked: editing and deleting are refused.
    const form = new FormData();
    form.set('description', 'Should fail');
    await expect(addPoLine(poApprove.id, seed.jobId, form)).rejects.toThrow(/locked|pending/i);
    await expect(deletePurchaseOrder(poApprove.id, seed.jobId)).rejects.toThrow(/locked|pending/i);
  });

  it('serializes approval with simultaneous edits and freezes the approved result', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(jobId);
    const po = await db.query.purchaseOrders.findFirst({ where: eq(purchaseOrders.jobId, jobId), with: { lines: true } });
    const line = po!.lines[0];
    const edit = new FormData();
    edit.set('description', 'Concurrent edit'); edit.set('quantity', '3'); edit.set('wholesaleUnitCost', '12.50');
    const results = await Promise.allSettled([approvePurchaseOrder(po!.id, jobId), updatePoLine(line.id, po!.id, jobId, edit)]);
    expect(results[0].status).toBe('fulfilled');
    const approved = await db.query.purchaseOrders.findFirst({ where: eq(purchaseOrders.id, po!.id), with: { lines: true } });
    expect(approved!.status).toBe('approved');
    const frozen = JSON.stringify(approved!.lines);
    await expect(updatePoLine(line.id, po!.id, jobId, edit)).rejects.toThrow(/locked|pending/i);
    const after = await db.query.purchaseOrders.findFirst({ where: eq(purchaseOrders.id, po!.id), with: { lines: true } });
    expect(JSON.stringify(after!.lines)).toBe(frozen);
    expect(approved!.lines.find(l => l.id === line.id)!.description).toBe(results[1].status === 'fulfilled' ? 'Concurrent edit' : line.description);
  });

  it('forwards an approved PO PDF by email and audits it', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(jobId);
    const vendorAPo = (
      await db
        .select()
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.jobId, jobId), eq(purchaseOrders.vendorId, vendorAId)))
    )[0];

    // Pending PO can't be forwarded.
    await expect(forwardPurchaseOrder(vendorAPo.id, jobId, new FormData())).rejects.toThrow(/approve/i);

    await approvePurchaseOrder(vendorAPo.id, jobId);
    await forwardPurchaseOrder(vendorAPo.id, jobId, new FormData()); // defaults to vendor email

    expect(captured).toHaveLength(1);
    expect(captured[0].to).toBe(vendorAEmail);
    const attachment = captured[0].attachments?.[0];
    expect(attachment?.filename).toBe('purchase-order.pdf');
    expect(attachment!.content.subarray(0, 5).toString('latin1')).toBe('%PDF-');

    const audit = await db.select().from(emailMessages).where(eq(emailMessages.jobId, jobId));
    expect(audit).toHaveLength(1);
    expect(audit[0].toAddress).toBe(vendorAEmail);
  });

  it('forbids a User without the Finance capability from approving a PO', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: true });
    await generatePurchaseOrders(jobId);
    const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.jobId, jobId)).limit(1);

    session.user = { id: financeId, role: 'project_manager', isActive: true, isFinance: false };
    await db.update(users).set({ isFinance: false }).where(eq(users.id, financeId));
    await expect(approvePurchaseOrder(po.id, jobId)).rejects.toThrow(/forbidden/i);

    const [unchanged] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, po.id));
    expect(unchanged.status).toBe('pending');
  });

  it('errors when no material line has a Vendor to order from', async () => {
    const { jobId } = await seedJob({ approved: true, withVendors: false });
    await expect(generatePurchaseOrders(jobId)).rejects.toThrow(/vendor/i);
  });
});
