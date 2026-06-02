import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Drizzle instance with the full schema for the relational query API.
export const db = drizzle(pool, { schema });

// The raw pg Pool remains available (e.g. for the /api/health check).
export default pool;
