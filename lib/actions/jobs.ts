'use server';

import { db } from '@/lib/db';
import { clients, jobs } from '@/lib/db/schema';
import { ilike } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

/**
 * Job intake (workflow stage 1 "Incoming Job"). An Admin or PM creates the Job
 * — the single ticket aggregate (ADR 0014) — capturing the intake contact, the
 * Client Category (which forks billable vs non-billable per ADR 0005), the
 * required Project Type, the optional Production Type, and the responsible VP
 * and assigned PM (real Users, ADR 0006).
 *
 * The Job's billability is *derived* from its Client Category (no flag is
 * duplicated onto the Job); setting `categoryId` is what drives the fork.
 */

async function requireJobCreator() {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || (role !== 'admin' && role !== 'project_manager')) {
    throw new Error('Forbidden');
  }
  return session.user;
}

function field(formData: FormData, key: string): string | null {
  const value = (formData.get(key) as string | null)?.trim();
  return value ? value : null;
}

/**
 * Resolve the Job's Client: an existing one if picked, otherwise find-or-create
 * by name (case-insensitive) so intake stays self-contained until a dedicated
 * client-management slice exists. A freshly created Client defaults to the
 * Category chosen at intake (CONTEXT.md: Category defaults from the Client).
 */
async function resolveClientId(formData: FormData, categoryId: string): Promise<string> {
  const picked = field(formData, 'clientId');
  if (picked) return picked;

  const name = field(formData, 'newClientName');
  if (!name) throw new Error('Select a Client or enter a new Client name');

  const [existing] = await db.select().from(clients).where(ilike(clients.name, name)).limit(1);
  if (existing) return existing.id;

  const [created] = await db
    .insert(clients)
    .values({ name, defaultCategoryId: categoryId })
    .returning();
  return created.id;
}

export async function createJob(formData: FormData) {
  await requireJobCreator();

  const categoryId = field(formData, 'categoryId');
  if (!categoryId) throw new Error('Client Category is required');

  const projectTypeId = field(formData, 'projectTypeId');
  if (!projectTypeId) throw new Error('Project Type is required');

  const clientId = await resolveClientId(formData, categoryId);

  await db.insert(jobs).values({
    clientId,
    categoryId,
    projectTypeId,
    productionTypeId: field(formData, 'productionTypeId'),
    contactName: field(formData, 'contactName'),
    contactDepartment: field(formData, 'contactDepartment'),
    contactPhone: field(formData, 'contactPhone'),
    contactEmail: field(formData, 'contactEmail'),
    notes: field(formData, 'notes'),
    vpId: field(formData, 'vpId'),
    pmId: field(formData, 'pmId'),
    // status defaults to 'intake'
  });

  revalidatePath('/jobs');
  redirect('/jobs');
}
