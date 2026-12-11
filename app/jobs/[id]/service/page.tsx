import { ChoiceField } from '@/components/choice-field';
import { ActionPanel } from '@/components/action-panel';

import Link from 'next/link';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { cipAllowances, jobs, jobAssignments, serviceActivity, serviceLabor, serviceMaterials, users } from '@/lib/db/schema';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import { serviceAccess } from '@/lib/services/access';
import { serviceFormOptions } from '@/lib/services/queries';
import { COVERAGE_REASONS, serviceInputClass as input } from '@/lib/services/constants';
import { listJobsForViewer } from '@/lib/jobs/queries';
import { nonBillableReasonLabel } from '@/lib/jobs/non-billable';
import { JobActionForm } from '@/components/job-action-form';
import { ServiceIntakeForm } from '@/components/service-intake-form';
import { addServiceNote, assignServiceTeam, reviewServiceCoverage, saveServiceWork, updateServiceCoverage, updateServiceStatus } from '@/lib/actions/services';
import { CipAllowances } from '@/components/cip-allowances';
import { materialCostCents, materialCostSummary } from '@/lib/services/cip';

export default async function ServicePage({ params: paramsPromise, searchParams: searchParamsPromise }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const params = await paramsPromise;
  const searchParams = await searchParamsPromise;
  const viewer = (await auth())?.user;
  if (!viewer?.isActive) redirect('/login');
  const job = await db.query.jobs.findFirst({ where: eq(jobs.id, params.id), with: { client: true, category: true } });
  if (!job) notFound();
  if (job.workflow !== 'service') redirect(`/jobs/${job.id}`);
  const access = await serviceAccess(job, viewer);
  if (!access.view) notFound();
  const [activity, labor, materials, members, allowances] = await Promise.all([
    db.select().from(serviceActivity).where(and(eq(serviceActivity.jobId, job.id), access.manager ? undefined : ne(serviceActivity.event, 'material_cost_changed'))).orderBy(desc(serviceActivity.createdAt)),
    db.select().from(serviceLabor).where(eq(serviceLabor.jobId, job.id)).orderBy(desc(serviceLabor.workDate)),
    db.select().from(serviceMaterials).where(eq(serviceMaterials.jobId, job.id)).orderBy(desc(serviceMaterials.workDate)),
    db.select().from(jobAssignments).where(eq(jobAssignments.jobId, job.id)),
    db.select().from(cipAllowances).where(eq(cipAllowances.jobId, job.id)).orderBy(desc(cipAllowances.startsOn)),
  ]);
  const personIds = Array.from(new Set([job.responsibleEmployeeId, job.coverageReviewerId, job.coverageApprovedById, ...activity.map(a => a.actorId), ...labor.map(a => a.actorId), ...materials.map(a => a.actorId), ...members.map(m => m.userId)].filter((v): v is string => !!v)));
  const people = await db.select({ id: users.id, name: users.name, email: users.email, isActive: users.isActive }).from(users).where(access.manager ? undefined : inArray(users.id, personIds)).orderBy(asc(users.name));
  const person = (id: string | null) => people.find(p => p.id === id)?.name ?? people.find(p => p.id === id)?.email ?? 'Admin review queue';
  const canEditCoverage = (access.manager || access.responsible) && !job.serviceStartedAt && ['coverage_pending', 'ready'].includes(job.serviceStatus!);
  const options = canEditCoverage ? await serviceFormOptions(viewer) : null;
  const canViewOriginal = job.originalProjectId && (await listJobsForViewer(viewer)).some(j => j.id === job.originalProjectId);
  const canLog = access.contribute && !!job.coverageApprovedAt && ['ready', 'in_progress', 'waiting'].includes(job.serviceStatus!);
  const tab = ['activity', 'labor', 'materials'].includes(searchParams.tab ?? '') ? searchParams.tab! : 'overview';
  const base = `/jobs/${job.id}/service`;
  const totalHours = labor.reduce((sum, item) => sum + Number(item.hours), 0);
  const materialCosts = materialCostSummary(materials);
  const quantities = materials.reduce<Record<string, number>>((totals, item) => { totals[item.unit] = (totals[item.unit] ?? 0) + Number(item.quantity); return totals; }, Object.create(null));
  const statusTargets: Record<string, [string, string][]> = {
    coverage_pending: [['cancelled', 'Cancel ticket']], ready: [['in_progress', 'Start work'], ['cancelled', 'Cancel ticket']],
    in_progress: [['waiting', 'Mark waiting'], ['completed', 'Complete ticket'], ['cancelled', 'Cancel ticket']],
    waiting: [['in_progress', 'Resume work'], ['cancelled', 'Cancel ticket']], completed: access.manager ? [['in_progress', 'Reopen ticket']] : [], cancelled: [],
  };
  return <main className="mx-auto max-w-6xl p-4 sm:p-8">
    <nav aria-label="Service sections" className="mb-6 flex flex-wrap gap-2 border-b pb-3">
      {['overview', 'activity', 'labor', 'materials'].map(section => <Link key={section} href={`${base}?tab=${section}`} aria-current={section === tab ? 'page' : undefined} className={`rounded px-4 py-2 text-sm capitalize ${section === tab ? 'bg-brand text-white' : 'bg-muted hover:bg-accent'}`}>{section}</Link>)}
    </nav>
    <div className="mb-6 grid gap-3 sm:grid-cols-3">
      <Summary label="Responsible employee" value={person(job.responsibleEmployeeId)} />
      <Summary label="Actual labor" value={`${totalHours.toFixed(2)} hours`} />
      <Summary label="Materials used" value={Object.entries(quantities).map(([unit, quantity]) => `${quantity.toFixed(2)} ${unit}`).join(' · ') || 'None recorded'} />
    </div>
    {job.isCip && <CipAllowances jobId={job.id} periods={allowances} labor={labor} manager={access.manager} closed={['completed', 'cancelled'].includes(job.serviceStatus!)} people={people} />}
    {job.isCip && access.manager && <div className="mb-6 rounded-lg border bg-card p-4"><h2 className="font-semibold">Actual material cost · all periods</h2><p className="text-xl">${(materialCosts.cents / 100).toFixed(2)}{materialCosts.missing > 0 ? ' recorded so far' : ''}</p>{materialCosts.missing > 0 && <p className="text-sm text-amber-700">{materialCosts.missing} material entries need a cost. This total is incomplete.</p>}<p className="text-xs text-muted-foreground">Internal material cost only; no client charges or labor dollar costs.</p></div>}
    {tab === 'overview' && <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-lg border bg-card p-5 grid content-start gap-4">
        <h2 className="text-lg font-semibold">Service request</h2>
        <p className="whitespace-pre-wrap">{job.notes}</p>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Detail label="Service" value={nonBillableReasonLabel(job.nonBillableReason)} />
          <Detail label="Location" value={job.serviceLocation} />
          <Detail label="Contact" value={[job.contactName, job.contactEmail, job.contactPhone].filter(Boolean).join(' · ')} />
          <Detail label="Coverage" value={job.coverageReason ? COVERAGE_REASONS[job.coverageReason] : null} />
          <Detail label="Reference" value={job.serviceReference} />
          <Detail label="Original project" value={job.originalProjectId ? `Project ${job.originalProjectId.slice(0, 8)}` : null} />
          <Detail label="Coverage reviewer" value={person(job.coverageReviewerId)} />
          {job.coverageApprovedAt && <Detail label="Approved" value={`${person(job.coverageApprovedById)} · ${job.coverageApprovedAt.toLocaleString('en-US')}`} />}
          {job.serviceCompletedAt && <Detail label="Completed" value={job.serviceCompletedAt.toLocaleString('en-US')} />}
        </dl>
        {canViewOriginal && <Link className="text-sm underline" href={`/jobs/${job.originalProjectId}`}>Open original project</Link>}
        {access.manager && job.serviceStatus === 'coverage_pending' && <div className="mt-2 border-t pt-4">
          <h3 className="font-semibold mb-3">Confirm coverage</h3>
          <JobActionForm action={reviewServiceCoverage.bind(null, job.id)} submitLabel="Save coverage decision" pendingLabel="Saving…">
            <Expected status={job.serviceStatus} version={job.updatedAt.toISOString()} />
            <div className="grid gap-2 text-sm">Decision<ChoiceField label="Decision" name="decision" className={input}><option value="approve">Approve — work is covered</option><option value="decline">Decline — cancel ticket</option></ChoiceField></div>
            <label className="grid gap-2 text-sm">Explanation (required when declining)<textarea name="note" className={input} maxLength={4000} /></label>
          </JobActionForm>
        </div>}
        {job.serviceStatus === 'coverage_pending' && !access.manager && <p className="rounded bg-amber-50 p-3 text-sm text-amber-950">Awaiting coverage approval from {person(job.coverageReviewerId)}. You can add clarification in Activity.</p>}
      </section>
      <div className="grid content-start gap-6">
        {job.serviceStatus === 'completed' && <section className="rounded-lg border border-emerald-300 bg-emerald-50 p-5 text-emerald-950"><h2 className="font-semibold">Work completed</h2><p className="mt-2 whitespace-pre-wrap text-sm">{activity.find(entry => entry.event === 'status_changed')?.description.split(': ').slice(1).join(': ')}</p><Link className="mt-3 inline-block text-sm underline" href={`${base}?tab=activity`}>View work history</Link></section>}
        {(access.manager || access.responsible) && !!statusTargets[job.serviceStatus!]?.length && <section className="rounded-lg border bg-card p-5">
          <h2 className="mb-4 text-lg font-semibold">Update progress</h2>
          <JobActionForm action={updateServiceStatus.bind(null, job.id)} submitLabel="Update ticket" pendingLabel="Saving…">
            <Expected status={job.serviceStatus} version={job.updatedAt.toISOString()} />
            <div className="grid gap-2 text-sm">Next step<ChoiceField label="Next step" key={job.serviceStatus} name="status" defaultValue={statusTargets[job.serviceStatus!][0][0]} className={input}>{statusTargets[job.serviceStatus!].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</ChoiceField></div>
            <label className="grid gap-2 text-sm">Work summary / reason<textarea name="note" className={input} maxLength={4000} placeholder="Required for waiting, completion, cancellation, or reopening" /></label>
          </JobActionForm>
        </section>}
        {options && <ActionPanel title={<>Edit coverage details</>}><p className="my-3 text-sm text-muted-foreground">Saving requests coverage approval again. Coverage details lock when work starts.</p><ServiceIntakeForm {...options} defaults={job} action={updateServiceCoverage.bind(null, job.id)} /></ActionPanel>}
        {access.manager && <ActionPanel title={<>Assign responsibility and team</>}>
          <div className="pt-4"><JobActionForm action={assignServiceTeam.bind(null, job.id)} submitLabel="Save assignments" pendingLabel="Saving…">
            <Expected status={job.serviceStatus} version={job.updatedAt.toISOString()} />
            <div className="grid gap-2 text-sm">Responsible employee<ChoiceField label="Responsible employee" name="responsibleEmployeeId" className={input} defaultValue={job.responsibleEmployeeId ?? ''}>{people.filter(p => p.isActive).map(p => <option key={p.id} value={p.id}>{p.name ?? p.email}</option>)}</ChoiceField></div>
            <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">Team members</legend>{people.filter(p => p.isActive).map(p => <label key={p.id} className="flex gap-2 text-sm"><input type="checkbox" name="teamId" value={p.id} defaultChecked={members.some(m => m.userId === p.id)} />{p.name ?? p.email}</label>)}</fieldset>
          </JobActionForm></div>
        </ActionPanel>}
      </div>
    </div>}
    {tab === 'activity' && <section className="max-w-3xl">
      {(access.contribute || job.createdById === viewer.id) && <div className="mb-6 rounded-lg border p-5"><JobActionForm action={addServiceNote.bind(null, job.id)} submitLabel="Add note" pendingLabel="Adding…"><label className="grid gap-2 text-sm">Work update or clarification<textarea name="note" required rows={3} maxLength={4000} className={input} /></label></JobActionForm></div>}
      <ol className="grid gap-4">{activity.map(entry => <li key={entry.id} className="border-l-2 pl-4"><p className="text-xs text-muted-foreground">{person(entry.actorId)} · {entry.createdAt.toLocaleString('en-US')} · {entry.event.replaceAll('_', ' ')}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{entry.description}</p></li>)}</ol>
    </section>}
    {(tab === 'labor' || tab === 'materials') && <section className="grid gap-6 lg:grid-cols-2">
      <div className="rounded-lg border bg-card p-5 h-fit"><h2 className="mb-4 text-lg font-semibold">{tab === 'labor' ? 'Record labor' : 'Record materials used'}</h2>
        {canLog ? <WorkForm jobId={job.id} kind={tab === 'labor' ? 'labor' : 'material'} version={job.isCip ? job.updatedAt.toISOString() : undefined} costs={job.isCip && access.manager} /> : <p className="text-sm text-muted-foreground">{!job.coverageApprovedAt ? 'Coverage must be approved before recording work.' : ['completed', 'cancelled'].includes(job.serviceStatus!) ? 'This ticket is closed. A manager must reopen completed work before records can be changed.' : 'Only the responsible employee, team members, or manager can record work.'}</p>}
      </div>
      <div className="grid content-start gap-3">{(tab === 'labor' ? labor : materials).map(entry => <article key={entry.id} className="rounded-lg border p-4">
        <p className="text-sm font-medium">{entry.description}</p><p className="mt-1 text-sm">{'hours' in entry ? `${entry.hours} hours` : `${entry.quantity} ${entry.unit}`}</p><p className="mt-1 text-xs text-muted-foreground">{entry.workDate} · {person(entry.actorId)}</p>
        {job.isCip && access.manager && 'unitCost' in entry && <p className="mt-2 text-sm">{entry.unitCost === null ? 'Unit cost not recorded' : `$${entry.unitCost} per ${entry.unit} · $${(materialCostCents(entry.quantity, entry.unitCost) / 100).toFixed(2)} total`}</p>}
        {canLog && (access.manager || entry.actorId === viewer.id) && <ActionPanel title={<>Correct entry</>}><div className="mt-3"><WorkForm jobId={job.id} kind={tab === 'labor' ? 'labor' : 'material'} entry={entry} version={job.isCip ? job.updatedAt.toISOString() : undefined} costs={job.isCip && access.manager} /></div></ActionPanel>}
      </article>)}{!(tab === 'labor' ? labor : materials).length && <p className="p-4 text-sm text-muted-foreground">No entries yet.</p>}</div>
    </section>}
  </main>;
}

function Summary({ label, value }: { label: string; value: string }) { return <div className="rounded-lg border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-semibold">{value}</p></div>; }
function Detail({ label, value }: { label: string; value: string | null }) { return <div><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap">{value || '—'}</dd></div>; }
function Expected({ status, version }: { status: string | null; version: string }) { return <><input type="hidden" name="expectedStatus" value={status ?? ''} /><input type="hidden" name="expectedVersion" value={version} /></>; }
function WorkForm({ jobId, kind, entry, version, costs = false }: { jobId: string; kind: 'labor' | 'material'; entry?: typeof serviceLabor.$inferSelect | typeof serviceMaterials.$inferSelect; version?: string; costs?: boolean }) {
  return <JobActionForm action={saveServiceWork.bind(null, jobId)} submitLabel={entry ? 'Save correction' : 'Record work'} pendingLabel="Saving…">
    {version && <input type="hidden" name="expectedVersion" value={version} />}
    <input type="hidden" name="kind" value={kind} />{entry && <input type="hidden" name="entryId" value={entry.id} />}
    <label className="grid gap-2 text-sm">Work date<input type="date" required name="workDate" defaultValue={entry?.workDate ?? new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })} className={input} /></label>
    <label className="grid gap-2 text-sm">{kind === 'labor' ? 'Work performed' : 'Material description'}<textarea name="description" required maxLength={4000} className={input} defaultValue={entry?.description} /></label>
    <label className="grid gap-2 text-sm">{kind === 'labor' ? 'Actual hours' : 'Quantity'}<input required type="number" min="0.01" step="0.01" max={kind === 'labor' ? 24 : 9999999999.99} name={kind === 'labor' ? 'hours' : 'quantity'} defaultValue={entry ? 'hours' in entry ? entry.hours : entry.quantity : undefined} className={input} /></label>
    {kind === 'material' && <label className="grid gap-2 text-sm">Unit<input name="unit" required maxLength={80} defaultValue={entry && 'unit' in entry ? entry.unit : 'each'} className={input} /></label>}
    {kind === 'material' && costs && <label className="grid gap-2 text-sm">Actual unit cost (optional)<input name="unitCost" type="number" min="0" step="0.01" max="9999999999.99" defaultValue={entry && 'unitCost' in entry ? entry.unitCost ?? '' : ''} className={input} /><span className="text-xs text-muted-foreground">Cost to Robust. Leave blank if unknown; this does not create a client charge.</span></label>}
    {entry && <label className="grid gap-2 text-sm">Correction reason<textarea name="correction" required maxLength={4000} className={input} /></label>}
  </JobActionForm>;
}
