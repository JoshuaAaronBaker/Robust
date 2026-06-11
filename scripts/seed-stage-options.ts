import { config } from 'dotenv';
config({ path: '.env.local' });

import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { and, eq } from 'drizzle-orm';
import { stageOptions } from '../lib/db/schema';
import { CLIENT_RESPONSE_OPTIONS, RECORD_CLIENT_RESPONSE_STAGE } from '../lib/workflow/client-response';

/**
 * Seed the canonical stage-16 "Record Client Response" options (ADR 0004).
 * Idempotent: skips any label that already exists for the stage. The
 * "Accepted/signed" option carries fixed domain meaning (it signs the Proposal),
 * so admins should keep that label intact — see lib/workflow/client-response.ts.
 */

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool);

async function main() {
  const existing = await db
    .select({ label: stageOptions.label })
    .from(stageOptions)
    .where(eq(stageOptions.stageKey, RECORD_CLIENT_RESPONSE_STAGE));
  const have = new Set(existing.map((o) => o.label));

  let position = existing.length;
  for (const label of CLIENT_RESPONSE_OPTIONS) {
    if (have.has(label)) {
      console.log(`Stage-16 option "${label}" already exists — skipping.`);
      continue;
    }
    await db.insert(stageOptions).values({
      stageKey: RECORD_CLIENT_RESPONSE_STAGE,
      label,
      position: position++,
    });
    console.log(`Seeded stage-16 option: "${label}"`);
  }
}

main().finally(() => pool.end());
