import { and, eq } from 'drizzle-orm';
import { cipAllowances, notifications, serviceActivity, serviceLabor, users } from '@/lib/db/schema';
import type { ServiceJob, ServiceTx } from './access';
import { cipUsage, containsDate } from './cip';

/** Caller holds the job lock. The watermark and notifications commit with usage. */
export async function notifyCipUsage(tx: ServiceTx, job: ServiceJob, actorId: string) {
  const periods = await tx.select().from(cipAllowances).where(eq(cipAllowances.jobId, job.id));
  const work = await tx.select().from(serviceLabor).where(eq(serviceLabor.jobId, job.id));
  const admins = await tx.select({ id: users.id }).from(users).where(and(eq(users.role, 'admin'), eq(users.isActive, true)));
  const reviewer = job.coverageReviewerId ? await tx.query.users.findFirst({ where: and(eq(users.id, job.coverageReviewerId), eq(users.role, 'project_manager'), eq(users.isActive, true)) }) : null;
  const recipients = [...new Set([...admins.map(u => u.id), ...(reviewer ? [reviewer.id] : [])])];
  async function notify(message: string, event: string) {
    if (recipients.length) await tx.insert(notifications).values(recipients.map(userId => ({ userId, jobId: job.id, message })));
    await tx.insert(serviceActivity).values({ jobId: job.id, actorId, event, description: message });
  }
  for (const period of periods) {
    const usage = cipUsage(period, work);
    if (usage.level <= period.notifiedLevel) continue;
    const message = usage.excess > 0 ? `CIP allowance exceeded by ${usage.excess.toFixed(2)} hours` : usage.remaining === 0 ? 'CIP hours allowance reached' : `CIP hours running low: ${usage.remaining.toFixed(2)} hours remain`;
    await notify(`${message} (${period.startsOn} – ${period.endsOn}). No client charges are generated.`, 'cip_allowance_alert');
    await tx.update(cipAllowances).set({ notifiedLevel: usage.level }).where(eq(cipAllowances.id, period.id));
  }
  if (work.some(entry => !periods.some(period => containsDate(period, entry.workDate)))) {
    const prior = await tx.query.serviceActivity.findFirst({ where: and(eq(serviceActivity.jobId, job.id), eq(serviceActivity.event, 'cip_unallocated_alert')) });
    if (!prior) await notify('CIP work has dates outside configured allowance periods. Actual hours are preserved; an administrator must review the allowance dates.', 'cip_unallocated_alert');
  }
}
