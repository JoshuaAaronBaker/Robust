'use server';
import { assertProject } from '@/lib/jobs/project-guard';

import { db } from '@/lib/db';
import {
  catalogItems,
  estimateTemplateLines,
  estimates,
  proposals,
  jobs,
  lineItems,
} from '@/lib/db/schema';
import { eq, max } from 'drizzle-orm';
import { withEditableEstimate, type ApprovalTx } from '@/lib/approvals/guards';
import { requireJobAccess } from '@/lib/access/jobs';
import { revalidatePath } from 'next/cache';

/**
 * The Estimate builder (workflow stage 6 "Develop Estimate Worksheet"). A PM or
 * Admin builds one Estimate per Job from material lines only — no labor, no
 * client prices (those live on the Proposal, ADR 0001). Lines are picked from
 * the Catalog (auto-filled) or typed inline, and an off-Catalog line can be
 * saved back to the Catalog.
 *
 * The Estimate is the single source of material line items; everything
 * downstream (Proposal, POs, Merchandise) derives from it. Totals are never
 * stored — they're summed from the lines at read time.
 */

async function requireEstimator(jobId: string) {
  return (await requireJobAccess(jobId, 'edit')).user;
}

function field(formData: FormData, key: string): string | null {
  const value = (formData.get(key) as string | null)?.trim();
  return value ? value : null;
}

