import { ChoiceField } from '@/components/choice-field';
import { ActionPanel } from '@/components/action-panel';
import { requireJobAccess } from '@/lib/access/jobs';
import { EmployeeWorksheet } from '@/components/employee-worksheet';
import { handoffWorksheet } from '@/lib/actions/preparation';
import { JobActionForm } from '@/components/job-action-form';

import Link from 'next/link';
import { WorksheetPricing } from '@/components/worksheet-pricing';
import { redirectServiceTicket } from '@/lib/jobs/project-guard';
import { LineTabs } from '@/components/line-tabs';
import { LaborEditor } from '@/components/labor-editor';
import { ChargesForm } from '@/components/charges-form';
import { WorksheetDialog } from '@/components/worksheet-dialog';
import { ProposalContentEditor } from '@/components/proposal-content-editor';
import { ProposalContentView } from '@/components/proposal-content';
import { getProposalForJob, proposalTotals } from '@/lib/proposals/queries';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { catalogItems, jobs, vendors, lineItems } from '@/lib/db/schema';
import { and, asc, eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import {
  addEstimateLine,
  createEstimate,
  deleteEstimateLine,
  saveLineToCatalog,
  updateEstimateLine,
} from '@/lib/actions/estimates';
import {
  formatCents,
  getEstimateForJob,
  matchingTemplatesForJob,
} from '@/lib/estimates/queries';

export default async function EstimatePage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  await redirectServiceTicket(params.id);
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user?.isActive) redirect('/login');

  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, projectType: true, productionType: true },
  });
  if (!job) notFound();
  await requireJobAccess(job.id);
  const manager = role === 'admin' || (role === 'project_manager' && job.pmId === session.user.id);
  if (job.preparationStatus && (!manager || ['admin_intake', 'assessment', 'employee_draft'].includes(job.preparationStatus))) {
    return <main className="mx-auto max-w-4xl p-4 sm:p-8"><EmployeeWorksheet job={job} canEdit={job.responsibleEmployeeId === session.user.id && job.preparationStatus === 'employee_draft' && job.status === 'estimating'} /></main>;
  }
  await requireJobAccess(job.id, 'edit');

  if (job.vpId && !job.pmId) {
    return (
      <main className="mx-auto max-w-5xl p-4 sm:p-8">
        <h2 className="mb-2 font-semibold">Awaiting PM selection</h2>
        <p className="mb-4 text-sm text-muted-foreground">The responsible VP must select the PM before worksheet preparation can begin.</p>
        <Link href={`/jobs/${job.id}#pm-selection`} className="text-sm text-primary underline">Return to the job overview</Link>
      </main>
    );
  }

  const estimate = await getEstimateForJob(job.id);

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-8">

      {job.preparationStatus === 'pm_review' && job.status === 'estimating' && estimate && <section className="mb-6 rounded border bg-card p-4"><h2 className="font-semibold">PM worksheet review</h2><p className="my-3 text-sm">Check the employee’s assessment, scope, quantities, and hours. Finalize prices and discounts, then submit for the existing four approvals.</p><Link className="underline" href={`/jobs/${job.id}/assessment`}>View assessment findings</Link><ActionPanel title={<>Return draft to employee</>}><JobActionForm action={handoffWorksheet.bind(null, job.id)} submitLabel="Return to employee" pendingLabel="Returning…"><input type="hidden" name="jobVersion" value={job.updatedAt.toISOString()} /><input type="hidden" name="estimateVersion" value={estimate.updatedAt.toISOString()} /><input type="hidden" name="action" value="return" /><label className="grid gap-2 text-sm">Explanation<textarea name="reason" required maxLength={4000} className="rounded border p-3" /></label></JobActionForm></ActionPanel></section>}
      {estimate ? (
        <EstimateBuilder jobId={job.id} estimate={estimate} locked={!!estimate.approvedAt || !['intake', 'estimating'].includes(job.status)} />
      ) : (
        <CreateEstimate job={job} />
      )}
    </main>
  );
}

