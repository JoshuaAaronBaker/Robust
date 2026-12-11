'use server';

import { db } from '@/lib/db';
import { catalogItems, vendors } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';

/**
 * Admin-only management of the two material lookups the Estimate builder draws
 * from (ADR 0001, CONTEXT.md):
 *
 * - **Vendors** — suppliers materials are bought from; a Catalog item and any
 *   Estimate line can name one. POs are later split by Vendor.
 * - **Catalog** — the maintained list of materials Robust installs, each with a
 *   description, model number, default wholesale cost, and default Vendor.
 *
 * Catalog items are soft-deleted via `isActive` so historical Estimate lines
 * keep their `catalogItemId` reference; nothing here issues a hard DELETE.
 */

const VENDORS_PATH = '/admin/config/vendors';
const CATALOG_PATH = '/admin/config/catalog';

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

function requiredName(formData: FormData): string {
  const name = field(formData, 'name');
  if (!name) throw new Error('Name is required');
  return name;
}

/** Validate a money field and return it as a numeric string (or null if blank). */
function money(formData: FormData, key: string): string | null {
  const raw = field(formData, key);
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${key} must be a non-negative number`);
  return n.toFixed(2);
}

/* ------------------------------------------------------------------ */
/* Vendors                                                             */
/* ------------------------------------------------------------------ */

export async function createVendor(formData: FormData) {
  await requireAdmin();
  await db.insert(vendors).values({
    name: requiredName(formData),
    email: field(formData, 'email'),
    phone: field(formData, 'phone'),
  });
  revalidatePath(VENDORS_PATH);
}

export async function updateVendor(id: string, formData: FormData) {
  await requireAdmin();
  await db
    .update(vendors)
    .set({
      name: requiredName(formData),
      email: field(formData, 'email'),
      phone: field(formData, 'phone'),
    })
    .where(eq(vendors.id, id));
  revalidatePath(VENDORS_PATH);
}

/* ------------------------------------------------------------------ */
/* Catalog items                                                       */
/* ------------------------------------------------------------------ */

export async function createCatalogItem(formData: FormData) {
  await requireAdmin();
  await db.insert(catalogItems).values({
    description: requiredDescription(formData),
    modelNumber: field(formData, 'modelNumber'),
    defaultWholesaleCost: money(formData, 'defaultWholesaleCost'),
    defaultVendorId: field(formData, 'defaultVendorId'),
  });
  revalidatePath(CATALOG_PATH);
}

export async function updateCatalogItem(id: string, formData: FormData) {
  await requireAdmin();
  await db
    .update(catalogItems)
    .set({
      description: requiredDescription(formData),
      modelNumber: field(formData, 'modelNumber'),
      defaultWholesaleCost: money(formData, 'defaultWholesaleCost'),
      defaultVendorId: field(formData, 'defaultVendorId'),
    })
    .where(eq(catalogItems.id, id));
  revalidatePath(CATALOG_PATH);
}

export async function setCatalogItemActive(id: string, isActive: boolean) {
  await requireAdmin();
  await db.update(catalogItems).set({ isActive }).where(eq(catalogItems.id, id));
  revalidatePath(CATALOG_PATH);
}

function requiredDescription(formData: FormData): string {
  const description = field(formData, 'description');
  if (!description) throw new Error('Description is required');
  return description;
}
