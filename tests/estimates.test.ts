import { versioned } from './helpers/worksheet';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// The server actions guard on the session and call revalidatePath; stub both so
// we can drive the real action code against the real database (mirrors the
// integration style of tests/jobs.test.ts, but exercising the actions directly).
const identity = vi.hoisted(() => ({ id: '' }));
vi.mock('@/lib/auth', () => ({
  auth: vi.fn(async () => ({ user: { id: identity.id, role: 'admin', isActive: true } })),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import {
  users,
  catalogItems,
  clientCategories,
  clients,
  estimateTemplateLines,
  estimateTemplates,
  jobs,
  lineItems,
  projectTypes,
  vendors,
} from '@/lib/db/schema';
import { eq, inArray } from 'drizzle-orm';
import pool, { db } from '@/lib/db';
import {
  addEstimateLine,
  createEstimate,
  saveLineToCatalog,
  updateEstimateLine,
} from '@/lib/actions/estimates';
import { estimateTotalCents, getEstimateForJob } from '@/lib/estimates/queries';

const TAG = 'Estimate Integration';

let vendorId: string;
let seedCatalogItemId: string;
let projectTypeId: string;
let categoryId: string;
let clientId: string;
let jobId: string;
let templateId: string;
// Catalog items created via "save off-catalog line back to Catalog".
const savedBackCatalogIds: string[] = [];

async function cleanup() {
  if (jobId) await db.delete(jobs).where(eq(jobs.id, jobId)); // cascades estimate + lines
  if (templateId) await db.delete(estimateTemplates).where(eq(estimateTemplates.id, templateId)); // cascades lines
  const catalogIds = [seedCatalogItemId, ...savedBackCatalogIds].filter(Boolean);
  if (catalogIds.length) await db.delete(catalogItems).where(inArray(catalogItems.id, catalogIds));
  if (clientId) await db.delete(clients).where(eq(clients.id, clientId));
  if (categoryId) await db.delete(clientCategories).where(eq(clientCategories.id, categoryId));
  if (projectTypeId) await db.delete(projectTypes).where(eq(projectTypes.id, projectTypeId));
  if (vendorId) await db.delete(vendors).where(eq(vendors.id, vendorId));
  if (identity.id) await db.delete(users).where(eq(users.id, identity.id));
}

beforeAll(async () => {
  await cleanup();
  const [actor] = await db.insert(users).values({ email: 'estimator-worksheet@test.local', name: 'Worksheet test', role: 'admin' }).returning();
  identity.id = actor.id;

  const [vendor] = await db.insert(vendors).values({ name: `${TAG} Vendor` }).returning();
  vendorId = vendor.id;

  const [item] = await db
    .insert(catalogItems)
    .values({
      description: `${TAG} Projector`,
      modelNumber: 'PJ-100',
      defaultWholesaleCost: '500.00',
      defaultVendorId: vendorId,
    })
    .returning();
  seedCatalogItemId = item.id;

  const [projType] = await db.insert(projectTypes).values({ name: `${TAG} Conf Room` }).returning();
  projectTypeId = projType.id;

  const [category] = await db
    .insert(clientCategories)
    .values({ name: `${TAG} Billable`, isBillable: true })
    .returning();
  categoryId = category.id;

  const [client] = await db.insert(clients).values({ name: `${TAG} Client` }).returning();
  clientId = client.id;

  const [job] = await db
    .insert(jobs)
    .values({ clientId, categoryId, projectTypeId })
    .returning();
  jobId = job.id;

  // A template tied to the Job's Project Type, with two material lines.
  const [template] = await db
    .insert(estimateTemplates)
    .values({ name: `${TAG} Template`, projectTypeId })
    .returning();
  templateId = template.id;

  await db.insert(estimateTemplateLines).values([
    {
      templateId,
      catalogItemId: seedCatalogItemId,
      description: `${TAG} Projector`,
      modelNumber: 'PJ-100',
      vendorId,
      quantity: '2',
      wholesaleUnitCost: '500.00',
    },
    {
      templateId,
      description: `${TAG} Mount`,
      quantity: '2',
      wholesaleUnitCost: '50.00',
    },
  ]);
});

afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe('Estimate builder (issue #5)', () => {
  it('creates an Estimate seeded from a matching template and totals the lines', async () => {
    const form = new FormData();
    form.set('templateId', templateId);
    await createEstimate(jobId, form);

    const estimate = await getEstimateForJob(jobId);
    expect(estimate).toBeDefined();
    expect(estimate!.lineItems).toHaveLength(2);
    // 2×500 + 2×50 = 1100.00
    expect(estimateTotalCents(estimate!.lineItems)).toBe(110000);

    // The Job advanced out of intake into estimating.
    const [reloaded] = await db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
    expect(reloaded.status).toBe('estimating');
  });

  it('enforces one Estimate per Job', async () => {
    const form = new FormData();
    await expect(createEstimate(jobId, form)).rejects.toThrow();
  });

  it('recalculates the total when a line cost is edited', async () => {
    const estimate = await getEstimateForJob(jobId);
    const projectorLine = estimate!.lineItems.find((l) => l.modelNumber === 'PJ-100')!;

    const form = new FormData();
    form.set('description', projectorLine.description);
    form.set('modelNumber', 'PJ-100');
    form.set('vendorId', vendorId);
    form.set('quantity', projectorLine.quantity); // 2
    form.set('wholesaleUnitCost', '600.00'); // was 500
    await updateEstimateLine(projectorLine.id, jobId, await versioned(jobId, form));

    const after = await getEstimateForJob(jobId);
    // 2×600 + 2×50 = 1300.00
    expect(estimateTotalCents(after!.lineItems)).toBe(130000);
  });

  it('adds an off-catalog line and includes it in the total', async () => {
    const form = new FormData();
    form.set('description', `${TAG} Custom Bracket`);
    form.set('quantity', '3');
    form.set('wholesaleUnitCost', '20.00');

    const estimate = await getEstimateForJob(jobId);
    await addEstimateLine(estimate!.id, jobId, await versioned(jobId, form));

    const after = await getEstimateForJob(jobId);
    expect(after!.lineItems).toHaveLength(3);
    const bracket = after!.lineItems.find((l) => l.description === `${TAG} Custom Bracket`)!;
    expect(bracket.catalogItemId).toBeNull(); // off-catalog
    // previous 1300 + 3×20 = 1360.00
    expect(estimateTotalCents(after!.lineItems)).toBe(136000);
  });

  it('saves an off-catalog line back to the Catalog and links it', async () => {
    const before = await getEstimateForJob(jobId);
    const bracket = before!.lineItems.find((l) => l.description === `${TAG} Custom Bracket`)!;
    expect(bracket.catalogItemId).toBeNull();

    await saveLineToCatalog(bracket.id, jobId, await versioned(jobId));

    const [reloaded] = await db.select().from(lineItems).where(eq(lineItems.id, bracket.id)).limit(1);
    expect(reloaded.catalogItemId).not.toBeNull();
    savedBackCatalogIds.push(reloaded.catalogItemId!);

    const [created] = await db
      .select()
      .from(catalogItems)
      .where(eq(catalogItems.id, reloaded.catalogItemId!))
      .limit(1);
    expect(created.description).toBe(`${TAG} Custom Bracket`);
    expect(created.defaultWholesaleCost).toBe('20.00');
  });
});
