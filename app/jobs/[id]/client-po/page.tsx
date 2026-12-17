import { DocumentInput } from '@/components/document-input';
import { ChoiceField } from '@/components/choice-field';
import { jobIsBillable } from '@/lib/jobs/preparation';

import Link from 'next/link';
import { redirectServiceTicket } from '@/lib/jobs/project-guard';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { jobs } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import { saveClientPo, authorizeWork } from '@/lib/actions/job-workflow';
import { JobActionForm } from '@/components/job-action-form';

export default async function ClientPoPage({ params: paramsPromise }: { params: Promise<{id:string}> }) {
  const params = await paramsPromise;
  await redirectServiceTicket(params.id);
  const user = (await auth())?.user;
  if (!user?.isActive) redirect('/login');
  const job = await db.query.jobs.findFirst({ where: eq(jobs.id, params.id), with: { category: true } });
  if (!job) notFound();
  const canAuthorize = user.role === 'admin' || (user.role === 'project_manager' && job.pmId === user.id);
  if (!canAuthorize && user.role !== 'general_manager' && !user.isFinance) redirect('/jobs');
  const editable = ['intake', 'estimating', 'pending_approval', 'approved', 'awaiting_deposit', 'awaiting_client_po'].includes(job.status);
  return <main className="mx-auto grid max-w-3xl gap-6 p-4 sm:p-8">
    <div><h2 className="text-xl font-semibold">Client PO</h2><p className="mt-2 text-sm text-muted-foreground">The client’s purchasing authorization, separate from vendor purchase orders. Confirm the requirement for this job; no deposit payment is required by this workflow.</p></div>
    {jobIsBillable(job) ? <section className="rounded-lg border bg-card p-5">
      <JobActionForm action={saveClientPo.bind(null, job.id)} submitLabel="Save Client PO" pendingLabel="Saving…" disabled={!editable}><input type="hidden" name="expectedVersion" value={job.updatedAt.toISOString()} />
        <fieldset disabled={!editable} className="grid gap-4">
          <div className="grid gap-1 text-sm">Does this job require a Client PO?<ChoiceField label="Does this job require a Client PO?" name="clientPoRequired" defaultValue={job.clientPoRequired === null ? 'undecided' : job.clientPoRequired ? 'yes' : 'no'} className="rounded border p-2"><option value="undecided">Not yet confirmed</option><option value="yes">Required</option><option value="no">Not required</option></ChoiceField></div>
          <label className="grid gap-1 text-sm">Client PO number<input name="clientPoNumber" defaultValue={job.clientPoNumber ?? ''} maxLength={200} className="rounded border p-2" /></label>
          <label className="grid gap-1 text-sm">Client PO document (PDF or image, up to 10 MB)<DocumentInput jobId={job.id} kind="client-pos" direct={process.env.DOCUMENT_STORAGE === 's3'} /></label>
        </fieldset>
        {job.clientPoDocumentUrl && <Link className="text-sm underline" href={job.clientPoDocumentUrl} target="_blank" rel="noreferrer">View recorded Client PO</Link>}
        {!editable && <p className="text-sm text-muted-foreground">Work has advanced. The recorded authorization is read-only.</p>}
      </JobActionForm>
    </section> : <p>Non-billable jobs do not require a Client PO.</p>}
    {canAuthorize && ['awaiting_client_po', 'awaiting_deposit', 'in_progress'].includes(job.status) && <section className="rounded-lg border p-5"><h3 className="mb-3 font-semibold">Authorize work</h3><JobActionForm action={authorizeWork.bind(null, job.id)} submitLabel="Authorize project" pendingLabel="Authorizing…"><input type="hidden" name="expectedVersion" value={job.updatedAt.toISOString()} /><p className="text-sm text-muted-foreground">Requires client approval and, for billable work, a confirmed PO requirement. If required, record a PO number or document first.</p></JobActionForm></section>}
  </main>;
}
