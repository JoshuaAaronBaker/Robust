import { db } from '@/lib/db';
import { estimates, jobs } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
/** Simulate the version rendered into the current worksheet form. */
export async function versioned(jobId: string, form = new FormData()) {
  const row = await db.query.estimates.findFirst({ where: eq(estimates.jobId, jobId) });
  form.set('expectedVersion', row?.updatedAt.toISOString() ?? '');
  return form;
}

export async function jobVersioned(jobId: string, form = new FormData()) {
  const row = await db.query.jobs.findFirst({ where: eq(jobs.id, jobId) });
  form.set('expectedVersion', row?.updatedAt.toISOString() ?? '');
  return form;
}
