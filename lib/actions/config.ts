'use server';

import { db } from '@/lib/db';
import {
  clientCategories,
  jobs,
  projectTypes,
  productionTypes,
  stageOptions,
} from '@/lib/db/schema';
import { eq, max } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { isConfigurableStageKey } from '@/lib/workflow/stages';

/**
 * Admin-only CRUD for the lookup data the rest of the app depends on
 * (ADR 0002/0005/0013): Client Categories, Project Categories, Production Types,
 * and per-stage dropdown option values.
 *
 * Every list is soft-deleted via `isActive` so historical Jobs keep their
 * references; nothing here ever issues a hard DELETE.
 */

const CONFIG_PATH = '/admin/config';

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') {
    throw new Error('Forbidden');
  }
}

function requiredName(formData: FormData): string {
  const name = (formData.get('name') as string | null)?.trim();
  if (!name) throw new Error('Name is required');
  return name;
}

/* ------------------------------------------------------------------ */
/* Client Categories — drive the billable/non-billable fork (ADR 0005) */
/* ------------------------------------------------------------------ */

export async function createClientCategory(formData: FormData) {
  await requireAdmin();
  await db.insert(clientCategories).values({
    name: requiredName(formData),
    isBillable: formData.get('isBillable') === 'on',
  });
  revalidatePath(`${CONFIG_PATH}/client-categories`);
}

export async function updateClientCategory(id: string, formData: FormData) {
  await requireAdmin();
  await db.transaction(async tx => {
    const [category] = await tx.select().from(clientCategories).where(eq(clientCategories.id, id)).for('update');
    if (!category) throw new Error('Category not found');
    const billable = formData.get('isBillable') === 'on';
    if (billable !== category.isBillable && await tx.query.jobs.findFirst({ where: eq(jobs.categoryId, id) })) {
      throw new Error('This category is used by existing jobs. Create a new category to change billability.');
    }
    await tx.update(clientCategories).set({ name: requiredName(formData), isBillable: billable }).where(eq(clientCategories.id, id));
  });
  revalidatePath(`${CONFIG_PATH}/client-categories`);
}

export async function setClientCategoryActive(id: string, isActive: boolean) {
  await requireAdmin();
  await db.update(clientCategories).set({ isActive }).where(eq(clientCategories.id, id));
  revalidatePath(`${CONFIG_PATH}/client-categories`);
}

/* ------------------------------------------------------------------ */
/* Project Categories — the technical axis                                  */
/* ------------------------------------------------------------------ */

export async function createProjectType(formData: FormData) {
  await requireAdmin();
  await db.insert(projectTypes).values({ name: requiredName(formData) });
  revalidatePath(`${CONFIG_PATH}/project-types`);
}

export async function updateProjectType(id: string, formData: FormData) {
  await requireAdmin();
  await db.update(projectTypes).set({ name: requiredName(formData) }).where(eq(projectTypes.id, id));
  revalidatePath(`${CONFIG_PATH}/project-types`);
}

export async function setProjectTypeActive(id: string, isActive: boolean) {
  await requireAdmin();
  await db.update(projectTypes).set({ isActive }).where(eq(projectTypes.id, id));
  revalidatePath(`${CONFIG_PATH}/project-types`);
}

/* ------------------------------------------------------------------ */
/* Production Types — the optional event axis                          */
/* ------------------------------------------------------------------ */

export async function createProductionType(formData: FormData) {
  await requireAdmin();
  await db.insert(productionTypes).values({ name: requiredName(formData) });
  revalidatePath(`${CONFIG_PATH}/production-types`);
}

export async function updateProductionType(id: string, formData: FormData) {
  await requireAdmin();
  await db.update(productionTypes).set({ name: requiredName(formData) }).where(eq(productionTypes.id, id));
  revalidatePath(`${CONFIG_PATH}/production-types`);
}

export async function setProductionTypeActive(id: string, isActive: boolean) {
  await requireAdmin();
  await db.update(productionTypes).set({ isActive }).where(eq(productionTypes.id, id));
  revalidatePath(`${CONFIG_PATH}/production-types`);
}

/* ------------------------------------------------------------------ */
/* Stage Options — per-stage dropdown values (ADR 0002)                */
/* ------------------------------------------------------------------ */

function requiredStageKey(formData: FormData): string {
  const stageKey = (formData.get('stageKey') as string | null)?.trim();
  if (!stageKey || !isConfigurableStageKey(stageKey)) {
    throw new Error('Unknown or non-configurable stage');
  }
  return stageKey;
}

export async function createStageOption(formData: FormData) {
  await requireAdmin();
  const stageKey = requiredStageKey(formData);
  const label = (formData.get('label') as string | null)?.trim();
  if (!label) throw new Error('Label is required');

  // Append to the end of this stage's list.
  const [{ value: maxPosition } = { value: null }] = await db
    .select({ value: max(stageOptions.position) })
    .from(stageOptions)
    .where(eq(stageOptions.stageKey, stageKey));

  await db.insert(stageOptions).values({
    stageKey,
    label,
    position: (maxPosition ?? -1) + 1,
  });
  revalidatePath(`${CONFIG_PATH}/stage-options`);
}

export async function updateStageOption(id: string, formData: FormData) {
  await requireAdmin();
  const label = (formData.get('label') as string | null)?.trim();
  if (!label) throw new Error('Label is required');
  await db.update(stageOptions).set({ label }).where(eq(stageOptions.id, id));
  revalidatePath(`${CONFIG_PATH}/stage-options`);
}

export async function setStageOptionActive(id: string, isActive: boolean) {
  await requireAdmin();
  await db.update(stageOptions).set({ isActive }).where(eq(stageOptions.id, id));
  revalidatePath(`${CONFIG_PATH}/stage-options`);
}

/**
 * Move an option one slot up or down within its stage by swapping `position`
 * with the adjacent sibling. Operates on all options (active or not) so the
 * ordering stays stable regardless of activation state.
 */
export async function moveStageOption(id: string, direction: 'up' | 'down') {
  await requireAdmin();

  const [option] = await db.select().from(stageOptions).where(eq(stageOptions.id, id)).limit(1);
  if (!option) return;

  const siblings = await db
    .select()
    .from(stageOptions)
    .where(eq(stageOptions.stageKey, option.stageKey))
    .orderBy(stageOptions.position);

  const index = siblings.findIndex((s) => s.id === id);
  const swapIndex = direction === 'up' ? index - 1 : index + 1;
  if (swapIndex < 0 || swapIndex >= siblings.length) return; // already at the edge

  const neighbor = siblings[swapIndex];

  await db.transaction(async (tx) => {
    await tx.update(stageOptions).set({ position: neighbor.position }).where(eq(stageOptions.id, option.id));
    await tx.update(stageOptions).set({ position: option.position }).where(eq(stageOptions.id, neighbor.id));
  });
  revalidatePath(`${CONFIG_PATH}/stage-options`);
}
