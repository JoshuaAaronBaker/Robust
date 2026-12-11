import { db } from '@/lib/db';
import { jobs, jobAssignments } from '@/lib/db/schema';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { visibleServiceCondition } from '@/lib/services/access';

/**
 * Assignment-based read access for the Job list (ADR 0006).
 *
 * - Admin / General Manager: management tiers — see every Job.
 * - Every selected VP sees the Jobs routed to them (`jobs.vpId`).
 * - Project Manager: also sees Jobs assigned to them as PM (`jobs.pmId`).
 * - Employee: also sees Jobs they are a Team member on (`job_assignments`).
 *
 * Authority to *act* on a Job still comes from Assignment — this is just the
 * visibility gate that decides which Jobs appear in the list at all.
 */

export type JobListViewer = {
  id: string;
  role: 'admin' | 'general_manager' | 'project_manager' | 'employee';
};

const jobWith = {
  client: true,
  category: true,
  projectType: true,
  productionType: true,
  vp: true,
  pm: true,
  responsibleEmployee: true,
} as const;

export async function listJobsForViewer(viewer: JobListViewer) {
  if (viewer.role === 'admin' || viewer.role === 'general_manager') {
    return db.query.jobs.findMany({ with: jobWith, orderBy: [desc(jobs.createdAt)] });
  }

  if (viewer.role === 'project_manager') {
    return db.query.jobs.findMany({
      with: jobWith,
      where: or(and(eq(jobs.workflow, 'project'), or(eq(jobs.pmId, viewer.id), eq(jobs.vpId, viewer.id), eq(jobs.createdById, viewer.id))), await visibleServiceCondition(viewer)),
      orderBy: [desc(jobs.createdAt)],
    });
  }

  // Employees can also be selected as a Job's VP; authority is per assignment.
  const memberships = await db
    .select({ jobId: jobAssignments.jobId })
    .from(jobAssignments)
    .where(eq(jobAssignments.userId, viewer.id));

  return db.query.jobs.findMany({
    with: jobWith,
    where: or(and(eq(jobs.workflow, 'project'), or(
      eq(jobs.vpId, viewer.id),
      eq(jobs.createdById, viewer.id), eq(jobs.responsibleEmployeeId, viewer.id),
      memberships.length > 0 ? inArray(jobs.id, memberships.map((m) => m.jobId)) : undefined,
    )), await visibleServiceCondition(viewer)),
    orderBy: [desc(jobs.createdAt)],
  });
}

export type JobListItem = Awaited<ReturnType<typeof listJobsForViewer>>[number];
