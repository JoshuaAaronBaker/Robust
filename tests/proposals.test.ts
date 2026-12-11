import { versioned } from './helpers/worksheet';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// The server actions guard on the session and call revalidatePath; stub both so
// we drive the real action code against the real database (mirrors estimates.test.ts).
const identity = vi.hoisted(() => ({ id: '' }));
vi.mock('@/lib/auth', () => ({
  auth: vi.fn(async () => ({ user: { id: identity.id, role: 'admin', isActive: true } })),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import {
  users,
  clientCategories,
  clients,
  estimates,
  jobs,
  lineItems,
  vendors,
} from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import {
  addLaborLine,
  createProposal,
  deleteLaborLine,
  setDiscount,
  setLineClientPrice,
  updateLaborLine,
} from '@/lib/actions/proposals';
import {
  getProposalForJob,
  laborLines,
  markupPercent,
  materialLines,
  proposalTotals,
} from '@/lib/proposals/queries';
import { renderProposalPdf } from '@/lib/proposals/proposal-pdf';

const TAG = 'Proposal Integration';

let vendorId: string;
let categoryId: string;
let clientId: string;
let jobId: string;
let bareJobId: string; // a Job with no Estimate, to test the gate
let estimateId: string;
let projectorLineId: string;

async function cleanup() {
  for (const id of [jobId, bareJobId].filter(Boolean)) {
    await db.delete(jobs).where(eq(jobs.id, id)); // cascades estimate, proposal, lines
  }
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  if (categoryId) await db.delete(clientCategories).where(eq(clientCategories.id, categoryId));
  if (vendorId) await db.delete(vendors).where(eq(vendors.id, vendorId));
  if (identity.id) await db.delete(users).where(eq(users.id, identity.id));
}

beforeAll(async () => {
  await cleanup();
  const [actor] = await db.insert(users).values({ email: 'proposal-worksheet@test.local', name: 'Worksheet test', role: 'admin' }).returning();
  identity.id = actor.id;

  const [vendor] = await db.insert(vendors).values({ name: `${TAG} Vendor` }).returning();
  vendorId = vendor.id;

  const [category] = await db
    .insert(clientCategories)
    .values({ name: `${TAG} Billable`, isBillable: true })
    .returning();
  categoryId = category.id;

  // Flagged returning so the discount prompt path is exercised.
  const [client] = await db
    .insert(clients)
    .values({ name: `${TAG} Client`, isReturning: true })
    .returning();
  clientId = client.id;

  const [job] = await db.insert(jobs).values({ clientId, categoryId }).returning();
  jobId = job.id;

  const [bareJob] = await db.insert(jobs).values({ clientId, categoryId }).returning();
  bareJobId = bareJob.id;

  // The Estimate + its material lines (the Proposal's material lines, ADR 0001).
  const [estimate] = await db.insert(estimates).values({ jobId }).returning();
  estimateId = estimate.id;

  const [projector] = await db
    .insert(lineItems)
    .values({
      estimateId,
      kind: 'material',
      description: `${TAG} Projector`,
      modelNumber: 'PJ-100',
      vendorId,
      quantity: '2',
      wholesaleUnitCost: '500.00',
      position: 0,
    })
    .returning();
  projectorLineId = projector.id;

  await db.insert(lineItems).values({
    estimateId,
    kind: 'material',
    description: `${TAG} Mount`,
    quantity: '4',
    wholesaleUnitCost: '50.00',
    position: 1,
  });
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe('Proposal builder (issue #6)', () => {
  it('refuses to start a Proposal before the Estimate exists', async () => {
    await expect(createProposal(bareJobId)).rejects.toThrow();
  });

  it('creates one Proposal per Job from the Estimate and enforces uniqueness', async () => {
    await createProposal(jobId);

    const proposal = await getProposalForJob(jobId);
    expect(proposal).toBeDefined();
    // Seeded (shared) material lines are visible on the Proposal.
    expect(materialLines(proposal!.lineItems)).toHaveLength(2);
    expect(laborLines(proposal!.lineItems)).toHaveLength(0);

    await expect(createProposal(jobId)).rejects.toThrow();
  });

  it('sets client price per material line and derives the markup %', async () => {
    const priceForm = new FormData();
    priceForm.set('clientUnitPrice', '750.00'); // wholesale 500 → 50% markup
    await setLineClientPrice(projectorLineId, jobId, await versioned(jobId, priceForm));

    const proposal = await getProposalForJob(jobId);
    const projector = materialLines(proposal!.lineItems).find((l) => l.id === projectorLineId)!;
    expect(Number(projector.clientUnitPrice)).toBe(750); // numeric column, format-tolerant
    expect(markupPercent(projector)).toBeCloseTo(50);

    // Price the second material line too: 4 × 80 = 320.
    const mount = materialLines(proposal!.lineItems).find((l) => l.modelNumber === null)!;
    const mountForm = new FormData();
    mountForm.set('clientUnitPrice', '80.00');
    await setLineClientPrice(mount.id, jobId, await versioned(jobId, mountForm));
  });

  it('adds, edits, and removes Labor lines (Proposal-only, no wholesale)', async () => {
    const addForm = new FormData();
    addForm.set('description', `${TAG} Install`);
    addForm.set('quantity', '4');
    addForm.set('clientUnitPrice', '100.00');
    await addLaborLine(estimateId, jobId, await versioned(jobId, addForm));

    let proposal = await getProposalForJob(jobId);
    const labor = laborLines(proposal!.lineItems);
    expect(labor).toHaveLength(1);
    expect(labor[0].wholesaleUnitCost).toBeNull();

    // Edit the rate up to 125.
    const editForm = new FormData();
    editForm.set('description', `${TAG} Install`);
    editForm.set('quantity', '4');
    editForm.set('clientUnitPrice', '125.00');
    await updateLaborLine(labor[0].id, jobId, await versioned(jobId, editForm));

    proposal = await getProposalForJob(jobId);
    expect(Number(laborLines(proposal!.lineItems)[0].clientUnitPrice)).toBe(125);

    // Add a throwaway line and delete it.
    const tempForm = new FormData();
    tempForm.set('description', `${TAG} Temp`);
    tempForm.set('clientUnitPrice', '10.00');
    await addLaborLine(estimateId, jobId, await versioned(jobId, tempForm));
    proposal = await getProposalForJob(jobId);
    const temp = laborLines(proposal!.lineItems).find((l) => l.description === `${TAG} Temp`)!;
    await deleteLaborLine(temp.id, jobId, await versioned(jobId));

    proposal = await getProposalForJob(jobId);
    expect(laborLines(proposal!.lineItems)).toHaveLength(1);
  });

  it('computes totals: materials + labor − discount = grand total', async () => {
    // Materials: 2×750 + 4×80 = 1820. Labor: 4×125 = 500. Subtotal = 2320.
    let proposal = await getProposalForJob(jobId);
    let totals = proposalTotals(proposal!.lineItems, proposal!);
    expect(totals.materialsCents).toBe(182000);
    expect(totals.laborCents).toBe(50000);
    expect(totals.discountCents).toBe(0);
    expect(totals.grandTotalCents).toBe(232000);

    // 10% discount → 232.00 off → 2088.00.
    const pctForm = new FormData();
    pctForm.set('discountType', 'percent');
    pctForm.set('discountValue', '10');
    await setDiscount(jobId, await versioned(jobId, pctForm));
    proposal = await getProposalForJob(jobId);
    totals = proposalTotals(proposal!.lineItems, proposal!);
    expect(totals.discountCents).toBe(23200);
    expect(totals.grandTotalCents).toBe(208800);

    // Switch to a fixed $300 discount → 2020.00.
    const amtForm = new FormData();
    amtForm.set('discountType', 'amount');
    amtForm.set('discountValue', '300');
    await setDiscount(jobId, await versioned(jobId, amtForm));
    proposal = await getProposalForJob(jobId);
    totals = proposalTotals(proposal!.lineItems, proposal!);
    expect(totals.discountCents).toBe(30000);
    expect(totals.grandTotalCents).toBe(202000);
  });

  it('generates a branded Proposal PDF from the stored data', async () => {
    const proposal = await getProposalForJob(jobId);
    const pdf = await renderProposalPdf(proposal!);
    expect(pdf.length).toBeGreaterThan(1000);
    // PDF magic bytes.
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });
});
