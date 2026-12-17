import { drizzle } from 'drizzle-orm/node-postgres';
import { drizzle as drizzleDataApi } from 'drizzle-orm/aws-data-api/pg';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { createDataApiClient } from '@/lib/aws/data-api';
import * as schema from './schema';

// Retained for local tests/tools only; AWS application queries use the Data API.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10, statement_timeout: 30000,
  connectionTimeoutMillis: 20000, idleTimeoutMillis: 30000,
});

export const db: PgDatabase<PgQueryResultHKT, typeof schema> = process.env.DB_DRIVER === 'data-api'
  ? drizzleDataApi(createDataApiClient(), {
      database: process.env.AWS_DATABASE_NAME!,
      resourceArn: process.env.AWS_DATABASE_ARN!,
      secretArn: process.env.AWS_DATABASE_SECRET_ARN!, schema,
    })
  : drizzle(pool, { schema });
export default pool;
