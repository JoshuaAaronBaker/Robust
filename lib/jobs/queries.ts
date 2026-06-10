import { db } from '@/lib/db';
import { jobs, jobAssignments } from '@/lib/db/schema';
import { desc, eq, inArray } from 'drizzle-orm';

/**
 * Assignment-based read access for the Job list (ADR 0006).
 *
 * - Admin / General Manager: management tiers — see every Job.
 * - Project Manager: only Jobs they are assigned to as PM (`jobs.pmId`).
 * - Employee: only Jobs they are a Team member on (`job_assignments`). Team
 *   assignment lands in a later slice, so today this is correctly empty.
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
} as const;

export async function listJobsForViewer(viewer: JobListViewer) {
  if (viewer.role === 'admin' || viewer.role === 'general_manager') {
    return db.query.jobs.findMany({ with: jobWith, orderBy: [desc(jobs.createdAt)] });
  }

  if (viewer.role === 'project_manager') {
    return db.query.jobs.findMany({
      with: jobWith,
      where: eq(jobs.pmId, viewer.id),
      orderBy: [desc(jobs.createdAt)],
    });
  }

  // Employee: scoped to Team membership. No team assignment exists yet, so the
  // list is empty — the correct state until that slice ships.
  const memberships = await db
    .select({ jobId: jobAssignments.jobId })
    .from(jobAssignments)
    .where(eq(jobAssignments.userId, viewer.id));

  if (memberships.length === 0) return [];

  return db.query.jobs.findMany({
    with: jobWith,
    where: inArray(
      jobs.id,
      memberships.map((m) => m.jobId),
    ),
    orderBy: [desc(jobs.createdAt)],
  });
}

export type JobListItem = Awaited<ReturnType<typeof listJobsForViewer>>[number];
