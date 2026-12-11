import { ActionPanel } from '@/components/action-panel';
import { ChoiceField } from '@/components/choice-field';
import { jobIsBillable } from '@/lib/jobs/preparation';
import { IntakeAssignment } from '@/components/project-preparation';
import { preparationStep } from '@/lib/jobs/preparation';

import Link from 'next/link';
import { requireJobAccess } from '@/lib/access/jobs';
import { ProjectWork } from '@/components/project-work';
import { projectNextAction } from '@/lib/jobs/workflow';
import { saveBlocker } from '@/lib/actions/job-workflow';
import { nonBillableReasonLabel, nonBillableServiceDetails } from '@/lib/jobs/non-billable';
import { db } from '@/lib/db';
import { jobs, productionTypes, projectTypes, users } from '@/lib/db/schema';
import { and, asc, eq, or } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { assignProjectManager, updateJobTypes } from '@/lib/actions/jobs';
import { JobActionForm } from '@/components/job-action-form';
import { FormField } from '@/components/ui/form-field';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { listJobsForViewer } from '@/lib/jobs/queries';
import { jobStatusLabel } from '@/lib/jobs/status';

/**
 * The Job hub Overview tab (issue #20/#21) — a workflow phase progress bar with
 * the current stage + next-action CTA, then the Job's key facts (intake contact,
 * assignment, classification).
 */