function money(formData: FormData, key: string): string | null {
  const raw = field(formData, key);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${key} must be a non-negative number`);
  return n.toFixed(2);
}

function quantity(formData: FormData): string {
  const raw = field(formData, 'quantity');
  if (!raw) return '1';
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error('Quantity must be a positive number');
  return String(n);
}

function path(jobId: string) {
  return `/jobs/${jobId}/estimate`;
}

/** Next free position within an Estimate, so new lines append in order. */
async function nextPosition(estimateId: string, tx: ApprovalTx): Promise<number> {
  const [{ value } = { value: null }] = await tx
    .select({ value: max(lineItems.position) })
    .from(lineItems)
    .where(eq(lineItems.estimateId, estimateId));
  return (value ?? -1) + 1;
}

/* ------------------------------------------------------------------ */
/* Create — one per Job, optionally seeded from a Template             */
/* ------------------------------------------------------------------ */

export async function createEstimate(jobId: string, formData: FormData) {
  await requireEstimator(jobId);

  await db.transaction(async (tx) => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    if (!job) throw new Error('Job not found');
    assertProject(job);
    if (job.preparationStatus) throw new Error('The worksheet is created during Admin assignment');
    if (!['intake','estimating'].includes(job.status)) throw new Error('This job is not open for worksheet creation');
    if (job.vpId && !job.pmId) throw new Error('The responsible VP must select a PM before worksheet preparation');

    // The unique constraint on estimates.jobId is the real guard; this read
    // just turns a violation into a clean message.
    const existing = await tx.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
    if (existing) throw new Error('This Job already has an Estimate');

    const [estimate] = await tx.insert(estimates).values({ jobId }).returning();
    await tx.insert(proposals).values({ jobId }).onConflictDoNothing();

    const templateId = field(formData, 'templateId');
    if (templateId) {
      const seedLines = await tx
        .select()
        .from(estimateTemplateLines)
        .where(eq(estimateTemplateLines.templateId, templateId));

      if (seedLines.length > 0) {
        await tx.insert(lineItems).values(
          seedLines.map((line, i) => ({
            estimateId: estimate.id,
            kind: 'material' as const,
            description: line.description,
            modelNumber: line.modelNumber,
            vendorId: line.vendorId,
            catalogItemId: line.catalogItemId,
            quantity: line.quantity,
            wholesaleUnitCost: line.wholesaleUnitCost,
            position: i,
          })),
        );
      }
    }

    // Advance the Job out of intake the first time an Estimate is started.
    await tx.update(jobs).set({ status: 'estimating', updatedAt: new Date() }).where(eq(jobs.id, jobId));
  });

  revalidatePath(path(jobId));
}

/* ------------------------------------------------------------------ */
/* Lines                                                               */
/* ------------------------------------------------------------------ */

/**
 * Add a material line, either picked from the Catalog (copying its description,
 * model #, cost, and default Vendor) or typed inline. A picked line keeps its
 * `catalogItemId` link so it isn't offered back to the Catalog.
 */
export async function addEstimateLine(estimateId: string, jobId: string, formData: FormData) {
  await requireEstimator(jobId);
  await withEditableEstimate(jobId, { estimateId, expectedVersion: String(formData.get('expectedVersion') ?? '') }, async tx => {

  const position = await nextPosition(estimateId, tx);
  const catalogItemId = field(formData, 'catalogItemId');

  if (catalogItemId) {
    const [item] = await tx.select().from(catalogItems).where(eq(catalogItems.id, catalogItemId)).limit(1);
    if (!item) throw new Error('Catalog item not found');

    await tx.insert(lineItems).values({
      estimateId,
      kind: 'material',
      catalogItemId: item.id,
      description: item.description,
      modelNumber: item.modelNumber,
      vendorId: item.defaultVendorId,
      wholesaleUnitCost: item.defaultWholesaleCost,
      quantity: quantity(formData),
      position,
    });
  } else {
    const description = field(formData, 'description');
    if (!description) throw new Error('Pick a Catalog item or enter a description');

    await tx.insert(lineItems).values({
      estimateId,
      kind: 'material',
      description,
      modelNumber: field(formData, 'modelNumber'),
      vendorId: field(formData, 'vendorId'),
      wholesaleUnitCost: money(formData, 'wholesaleUnitCost'),
      quantity: quantity(formData),
      position,
    });
  }

  });
  revalidatePath(`/jobs/${jobId}`, 'layout');
}

export async function updateEstimateLine(lineId: string, jobId: string, formData: FormData) {
  await requireEstimator(jobId);
  await withEditableEstimate(jobId, { lineId, expectedVersion: String(formData.get('expectedVersion') ?? '') }, async tx => {
  const description = field(formData, 'description');
  if (!description) throw new Error('Description is required');

  await tx
    .update(lineItems)
    .set({
      description,
      modelNumber: field(formData, 'modelNumber'),
      vendorId: field(formData, 'vendorId'),
      wholesaleUnitCost: money(formData, 'wholesaleUnitCost'),
      quantity: quantity(formData),
      clientUnitPrice: money(formData, 'clientUnitPrice'),
    })
    .where(eq(lineItems.id, lineId));

  });
  revalidatePath(`/jobs/${jobId}`, 'layout');
}

export async function deleteEstimateLine(lineId: string, jobId: string, formData: FormData) {
  await requireEstimator(jobId);
  await withEditableEstimate(jobId, { lineId, expectedVersion: String(formData.get('expectedVersion') ?? '') }, async tx => {
  await tx.delete(lineItems).where(eq(lineItems.id, lineId));
  });
  revalidatePath(`/jobs/${jobId}`, 'layout');
}

/**
 * Save an off-Catalog line back to the Catalog (ADR 0001): create a Catalog
 * item from the line's fields and link the line to it. A line already tied to a
 * Catalog item is left untouched.
 */
export async function saveLineToCatalog(lineId: string, jobId: string, formData: FormData) {
  await requireEstimator(jobId);

  await withEditableEstimate(jobId, { lineId, expectedVersion: String(formData.get('expectedVersion') ?? '') }, async (tx) => {
    const [line] = await tx.select().from(lineItems).where(eq(lineItems.id, lineId)).limit(1);
    if (!line) throw new Error('Line not found');
    if (line.catalogItemId) return; // already on the Catalog

    const [item] = await tx
      .insert(catalogItems)
      .values({
        description: line.description,
        modelNumber: line.modelNumber,
        defaultWholesaleCost: line.wholesaleUnitCost,
        defaultVendorId: line.vendorId,
      })
      .returning();

    await tx.update(lineItems).set({ catalogItemId: item.id }).where(eq(lineItems.id, lineId));
  });

  revalidatePath(path(jobId));
}
