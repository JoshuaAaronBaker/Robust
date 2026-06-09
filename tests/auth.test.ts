import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { users } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { hash, compare } from 'bcryptjs';

// Integration tests against the real database.
// Requires DATABASE_URL to be set (via .env.local).

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool);

const TEST_EMAIL = 'test-auth-integration@robust.test';
let testUserId: string;

beforeAll(async () => {
  // Clean up any leftover test user.
  await db.delete(users).where(eq(users.email, TEST_EMAIL));

  const passwordHash = await hash('test-password', 12);
  const [created] = await db
    .insert(users)
    .values({
      email: TEST_EMAIL,
      name: 'Test User',
      passwordHash,
      role: 'employee',
    })
    .returning({ id: users.id });
  testUserId = created.id;
});

afterAll(async () => {
  await db.delete(users).where(eq(users.email, TEST_EMAIL));
  await pool.end();
});

describe('Auth foundation', () => {
  it('health endpoint responds OK', async () => {
    const res = await fetch('http://localhost:3000/api/health');
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.status).toBe('ok');
  });

  it('password hash validates correctly', async () => {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, TEST_EMAIL))
      .limit(1);
    expect(user).toBeDefined();
    expect(await compare('test-password', user.passwordHash!)).toBe(true);
    expect(await compare('wrong-password', user.passwordHash!)).toBe(false);
  });

  it('inactive user is not retrievable as active', async () => {
    await db.update(users).set({ isActive: false }).where(eq(users.id, testUserId));
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, testUserId))
      .limit(1);
    expect(user.isActive).toBe(false);

    // Reactivate.
    await db.update(users).set({ isActive: true }).where(eq(users.id, testUserId));
  });

  it('admin user exists with correct role', async () => {
    const [admin] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'admin@robust.local'))
      .limit(1);
    expect(admin).toBeDefined();
    expect(admin.role).toBe('admin');
    expect(admin.isActive).toBe(true);
  });
});