export default async function JobOverviewPage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  await requireJobAccess(params.id);
  const session = await auth();
  if (!session?.user?.isActive) redirect('/login');
  const viewer = session.user;
  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, category: true, projectType: true, productionType: true, vp: true, pm: true, approver: true, proposal: true },
  });
  if (!job) notFound();
  if (job.workflow === 'service') redirect(`/jobs/${job.id}/service`);
  const relatedServices = (await listJobsForViewer(viewer)).filter(j => j.workflow === 'service' && j.originalProjectId === job.id);
  const service = nonBillableServiceDetails(job.nonBillableReason);

  const person = (u: { name: string | null; email: string } | null) => u?.name ?? u?.email ?? '—';
  const waitingForPm = !job.preparationStatus && job.status === 'intake' && !job.pmId;
  const canSelectPm = waitingForPm && job.vpId === viewer.id;
  const canAssess = viewer.role === 'admin' || (viewer.role === 'project_manager' && job.pmId === viewer.id);
  const prep = preparationStep(job);
  const next = !prep && job.status === 'intake' && job.pmId ? { label: 'Prepare worksheet', section: '/estimate' } : projectNextAction(job.status, job.proposal?.status, prep);
  const canAct = prep === 'admin_intake' ? viewer.role === 'admin' : prep === 'assessment' || prep === 'employee_draft' ? job.responsibleEmployeeId === viewer.id : prep === 'pm_review' ? canAssess : waitingForPm ? canSelectPm : job.status === 'pending_approval' ? viewer.isApprover && job.approverId === viewer.id : ['ready_to_invoice','invoiced'].includes(job.status) ? ['admin','general_manager'].includes(viewer.role) : ['closed','paid','cancelled'].includes(job.status) || canAssess;
  const canSetTypes = canAssess && ['intake', 'estimating'].includes(job.status);
  const [pmOptions, projectOptions, productionOptions] = await Promise.all([
    canSelectPm ? db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.isActive, true), eq(users.role, 'project_manager'))).orderBy(asc(users.name)) : [],
    canSetTypes ? db.select().from(projectTypes).where(or(eq(projectTypes.isActive, true), job.projectTypeId ? eq(projectTypes.id, job.projectTypeId) : undefined)).orderBy(asc(projectTypes.name)) : [],
    canSetTypes ? db.select().from(productionTypes).where(or(eq(productionTypes.isActive, true), job.productionTypeId ? eq(productionTypes.id, job.productionTypeId) : undefined)).orderBy(asc(productionTypes.name)) : [],
  ]);
  const selectClass = 'h-10 w-full rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-8">
      <section className="mb-6 rounded-2xl border border-primary/20 bg-card p-6 shadow-sm"><h2 className="text-xl font-semibold">Next action: {next.label}</h2><p className="my-2 text-sm">Responsible: {prep === 'admin_intake' ? 'Admin' : prep === 'assessment' || prep === 'employee_draft' ? 'Assigned assessment employee' : waitingForPm ? person(job.vp) : job.status === 'pending_approval' ? person(job.approver) : ['ready_to_invoice','invoiced'].includes(job.status) ? 'Admin / General Manager' : person(job.pm)}</p><>{canAct ? <Link className="workspace-primary" href={`/jobs/${job.id}${next.section}`}>Open next step</Link> : <p className="text-sm text-muted-foreground">Waiting for the responsible person to take this step.</p>}</>{job.blockerNote && <p className="mt-3 text-destructive">Blocked: {job.blockerNote}</p>}</section>
      {job.preparationStatus && viewer.role === 'admin' && ['intake', 'estimating'].includes(job.status) && (job.preparationStatus === 'admin_intake' ? <IntakeAssignment job={job} /> : <ActionPanel title="Change assignment" className="mb-4"><IntakeAssignment job={job} /></ActionPanel>)}
      {job.preparationStatus && job.preparationStatus !== 'admin_intake' && <section className="mb-6 rounded border bg-card p-4"><Link className="mr-5 underline" href={`/jobs/${job.id}/assessment`}>Employee assessment</Link><Link className="underline" href={`/jobs/${job.id}/estimate`}>Worksheet</Link></section>}
      <div id="work"><ProjectWork job={job} canManage={canAssess} /></div>
      {relatedServices.length > 0 && <section className="mb-6 rounded-lg border bg-card p-5"><h2 className="mb-3 font-semibold">Related service tickets</h2><ul className="grid gap-2">{relatedServices.map(ticket => <li key={ticket.id}><Link className="text-sm underline" href={`/jobs/${ticket.id}/service`}>{ticket.notes?.slice(0, 100) || ticket.id.slice(0, 8)} · {jobStatusLabel(ticket.serviceStatus!)}</Link></li>)}</ul></section>}
      {waitingForPm && (
        <Card id="pm-selection" className="mb-6 border-brand/40">
          <CardHeader><CardTitle className="text-base">{canSelectPm ? 'Select the Project Manager' : 'Awaiting PM selection'}</CardTitle></CardHeader>
          <CardContent className="grid gap-4">
            <p className="text-sm text-muted-foreground">{job.vp ? `${person(job.vp)} is responsible for selecting the PM. The PM will then assess the request and prepare the worksheet.` : 'A responsible VP needs to be set before PM selection.'}</p>
            {canSelectPm && (
              <JobActionForm action={assignProjectManager.bind(null, job.id)} submitLabel="Assign PM" pendingLabel="Assigning PM…" disabled={pmOptions.length === 0}>
                <FormField label="Project Manager" htmlFor="pmId" required>
                  <ChoiceField label="Project Manager" id="pmId" name="pmId" required defaultValue="" className={selectClass}>
                    <option value="" disabled>Select a Project Manager…</option>
                    {pmOptions.map((user) => <option key={user.id} value={user.id}>{user.name ?? user.email}</option>)}
                  </ChoiceField>
                </FormField>
                {pmOptions.length === 0 && <p className="text-sm text-muted-foreground">An Admin needs to add an active Project Manager before you can assign this job.</p>}
              </JobActionForm>
            )}
          </CardContent>
        </Card>
      )}
      {!job.preparationStatus && !waitingForPm && job.pmId && canAssess && ['intake', 'estimating'].includes(job.status) && (
        <Card className="mb-6 border-brand/40">
          <CardHeader><CardTitle className="text-base">Assess the request &amp; prepare the worksheet</CardTitle></CardHeader>
          <CardContent className="grid gap-4">
            <p className="text-sm text-muted-foreground">{person(job.pm)} is the selected PM. Identify the Project Category below, then build the estimate worksheet.</p>
            <Button asChild className="justify-self-start"><Link href={`/jobs/${job.id}/estimate`}>Open worksheet</Link></Button>
          </CardContent>
        </Card>
      )}
      {canAssess && !['closed', 'paid', 'cancelled'].includes(job.status) && <ActionPanel title={job.blockerNote ? "Update blocker" : "Report a blocker"} className="mb-4">
        <JobActionForm action={saveBlocker.bind(null, job.id)} submitLabel="Update blocker" pendingLabel="Saving…"><input type="hidden" name="expectedVersion" value={job.updatedAt.toISOString()} />
          <label className="grid gap-2 text-sm">What is preventing progress?
            <textarea name="blockerNote" defaultValue={job.blockerNote ?? ''} maxLength={1000} rows={2} placeholder="e.g. Waiting for replacement equipment" className="rounded border p-3" />
          </label>
          <p className="text-xs text-muted-foreground">Leave blank to clear the blocker. Blocked jobs show red in the progress tracker.</p>
        </JobActionForm>
      </ActionPanel>}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Client &amp; contact</CardTitle>
          </CardHeader>
          <CardContent>
            <Facts
              rows={[
                ['Client', job.client?.name ?? '—'],
                ['Contact', job.contactName ?? '—'],
                ['Department', job.contactDepartment ?? '—'],
                ['Email', job.contactEmail ?? '—'],
                ['Phone', job.contactPhone ?? '—'],
              ]}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Assignment &amp; classification</CardTitle>
          </CardHeader>
          <CardContent>
            <Facts
              rows={[
                ['Client Category', job.category?.name ?? '—'],
                ...(!jobIsBillable(job) ? [...(service ? [['Service category', service.category], ['Service', service.service]] : [['Non-billable reason', nonBillableReasonLabel(job.nonBillableReason)]]), ['Previous job / contract', job.serviceReference ?? '—']] as [string, string][] : []),
                ['Project Category', job.projectType?.name ?? '—'],
                ['Production Type', job.productionType?.name ?? '—'],
                ...(!job.preparationStatus ? [['VP', person(job.vp)]] as [string, string][] : []),
                ['Project Manager', person(job.pm)],
                ['Approver', person(job.approver)],
                ['Created', job.createdAt.toLocaleDateString()],
              ]}
            />
          </CardContent>
        </Card>

        {job.notes && (
          <Card className="md:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Notes</CardTitle>
            </CardHeader>
            <CardContent className="whitespace-pre-wrap text-sm text-muted-foreground">
              {job.notes}
            </CardContent>
          </Card>
        )}
        {canSetTypes && (
          <ActionPanel title="Edit project category" className="md:col-span-2">
              <JobActionForm action={updateJobTypes.bind(null, job.id)} submitLabel="Save assessment details" pendingLabel="Saving…" disabled={projectOptions.length === 0}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Project Category" htmlFor="projectTypeId" required hint="Identify the technical category during assessment.">
                    <ChoiceField label="Project Category" id="projectTypeId" name="projectTypeId" required defaultValue={job.projectTypeId ?? ''} className={selectClass}>
                      <option value="" disabled>Select a Project Category…</option>
                      {projectOptions.map((type) => <option key={type.id} value={type.id}>{type.name}{type.isActive ? '' : ' (inactive)'}</option>)}
                    </ChoiceField>
                  </FormField>
                  <FormField label="Production Type" htmlFor="productionTypeId" hint="Optional event or production category.">
                    <ChoiceField label="Production Type" id="productionTypeId" name="productionTypeId" defaultValue={job.productionTypeId ?? ''} className={selectClass}>
                      <option value="">None</option>
                      {productionOptions.map((type) => <option key={type.id} value={type.id}>{type.name}{type.isActive ? '' : ' (inactive)'}</option>)}
                    </ChoiceField>
                  </FormField>
                </div>
                {projectOptions.length === 0 && <p className="text-sm text-muted-foreground">An Admin needs to add an active Project Category before assessment details can be saved.</p>}
              </JobActionForm>
          </ActionPanel>
        )}
      </div>
    </main>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right font-medium sm:text-left">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