async function CreateEstimate({
  job,
}: {
  job: { id: string; projectTypeId: string | null; productionTypeId: string | null };
}) {
  const templates = await matchingTemplatesForJob(job);

  return (
    <section className="max-w-xl">
      <p className="mb-4 text-sm text-muted-foreground">
        No Estimate yet. Start one from scratch, or seed it from a matching Estimate Template.
      </p>
      <form action={createEstimate.bind(null, job.id)} className="grid gap-3">
        <div className="grid gap-1 text-sm">
          Seed from template
          <ChoiceField label="Seed from template" name="templateId" className="rounded border px-3 py-2" defaultValue="">
            <option value="">— Start empty —</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.lines.length} {t.lines.length === 1 ? 'line' : 'lines'})
              </option>
            ))}
          </ChoiceField>
        </div>
        <div>
          <button type="submit" className="rounded bg-primary px-5 py-2 text-sm text-white hover:bg-primary/90">
            Create Estimate
          </button>
        </div>
      </form>
    </section>
  );
}

async function EstimateBuilder({
  jobId,
  estimate,
  locked,
}: {
  jobId: string;
  estimate: NonNullable<Awaited<ReturnType<typeof getEstimateForJob>>>;
  locked: boolean;
}) {
  const [vendorList, catalog, labor] = await Promise.all([
    db.select().from(vendors).orderBy(asc(vendors.name)),
    db.select().from(catalogItems).where(eq(catalogItems.isActive, true)).orderBy(asc(catalogItems.description)),
    db.query.lineItems.findMany({ where: and(eq(lineItems.estimateId, estimate.id), eq(lineItems.kind, 'labor')), orderBy: [asc(lineItems.position)] }),
  ]);

  const full = await getProposalForJob(jobId);
  const missingPrices = full?.lineItems.filter(line => line.clientUnitPrice === null).length ?? 0;
  const totals = full ? proposalTotals(full.lineItems, full) : null;
  const version = estimate.updatedAt.toISOString();
  const vendorOptions = <><option value="">No vendor selected</option>{vendorList.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</>;
  const versionInput = <input type="hidden" name="expectedVersion" value={version} />;
  function materialFields(line?: typeof estimate.lineItems[number]) {
    return <>{versionInput}<label className="workspace-label">Material description<input name="description" required defaultValue={line?.description ?? ''} className="workspace-input" /></label><div className="grid gap-4 sm:grid-cols-2"><label className="workspace-label">Model number<input name="modelNumber" defaultValue={line?.modelNumber ?? ''} className="workspace-input" /></label><div className="workspace-label">Vendor<ChoiceField label="Vendor" name="vendorId" defaultValue={line?.vendorId ?? ''} className="workspace-input">{vendorOptions}</ChoiceField></div><label className="workspace-label">Quantity<input name="quantity" type="number" step="0.01" min="0.01" required defaultValue={line?.quantity ?? '1'} className="workspace-input" /></label><label className="workspace-label">Unit cost ($)<input name="wholesaleUnitCost" type="number" step="0.01" min="0" defaultValue={line?.wholesaleUnitCost ?? ''} className="workspace-input" /></label>{line && <label className="workspace-label">Client unit price<input name="clientUnitPrice" type="number" step="0.01" min="0" defaultValue={line.clientUnitPrice ?? ''} className="workspace-input" /></label>}</div></>;
  }
  return <section className="grid gap-5">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-2xl font-semibold tracking-tight">Worksheet</h2><p className="mt-1 text-sm text-muted-foreground">Build the scope, check pricing, then send for review.</p></div><Link href={`/jobs/${jobId}/proposal`} className="workspace-button">Preview proposal ↗</Link></header>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[['Materials', `${estimate.lineItems.length} ${estimate.lineItems.length === 1 ? 'item' : 'items'}`], ['Labor', `${labor.reduce((sum, item) => sum + Number(item.quantity), 0)} hours`], ['Client total', missingPrices ? 'Incomplete' : totals ? `$${formatCents(totals.grandTotalCents)}` : 'Not priced'], ['Worksheet', locked ? 'Read-only' : 'Draft']].map(([label, value]) => <div key={label} className="workspace-card px-4 py-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{value}</p></div>)}</div>
    {locked && <p className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100">Pricing is locked during and after review. You can still browse every worksheet section.</p>}
    <LineTabs materials={<>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Materials</h3><p className="mt-1 text-sm text-muted-foreground">Equipment, quantities, and pricing.</p></div>{!locked && <div className="flex flex-wrap gap-2"><WorksheetDialog key={`catalog-${version}`} title="Add from catalog" trigger="Browse catalog" action={addEstimateLine.bind(null, estimate.id, jobId)}>{versionInput}<div className="workspace-label">Catalog item<ChoiceField label="Catalog item" name="catalogItemId" required className="workspace-input" defaultValue=""><option value="" disabled>Choose an item</option>{catalog.map(item => <option key={item.id} value={item.id}>{item.description}{item.modelNumber ? ` (${item.modelNumber})` : ''}</option>)}</ChoiceField></div><label className="workspace-label">Quantity<input name="quantity" type="number" min="0.01" step="0.01" defaultValue="1" required className="workspace-input" /></label></WorksheetDialog><WorksheetDialog key={`add-${version}`} title="Add material" trigger="+ Add material" action={addEstimateLine.bind(null, estimate.id, jobId)}>{materialFields()}</WorksheetDialog></div>}</div>
      {estimate.lineItems.length ? <div className="overflow-x-auto rounded-lg border"><table className="worksheet-table"><thead><tr><th>Item</th><th>Quantity</th><th>Unit cost</th><th>Client unit price</th>{!locked && <th><span className="sr-only">Actions</span></th>}</tr></thead><tbody>{estimate.lineItems.map(line => <tr key={line.id}><td className="min-w-[180px]"><p className="font-medium">{line.description}</p><p className="mt-1 text-xs text-muted-foreground">{[line.modelNumber, vendorList.find(v => v.id === line.vendorId)?.name].filter(Boolean).join(' · ') || 'No model or vendor'}</p></td><td className="tabular-nums">{Number(line.quantity)}</td><td className="whitespace-nowrap tabular-nums">{line.wholesaleUnitCost === null ? 'Not set' : `$${Number(line.wholesaleUnitCost).toFixed(2)}`}</td><td className="whitespace-nowrap tabular-nums">{line.clientUnitPrice === null ? 'Not set' : `$${Number(line.clientUnitPrice).toFixed(2)}`}</td>{!locked && <td><WorksheetDialog key={version} title="Edit material" trigger="Edit" action={updateEstimateLine.bind(null, line.id, jobId)} secondary={<>{!line.catalogItemId && <form action={saveLineToCatalog.bind(null, line.id, jobId)}>{versionInput}<button className="text-primary">Save item to catalog</button></form>}<form action={deleteEstimateLine.bind(null, line.id, jobId)}>{versionInput}<button className="text-destructive">Delete material</button></form></>}>{materialFields(line)}</WorksheetDialog></td>}</tr>)}</tbody></table></div> : <p className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">{locked ? 'No materials recorded.' : 'No materials yet. Add an item or choose from your catalog.'}</p>}
    </>} labor={<LaborEditor locked={locked} version={version} estimateId={estimate.id} jobId={jobId} labor={labor} laborDiscountType={estimate.laborDiscountType} laborDiscountValue={estimate.laborDiscountValue} />}
      proposal={full ? locked ? full.content && Object.values(full.content).some(value => value?.trim()) ? <ProposalContentView content={full.content} /> : <p className="py-6 text-sm text-muted-foreground">No proposal details recorded for this worksheet.</p> : <ProposalContentEditor jobId={jobId} version={version} content={full.content} /> : <p>Enable proposal pricing in Summary to add proposal details.</p>}
      summary={<><WorksheetPricing version={version} jobId={jobId} notes={estimate.notes} locked={locked} /><ChargesForm version={version} jobId={jobId} taxAmount={estimate.taxAmount} shippingAmount={estimate.shippingAmount} locked={locked} /></>} />
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><p className="text-muted-foreground">{locked ? 'Review status and feedback are available in management review.' : 'Finish your worksheet before requesting management approval.'}</p><Link href={`/jobs/${jobId}/review`} className="workspace-primary">{locked ? 'View review status' : 'Continue to review'} →</Link></div>
  </section>;
}
