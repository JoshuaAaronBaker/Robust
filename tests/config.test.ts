import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { clientCategories, stageOptions } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { CONFIGURABLE_STAGES } from '@/lib/workflow/stages';

// Integration tests against the real database.
// Requires DATABASE_URL to be set (via .env.local).

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool);

const TEST_CATEGORY = 'Test Category — Config Integration';
const TEST_STAGE_KEY = CONFIGURABLE_STAGES[0].stageKey;

afterAll(async () => {
  await db.delete(clientCategories).where(eq(clientCategories.name, TEST_CATEGORY));
  await db.delete(stageOptions).where(eq(stageOptions.stageKey, TEST_STAGE_KEY));
  await pool.end();
});

beforeAll(async () => {
  await db.delete(clientCategories).where(eq(clientCategories.name, TEST_CATEGORY));
});

describe('Admin configuration — Client Categories', () => {
  it('creates a category, toggles its billable flag, and persists', async () => {
    const [created] = await db
      .insert(clientCategories)
      .values({ name: TEST_CATEGORY, isBillable: true })
      .returning();
    expect(created.isBillable).toBe(true);
    expect(created.isActive).toBe(true);

    // Toggle billable off.
    await db
      .update(clientCategories)
      .set({ isBillable: false })
      .where(eq(clientCategories.id, created.id));

    const [reloaded] = await db
      .select()
      .from(clientCategories)
      .where(eq(clientCategories.id, created.id))
      .limit(1);
    expect(reloaded.isBillable).toBe(false);
  });

  it('soft-deletes via isActive so historical Jobs keep their reference', async () => {
    const [created] = await db
      .insert(clientCategories)
      .values({ name: TEST_CATEGORY, isBillable: false })
      .returning();

    await db
      .update(clientCategories)
      .set({ isActive: false })
      .where(eq(clientCategories.id, created.id));

    const [reloaded] = await db
      .select()
      .from(clientCategories)
      .where(eq(clientCategories.id, created.id))
      .limit(1);
    // Row still exists (no hard delete); just flagged inactive.
    expect(reloaded).toBeDefined();
    expect(reloaded.isActive).toBe(false);
  });
});

describe('Admin configuration — Stage Options', () => {
  it('only exposes configurable, code-defined stages', () => {
    expect(CONFIGURABLE_STAGES.length).toBeGreaterThan(0);
    expect(CONFIGURABLE_STAGES.every((s) => s.dropdown === 'config')).toBe(true);
  });

  it('appends options with increasing positions for a stage key', async () => {
    const [first] = await db
      .insert(stageOptions)
      .values({ stageKey: TEST_STAGE_KEY, label: 'First', position: 0 })
      .returning();
    const [second] = await db
      .insert(stageOptions)
      .values({ stageKey: TEST_STAGE_KEY, label: 'Second', position: 1 })
      .returning();

    expect(second.position).toBeGreaterThan(first.position);
  });
});
