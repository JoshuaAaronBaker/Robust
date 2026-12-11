import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { estimateApprovals, estimates, jobs, jobAssignments, users } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { serviceAccess } from '@/lib/services/access';

export type JobPermission = 'view' | 'edit' | 'finance' | 'billing' | 'pricing';
export async function requireActiveUser() {
  const user = (await auth())?.user;
  if (!user?.id || !user.isActive) throw new Error('Forbidden');
  const current = await db.query.users.findFirst({ where: and(eq(users.id, user.id), eq(users.isActive, true)) });
  if (!current) throw new Error('Forbidden');
  return { ...user, role: current.role, isApprover: current.isApprover, isFinance: current.isFinance };
}

/** The same policy protects deep links, downloads and server actions. */
export async function requireJobAccess(jobId: string, permission: JobPermission = 'view') {
  const user = await requireActiveUser();
  const job = await db.query.jobs.findFirst({ where: eq(jobs.id, jobId), with: { category: true } });
  if (!job) throw new Error('Job not found');
  if (job.workflow === 'service') {
    if (permission !== 'view' || !(await serviceAccess(job, user)).view) throw new Error('Forbidden');
    return { user, job };
  }
  const owner = user.role === 'admin' || (user.role === 'project_manager' && job.pmId === user.id);
  if (permission === 'pricing' && !owner && user.role !== 'general_manager' && !user.isFinance) {
    const reviewer = user.isApprover ? await db.select({ id: estimates.id }).from(estimates).innerJoin(estimateApprovals, eq(estimateApprovals.estimateId, estimates.id)).where(and(eq(estimates.jobId, jobId), eq(estimateApprovals.reviewerId, user.id))).limit(1) : [];
    if (!reviewer.length) throw new Error('Forbidden');
  }
  if (permission === 'edit' && !owner) throw new Error('Forbidden');
  if (permission === 'finance' && !user.isFinance) throw new Error('Forbidden');
  if (permission === 'billing' && !['admin', 'general_manager'].includes(user.role)) throw new Error('Forbidden');
  if (permission === 'view' && !owner && user.role !== 'general_manager' && !user.isFinance && job.vpId !== user.id && job.createdById !== user.id && job.responsibleEmployeeId !== user.id) {
    const member = await db.query.jobAssignments.findFirst({ where: and(eq(jobAssignments.jobId, jobId), eq(jobAssignments.userId, user.id)) });
    const review = user.isApprover ? await db.select({ id: estimates.id }).from(estimates)
      .innerJoin(estimateApprovals, eq(estimateApprovals.estimateId, estimates.id))
      .where(and(eq(estimates.jobId, jobId), eq(estimateApprovals.reviewerId, user.id))).limit(1) : [];
    if (!member && !review.length) throw new Error('Forbidden');
  }
  return { user, job };
}
