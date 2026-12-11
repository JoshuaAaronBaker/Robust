import { requireJobAccess } from '@/lib/access/jobs';
import { db } from '@/lib/db';
import { jobs } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';

export function assertProject(job: { workflow?: string }) {
  if (job.workflow === 'service') throw new Error('Use the service-ticket workflow for this job');
}

export async function requireProjectJob(jobId: string) {
  const job = await db.query.jobs.findFirst({ where: eq(jobs.id, jobId), columns: { workflow: true } });
  if (!job) throw new Error('Job not found');
  assertProject(job);
}

export async function redirectServiceTicket(jobId: string) {
  await requireJobAccess(jobId);
  const job = await db.query.jobs.findFirst({ where: eq(jobs.id, jobId), columns: { workflow: true } });
  if (job?.workflow === 'service') redirect(`/jobs/${jobId}/service`);
}
