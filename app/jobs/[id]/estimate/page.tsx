import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { catalogItems, jobs, vendors } from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import {
  addEstimateLine,
  createEstimate,
  deleteEstimateLine,
  saveLineToCatalog,
  updateEstimateLine,
} from '@/lib/actions/estimates';
import {
  estimateTotalCents,
  formatCents,
  getEstimateForJob,
  lineTotalCents,
  matchingTemplatesForJob,
} from '@/lib/estimates/queries';

export default async function EstimatePage({ params }: { params: { id: string } }) {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user) redirect('/login');
  // The Estimate worksheet is PM/Estimator work (admin included).
  if (role !== 'admin' && role !== 'project_manager') redirect('/jobs');

  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, projectType: true, productionType: true },
  });
  if (!job) notFound();

  const estimate = await getEstimateForJob(job.id);

  return (
    <main className="mx-auto max-w-5xl p-8">
      <a href="/jobs" className="text-sm text-gray-500 hover:underline">
        ← Jobs
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Estimate</h1>
      <p className="mb-6 text-sm text-gray-600">
        {job.client?.name ?? 'Job'}
        {' · '}
        {[job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ') || 'No type set'}
      </p>

      {estimate ? (
        <EstimateBuilder jobId={job.id} estimate={estimate} />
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
      <p className="mb-4 text-sm text-gray-600">
        No Estimate yet. Start one from scratch, or seed it from a matching Estimate Template.
      </p>
      <form action={createEstimate.bind(null, job.id)} className="grid gap-3">
        <label className="grid gap-1 text-sm">
          Seed from template
          <select name="templateId" className="rounded border px-3 py-2" defaultValue="">
            <option value="">— Start empty —</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.lines.length} {t.lines.length === 1 ? 'line' : 'lines'})
              </option>
            ))}
          </select>
        </label>
        <div>
          <button type="submit" className="rounded bg-blue-600 px-5 py-2 text-sm text-white hover:bg-blue-700">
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
}: {
  jobId: string;
  estimate: NonNullable<Awaited<ReturnType<typeof getEstimateForJob>>>;
}) {
  const [vendorList, catalog] = await Promise.all([
    db.select().from(vendors).orderBy(asc(vendors.name)),
    db.select().from(catalogItems).where(eq(catalogItems.isActive, true)).orderBy(asc(catalogItems.description)),
  ]);

  const vendorOptions = (
    <>
      <option value="">— No vendor —</option>
      {vendorList.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </>
  );

  const total = estimateTotalCents(estimate.lineItems);

  return (
    <section>
      {estimate.lineItems.length === 0 ? (
        <p className="rounded border border-dashed p-6 text-center text-sm text-gray-500">
          No lines yet — add some below.
        </p>
      ) : (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2 pr-2">Description</th>
              <th className="py-2 pr-2">Model #</th>
              <th className="py-2 pr-2">Vendor</th>
              <th className="py-2 pr-2 text-right">Qty</th>
              <th className="py-2 pr-2 text-right">Unit cost</th>
              <th className="py-2 pr-2 text-right">Line total</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody>
            {estimate.lineItems.map((line) => (
              <tr key={line.id} className="border-b align-middle">
                <td colSpan={7} className="py-2">
                  <div className="flex items-center gap-2">
                    <form
                      action={updateEstimateLine.bind(null, line.id, jobId)}
                      className="grid flex-1 grid-cols-[2fr_1fr_1.2fr_0.6fr_0.8fr_0.8fr_auto] items-center gap-2"
                    >
                      <input name="description" defaultValue={line.description} required className="rounded border px-2 py-1" />
                      <input name="modelNumber" defaultValue={line.modelNumber ?? ''} placeholder="Model #" className="rounded border px-2 py-1" />
                      <select name="vendorId" className="rounded border px-2 py-1" defaultValue={line.vendorId ?? ''}>
                        {vendorOptions}
                      </select>
                      <input name="quantity" type="number" step="0.01" min="0" defaultValue={line.quantity} className="rounded border px-2 py-1 text-right" />
                      <input name="wholesaleUnitCost" type="number" step="0.01" min="0" defaultValue={line.wholesaleUnitCost ?? ''} placeholder="0.00" className="rounded border px-2 py-1 text-right" />
                      <span className="text-right tabular-nums">{formatCents(lineTotalCents(line))}</span>
                      <button type="submit" className="text-blue-600 hover:underline">
                        Save
                      </button>
                    </form>
                    {!line.catalogItemId && (
                      <form action={saveLineToCatalog.bind(null, line.id, jobId)}>
                        <button type="submit" className="whitespace-nowrap text-gray-500 hover:underline" title="Save this off-catalog item to the Catalog">
                          → Catalog
                        </button>
                      </form>
                    )}
                    <form action={deleteEstimateLine.bind(null, line.id, jobId)}>
                      <button type="submit" className="text-red-600 hover:underline">
                        Delete
                      </button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 font-semibold">
              <td className="py-2" colSpan={5}>
                Estimate total
              </td>
              <td className="py-2 text-right tabular-nums">{formatCents(total)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      )}

      {/* Add from catalog */}
      <h3 className="mb-2 mt-8 font-semibold">Add line from Catalog</h3>
      <form action={addEstimateLine.bind(null, estimate.id, jobId)} className="flex max-w-2xl items-center gap-2">
        <select name="catalogItemId" required className="flex-1 rounded border px-3 py-2 text-sm" defaultValue="">
          <option value="" disabled>
            Pick a catalog item…
          </option>
          {catalog.map((c) => (
            <option key={c.id} value={c.id}>
              {c.description}
              {c.modelNumber ? ` (${c.modelNumber})` : ''}
            </option>
          ))}
        </select>
        <input name="quantity" type="number" step="0.01" min="0" defaultValue="1" className="w-20 rounded border px-2 py-2 text-right text-sm" />
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
          Add
        </button>
      </form>

      {/* Add inline */}
      <h3 className="mb-2 mt-6 font-semibold">Add line manually</h3>
      <form action={addEstimateLine.bind(null, estimate.id, jobId)} className="grid max-w-3xl grid-cols-[2fr_1fr_1.2fr_0.6fr_0.8fr_auto] items-center gap-2">
        <input name="description" required placeholder="Description" className="rounded border px-3 py-2 text-sm" />
        <input name="modelNumber" placeholder="Model #" className="rounded border px-3 py-2 text-sm" />
        <select name="vendorId" className="rounded border px-3 py-2 text-sm" defaultValue="">
          {vendorOptions}
        </select>
        <input name="quantity" type="number" step="0.01" min="0" defaultValue="1" className="rounded border px-2 py-2 text-right text-sm" />
        <input name="wholesaleUnitCost" type="number" step="0.01" min="0" placeholder="0.00" className="rounded border px-2 py-2 text-right text-sm" />
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
          Add
        </button>
      </form>
    </section>
  );
}
