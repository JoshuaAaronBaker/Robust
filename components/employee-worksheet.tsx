import { ActionPanel } from '@/components/action-panel';
import Link from 'next/link';
import { LineTabs } from './line-tabs';
import { db } from '@/lib/db';
import { estimates, jobActivity, jobs, lineItems } from '@/lib/db/schema';
import { and, asc, desc, eq } from 'drizzle-orm';
import { handoffWorksheet, saveEmployeeDraft } from '@/lib/actions/preparation';
import { JobActionForm } from './job-action-form';
import { serviceInputClass as input } from '@/lib/services/constants';

// Explicit columns: financial fields are never passed to client components.
export async function EmployeeWorksheet({ job, canEdit }: { job: typeof jobs.$inferSelect; canEdit: boolean }) {
  const estimate = await db.query.estimates.findFirst({ where: eq(estimates.jobId, job.id), columns: { id: true, notes: true, updatedAt: true } });
  if (!estimate) return <p>Admin must assign the PM and employee before worksheet preparation.</p>;
  const lines = await db.select({ id: lineItems.id, kind: lineItems.kind, description: lineItems.description, modelNumber: lineItems.modelNumber, quantity: lineItems.quantity }).from(lineItems).where(eq(lineItems.estimateId, estimate.id)).orderBy(asc(lineItems.position));
  const returned = await db.query.jobActivity.findFirst({ where: and(eq(jobActivity.jobId, job.id), eq(jobActivity.event, 'draft_returned')), orderBy: [desc(jobActivity.createdAt)], columns: { detail: true } });
  const versions = <><input type="hidden" name="jobVersion" value={job.updatedAt.toISOString()} /><input type="hidden" name="estimateVersion" value={estimate.updatedAt.toISOString()} /></>;
  const draftSections = (['material', 'labor'] as const).map(kind => <section key={kind} className="grid gap-3"><h3 className="font-semibold">{kind === 'material' ? 'Materials' : 'Labor'}</h3>
      {lines.filter(l => l.kind === kind).map(line => <article key={line.id} className="rounded border bg-card p-4"><p className="mb-3 text-sm">{line.description} · {line.quantity} {kind === 'labor' ? 'hours' : 'units'}</p>{canEdit && <ActionPanel title={<>Edit line</>}><div className="mt-3"><JobActionForm action={saveEmployeeDraft.bind(null, job.id)} submitLabel="Save draft line" pendingLabel="Saving…">{versions}<input type="hidden" name="action" value="save" /><input type="hidden" name="lineId" value={line.id} /><DraftFields kind={kind} line={line} /></JobActionForm><div className="mt-3"><JobActionForm action={saveEmployeeDraft.bind(null, job.id)} submitLabel="Remove draft line" pendingLabel="Removing…">{versions}<input type="hidden" name="action" value="delete" /><input type="hidden" name="lineId" value={line.id} /></JobActionForm></div></div></ActionPanel>}</article>)}
      {canEdit && <div className="rounded border bg-card p-4"><JobActionForm action={saveEmployeeDraft.bind(null, job.id)} submitLabel={kind === 'material' ? 'Add material to draft' : 'Add labor to draft'} pendingLabel="Adding…">{versions}<input type="hidden" name="action" value="save" /><DraftFields kind={kind} /></JobActionForm></div>}
    </section>);
  return <section className="grid gap-6"><div><h2 className="text-xl font-semibold">Worksheet · Scope and quantities</h2><p className="mt-2 text-sm text-muted-foreground">Record materials, estimated labor hours, and supporting notes. The PM handles costs, prices, discounts, and profit.</p><Link href={`/jobs/${job.id}/assessment`} className="mt-2 inline-block text-sm underline">Review assessment findings</Link></div>
    {!canEdit && <p className="rounded border bg-muted p-3 text-sm">{job.preparationStatus === 'assessment' ? 'Review the assessment and start the worksheet to edit this draft.' : 'Read-only: the draft is with the PM or has advanced to management review.'}</p>}
    {returned && job.preparationStatus === 'employee_draft' && <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">PM feedback: {returned.detail}</p>}
    <LineTabs materials={draftSections[0]} labor={draftSections[1]} />
    {canEdit ? <><JobActionForm action={saveEmployeeDraft.bind(null, job.id)} submitLabel="Save draft notes" pendingLabel="Saving…">{versions}<input type="hidden" name="action" value="notes" /><label className="grid gap-2 text-sm">Scope / supporting notes<textarea className={input} name="notes" defaultValue={estimate.notes ?? ''} maxLength={4000} /></label></JobActionForm><JobActionForm action={handoffWorksheet.bind(null, job.id)} submitLabel="Ready for PM review" pendingLabel="Submitting…">{versions}<p className="text-sm">Submitting locks your draft until the PM returns it for changes.</p></JobActionForm></> : <div><h3 className="font-semibold">Scope / supporting notes</h3><p className="whitespace-pre-wrap text-sm">{estimate.notes || 'No notes recorded.'}</p></div>}
  </section>;
}
function DraftFields({ kind, line }: { kind: 'material' | 'labor'; line?: { description: string; modelNumber: string | null; quantity: string } }) {
  return <><input type="hidden" name="kind" value={kind} /><label className="grid gap-2 text-sm">{kind === 'material' ? 'Material description' : 'Labor description'}<input name="description" required maxLength={4000} defaultValue={line?.description} className={input} /></label>{kind === 'material' && <label className="grid gap-2 text-sm">Model / equipment reference<input name="modelNumber" maxLength={4000} defaultValue={line?.modelNumber ?? ''} className={input} /></label>}<label className="grid gap-2 text-sm">{kind === 'material' ? 'Quantity' : 'Estimated hours'}<input name="quantity" type="number" required min="0.01" step="0.01" max="999999.99" defaultValue={line?.quantity} className={input} /></label></>;
}
