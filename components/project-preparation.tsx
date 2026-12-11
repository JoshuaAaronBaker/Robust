import { ChoiceField } from '@/components/choice-field';
import Link from 'next/link';
import { db } from '@/lib/db';
import { assessmentItems, jobs, users } from '@/lib/db/schema';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { assignIntakeTeam, saveAssessmentItem, startWorksheetDraft } from '@/lib/actions/preparation';
import { JobActionForm } from './job-action-form';
import { serviceInputClass as input } from '@/lib/services/constants';

export async function IntakeAssignment({ job }: { job: typeof jobs.$inferSelect }) {
  const staff = await db.select({ id: users.id, name: users.name, email: users.email, role: users.role }).from(users).where(and(eq(users.isActive, true), inArray(users.role, ['employee', 'project_manager']))).orderBy(asc(users.name));
  return <section className="mb-6 rounded-lg border bg-card p-5" id="admin-assignment"><h2 className="mb-3 text-lg font-semibold">Admin assignment</h2>
    <JobActionForm key={job.updatedAt.toISOString()} action={assignIntakeTeam.bind(null, job.id)} submitLabel="Assign PM and employee" pendingLabel="Assigning…">
      <input type="hidden" name="jobVersion" value={job.updatedAt.toISOString()} />
      <div className="grid gap-4 sm:grid-cols-2">{([['pmId', 'Project Manager', 'project_manager', job.pmId], ['employeeId', 'Assessment employee', 'employee', job.responsibleEmployeeId]] as const).map(([name, label, role, selected]) => <div key={name} className="grid gap-2 text-sm">{label}<ChoiceField label={label} required name={name} defaultValue={selected ?? ''} className={input}><option value="">Select…</option>{staff.filter(p => p.role === role).map(p => <option key={p.id} value={p.id}>{p.name ?? p.email}</option>)}</ChoiceField></div>)}</div>
      {job.preparationStatus !== 'admin_intake' && <label className="grid gap-2 text-sm">Reason for reassignment<textarea name="reason" required maxLength={4000} className={input} /></label>}
      <p className="text-sm text-muted-foreground">The employee assesses the site and drafts the worksheet. The PM checks scope and pricing before management review. This does not authorize installation.</p>
    </JobActionForm>
  </section>;
}

export async function AssessmentChecklist({ job, employee }: { job: typeof jobs.$inferSelect; employee: boolean }) {
  const items = await db.select().from(assessmentItems).where(eq(assessmentItems.jobId, job.id)).orderBy(asc(assessmentItems.position));
  const editable = employee && ['intake', 'estimating'].includes(job.status) && ['assessment', 'employee_draft'].includes(job.preparationStatus!);
  return <section className="grid gap-5"><div><h2 className="text-xl font-semibold">Employee site assessment</h2><p className="mt-2 text-sm text-muted-foreground">Provisional checklist — use these items as guidance. Unchecked items do not block the worksheet. Record findings or references to photos and drawings in the notes.</p></div>
    {items.map(item => <article key={item.id} className="rounded-lg border bg-card p-4">{editable ? <JobActionForm action={saveAssessmentItem.bind(null, job.id)} submitLabel="Save checklist item" pendingLabel="Saving…"><input type="hidden" name="jobVersion" value={job.updatedAt.toISOString()} /><input type="hidden" name="itemId" value={item.id} /><label className="flex gap-2 font-medium"><input name="completed" type="checkbox" defaultChecked={item.completed} />{item.label}</label><label className="grid gap-2 text-sm">Findings / notes<textarea name="notes" defaultValue={item.notes ?? ''} maxLength={4000} className={input} /></label></JobActionForm> : <><h3 className="font-medium">{item.completed ? '✓' : '○'} {item.label}</h3><p className="mt-2 whitespace-pre-wrap text-sm">{item.notes || 'No findings recorded.'}</p></>}</article>)}
    {employee && job.preparationStatus === 'assessment' && job.status === 'intake' && <JobActionForm action={startWorksheetDraft.bind(null, job.id)} submitLabel="Assessment reviewed — start worksheet" pendingLabel="Starting…"><input type="hidden" name="jobVersion" value={job.updatedAt.toISOString()} /></JobActionForm>}
    {job.preparationStatus !== 'admin_intake' && <Link className="underline" href={`/jobs/${job.id}/estimate`}>Open worksheet</Link>}
  </section>;
}
