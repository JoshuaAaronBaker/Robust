import { and, eq, inArray, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import { jobs, jobAssignments } from '@/lib/db/schema';
import type { JobListViewer } from '@/lib/jobs/queries';

export type ServiceJob = typeof jobs.$inferSelect;
export type ServiceTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function managesService(job: ServiceJob, viewer: JobListViewer) {
  return viewer.role === 'admin' || (viewer.role === 'project_manager' && job.coverageReviewerId === viewer.id);
}

export async function serviceAccess(job: ServiceJob, viewer: JobListViewer, tx: ServiceTx | typeof db = db) {
  const membership = await tx.query.jobAssignments.findFirst({ where: and(eq(jobAssignments.jobId, job.id), eq(jobAssignments.userId, viewer.id)) });
  const manager = managesService(job, viewer);
  const responsible = job.responsibleEmployeeId === viewer.id;
  return {
    manager, responsible,
    view: manager || responsible || viewer.role === 'general_manager' || job.createdById === viewer.id || !!membership,
    contribute: manager || responsible || !!membership,
  };
}

// Shared with list/detail/search so a service assignment never grants parent-project access.
export async function visibleServiceCondition(viewer: JobListViewer) {
  if (viewer.role === 'admin' || viewer.role === 'general_manager') return eq(jobs.workflow, 'service');
  const memberships = await db.select({ jobId: jobAssignments.jobId }).from(jobAssignments).where(eq(jobAssignments.userId, viewer.id));
  return and(eq(jobs.workflow, 'service'), or(
    eq(jobs.createdById, viewer.id), eq(jobs.responsibleEmployeeId, viewer.id),
    viewer.role === 'project_manager' ? eq(jobs.coverageReviewerId, viewer.id) : undefined,
    memberships.length ? inArray(jobs.id, memberships.map(m => m.jobId)) : undefined,
  ));
}
