'use server';

import { db } from '@/lib/db';
import { catalogItems, estimateTemplateLines, estimateTemplates } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

/**
 * Admin-only management of Estimate Templates (CONTEXT.md, ADR 0001): reusable
 * starter line sets, each optionally tied to a Project Category and/or Production
 * Type, used to seed a new Estimate so common job types aren't rebuilt from
 * scratch. A template's lines mirror Estimate material lines — description,
 * model #, Vendor, quantity, wholesale unit cost — and may reference a Catalog
 * item.
 *
 * Templates are a pure convenience layer: seeding an Estimate copies the lines
 * into `line_items` with no lasting FK, so templates can be edited or hard
 * deleted without touching historical Jobs.
 */

const LIST_PATH = '/admin/config/estimate-templates';

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') {
    throw new Error('Forbidden');
  }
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

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

export async function createEstimateTemplate(formData: FormData) {
  await requireAdmin();
  const name = field(formData, 'name');
  if (!name) throw new Error('Name is required');

  const [created] = await db
    .insert(estimateTemplates)
    .values({
      name,
      projectTypeId: field(formData, 'projectTypeId'),
      productionTypeId: field(formData, 'productionTypeId'),
    })
    .returning();

  revalidatePath(LIST_PATH);
  redirect(`${LIST_PATH}/${created.id}`);
}

export async function updateEstimateTemplate(id: string, formData: FormData) {
  await requireAdmin();
  const name = field(formData, 'name');
  if (!name) throw new Error('Name is required');

  await db
    .update(estimateTemplates)
    .set({
      name,
      projectTypeId: field(formData, 'projectTypeId'),
      productionTypeId: field(formData, 'productionTypeId'),
    })
    .where(eq(estimateTemplates.id, id));

  revalidatePath(`${LIST_PATH}/${id}`);
  revalidatePath(LIST_PATH);
}

export async function deleteEstimateTemplate(id: string) {
  await requireAdmin();
  // Lines cascade; no historical FK points at a template (see file header).
  await db.delete(estimateTemplates).where(eq(estimateTemplates.id, id));
  revalidatePath(LIST_PATH);
  redirect(LIST_PATH);
}

/* ------------------------------------------------------------------ */
/* Template lines                                                      */
/* ------------------------------------------------------------------ */

/**
 * Add a line, either picked from the Catalog (copying its description, model #,
 * cost, and default Vendor) or typed inline. A picked line keeps its
 * `catalogItemId` link.
 */
export async function addTemplateLine(templateId: string, formData: FormData) {
  await requireAdmin();

  const catalogItemId = field(formData, 'catalogItemId');
  if (catalogItemId) {
    const [item] = await db
      .select()
      .from(catalogItems)
      .where(eq(catalogItems.id, catalogItemId))
      .limit(1);
    if (!item) throw new Error('Catalog item not found');

    await db.insert(estimateTemplateLines).values({
      templateId,
      catalogItemId: item.id,
      description: item.description,
      modelNumber: item.modelNumber,
      vendorId: item.defaultVendorId,
      wholesaleUnitCost: item.defaultWholesaleCost,
      quantity: quantity(formData),
    });
  } else {
    const description = field(formData, 'description');
    if (!description) throw new Error('Pick a Catalog item or enter a description');

    await db.insert(estimateTemplateLines).values({
      templateId,
      description,
      modelNumber: field(formData, 'modelNumber'),
      vendorId: field(formData, 'vendorId'),
      wholesaleUnitCost: money(formData, 'wholesaleUnitCost'),
      quantity: quantity(formData),
    });
  }

  revalidatePath(`${LIST_PATH}/${templateId}`);
}

export async function updateTemplateLine(id: string, templateId: string, formData: FormData) {
  await requireAdmin();
  const description = field(formData, 'description');
  if (!description) throw new Error('Description is required');

  await db
    .update(estimateTemplateLines)
    .set({
      description,
      modelNumber: field(formData, 'modelNumber'),
      vendorId: field(formData, 'vendorId'),
      wholesaleUnitCost: money(formData, 'wholesaleUnitCost'),
      quantity: quantity(formData),
    })
    .where(eq(estimateTemplateLines.id, id));

  revalidatePath(`${LIST_PATH}/${templateId}`);
}

export async function deleteTemplateLine(id: string, templateId: string) {
  await requireAdmin();
  await db.delete(estimateTemplateLines).where(eq(estimateTemplateLines.id, id));
  revalidatePath(`${LIST_PATH}/${templateId}`);
}
