import { config } from 'dotenv';
config({ path: '.env.local' });

import { hash } from 'bcryptjs';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { users } from '../lib/db/schema';
import { eq } from 'drizzle-orm';

const email = process.argv[2] ?? 'admin@robust.local';
const password = process.argv[3] ?? 'changeme';

if (process.env.DEPLOYMENT_ENV === 'pilot' || process.env.AUTH_MODE === 'entra') throw new Error('Demo/password seeding is disabled for the pilot');
const seedTarget = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/');
if (!['localhost', '127.0.0.1', '::1'].includes(seedTarget.hostname) || !seedTarget.pathname.slice(1)) throw new Error('Demo/password seeds only run against a local development database');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool);

async function main() {
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing.length) {
    console.log(`User ${email} already exists — skipping.`);
    return;
  }
  const passwordHash = await hash(password, 12);
  await db.insert(users).values({
    email,
    name: 'Admin',
    passwordHash,
    role: 'admin',
    isApprover: true,
    isFinance: true,
  });
  console.log(`Created admin user: ${email}`);
}

main().finally(() => pool.end());
