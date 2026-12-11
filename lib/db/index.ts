import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  statement_timeout: 30000,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000,
});

// Drizzle instance with the full schema for the relational query API.
export const db = drizzle(pool, { schema });

// The raw pg Pool remains available (e.g. for the /api/health check).
export default pool;
