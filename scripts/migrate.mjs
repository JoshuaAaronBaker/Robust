import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 });
const connection = await pool.connect();
try {
  await connection.query('SELECT pg_advisory_lock(76421001)');
  await migrate(drizzle(connection), { migrationsFolder: './drizzle' });
  console.log('Additive migrations applied.');
} finally {
  await connection.query('SELECT pg_advisory_unlock(76421001)');
  connection.release(); await pool.end();
}
