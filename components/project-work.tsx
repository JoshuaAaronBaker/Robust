import { ActionPanel } from '@/components/action-panel';
import { db } from '@/lib/db';
import { jobs, users, jobAssignments, jobActivity } from '@/lib/db/schema';
import { and, eq, desc, inArray } from 'drizzle-orm';
import { JobActionForm } from './job-action-form';
import { updateProjectWork } from '@/lib/actions/project-work';

export async function ProjectWork({ job, canManage }: { job: typeof jobs.$inferSelect; canManage: boolean }) {
  const history = await db.select({ activity: jobActivity, actorName: users.name, actorEmail: users.email }).from(jobActivity).leftJoin(users, eq(users.id, jobActivity.actorId)).where(and(eq(jobActivity.jobId, job.id), canManage ? undefined : inArray(jobActivity.event, ['intake_assigned', 'assessment_updated', 'draft_started', 'draft_returned', 'draft_submitted', 'worksheet_updated', 'assign', 'schedule', 'complete', 'cancel', 'blocker_updated', 'work_authorized']))).orderBy(desc(jobActivity.createdAt));
  const team = await db.select().from(jobAssignments).where(eq(jobAssignments.jobId, job.id));
  const people = canManage ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.isActive, true)) : [];
  const version = <input type="hidden" name="version" value={job.updatedAt.toISOString()} />;
  const open = !['closed','paid','cancelled'].includes(job.status);
  return <section className="my-6 grid gap-4 rounded-2xl border bg-card p-5">
    <h2 className="font-semibold">Work &amp; history</h2>
    <p className="text-sm">Installation: {job.scheduledAt?.toISOString().slice(0,10) ?? 'Not scheduled'} · {job.workCompletedAt ? 'Work completed' : 'Work not yet completed'}</p>
    {canManage && open && <>
      <ActionPanel title={<>Assign team</>}><JobActionForm action={updateProjectWork.bind(null,job.id)} submitLabel="Save team" pendingLabel="Saving…">{version}<input type="hidden" name="action" value="assign" /><div className="grid gap-2 mt-3">{people.map(p=><label key={p.id}><input type="checkbox" name="team" value={p.id} defaultChecked={team.some(t=>t.userId===p.id)} /> {p.name ?? p.email}</label>)}</div></JobActionForm></ActionPanel>
      {job.status === 'in_progress' && <><ActionPanel title="Schedule installation"><JobActionForm action={updateProjectWork.bind(null,job.id)} submitLabel="Schedule installation" pendingLabel="Saving…">{version}<input type="hidden" name="action" value="schedule" /><label className="grid gap-2">Installation date<input type="date" name="date" required defaultValue={job.scheduledAt?.toISOString().slice(0,10)} className="rounded border p-2" /></label></JobActionForm></ActionPanel>
      <ActionPanel title="Complete work"><JobActionForm action={updateProjectWork.bind(null,job.id)} submitLabel="Complete work" pendingLabel="Completing…">{version}<input type="hidden" name="action" value="complete" /><label className="grid gap-2">Completion summary<textarea name="note" required maxLength={2000} className="rounded border p-2" /></label></JobActionForm></ActionPanel></>}
      <ActionPanel title={<>Cancel job</>}><JobActionForm action={updateProjectWork.bind(null,job.id)} submitLabel="Cancel job" pendingLabel="Cancelling…">{version}<input type="hidden" name="action" value="cancel" /><label>Reason<textarea name="note" required maxLength={2000} className="block rounded border p-2" /></label></JobActionForm></ActionPanel>
    </>}
    <ActionPanel title={<>Activity ({history.length})</>}><ol className="mt-4 space-y-3 text-sm">{history.map(({activity:event,actorName,actorEmail})=><li key={event.id}><time>{event.createdAt.toLocaleString()}</time> · {actorName ?? actorEmail ?? 'Staff'} · {event.event.replaceAll('_',' ')}<p>{['worksheet_updated','client_po_updated'].includes(event.event) ? 'Changes saved; previous values retained in the audit record.' : event.detail}</p></li>)}</ol></ActionPanel>
  </section>;
}
