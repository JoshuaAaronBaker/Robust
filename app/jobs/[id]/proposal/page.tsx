import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { estimates, jobs } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import {
  addLaborLine,
  createProposal,
  deleteLaborLine,
  setDiscount,
  setLineClientPrice,
  updateLaborLine,
} from '@/lib/actions/proposals';
import {
  formatCents,
  formatMarkup,
  getProposalForJob,
  laborLines,
  lineClientTotalCents,
  markupPercent,
  materialLines,
  proposalTotals,
  type ProposalWithLines,
} from '@/lib/proposals/queries';

export default async function ProposalPage({ params }: { params: { id: string } }) {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user) redirect('/login');
  // The Proposal builder is PM/Estimator work (admin included).
  if (role !== 'admin' && role !== 'project_manager') redirect('/jobs');

  const job = await db.query.jobs.findFirst({
    where: eq(jobs.id, params.id),
    with: { client: true, projectType: true, productionType: true },
  });
  if (!job) notFound();

  const [estimate, proposal] = await Promise.all([
    db.query.estimates.findFirst({ where: eq(estimates.jobId, job.id), columns: { id: true } }),
    getProposalForJob(job.id),
  ]);

  return (
    <main className="mx-auto max-w-5xl p-8">
      <a href="/jobs" className="text-sm text-gray-500 hover:underline">
        ← Jobs
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Proposal</h1>
      <p className="mb-6 text-sm text-gray-600">
        {job.client?.name ?? 'Job'}
        {' · '}
        {[job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ') || 'No type set'}
      </p>

      {!estimate ? (
        <NoEstimate jobId={job.id} />
      ) : proposal ? (
        <ProposalBuilder
          estimateId={estimate.id}
          proposal={proposal}
          isReturningClient={job.client?.isReturning ?? false}
        />
      ) : (
        <CreateProposal jobId={job.id} />
      )}
    </main>
  );
}

function NoEstimate({ jobId }: { jobId: string }) {
  return (
    <section className="max-w-xl rounded border border-dashed p-6 text-sm text-gray-600">
      <p className="mb-3">
        This Job has no Estimate yet. The Proposal&apos;s material lines come from the Estimate, so build
        the Estimate first.
      </p>
      <a href={`/jobs/${jobId}/estimate`} className="text-blue-600 hover:underline">
        Go to the Estimate →
      </a>
    </section>
  );
}

function CreateProposal({ jobId }: { jobId: string }) {
  return (
    <section className="max-w-xl">
      <p className="mb-4 text-sm text-gray-600">
        No Proposal yet. Create one to set client prices on the Estimate&apos;s materials, add Labor, and
        generate the client-facing PDF.
      </p>
      <form action={createProposal.bind(null, jobId)}>
        <button type="submit" className="rounded bg-blue-600 px-5 py-2 text-sm text-white hover:bg-blue-700">
          Create Proposal
        </button>
      </form>
    </section>
  );
}

function ProposalBuilder({
  estimateId,
  proposal,
  isReturningClient,
}: {
  estimateId: string;
  proposal: ProposalWithLines;
  isReturningClient: boolean;
}) {
  const jobId = proposal.jobId;
  const materials = materialLines(proposal.lineItems);
  const labor = laborLines(proposal.lineItems);
  const totals = proposalTotals(proposal.lineItems, proposal);

  return (
    <section className="grid gap-8">
      {/* Materials — client price per line, markup derived */}
      <div>
        <h2 className="mb-2 font-semibold">Materials</h2>
        {materials.length === 0 ? (
          <p className="rounded border border-dashed p-6 text-center text-sm text-gray-500">
            The Estimate has no material lines yet. Add them on the Estimate.
          </p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-2 pr-2">Description</th>
                <th className="py-2 pr-2">Model #</th>
                <th className="py-2 pr-2 text-right">Qty</th>
                <th className="py-2 pr-2 text-right">Cost</th>
                <th className="py-2 pr-2 text-right">Client price</th>
                <th className="py-2 pr-2 text-right">Markup</th>
                <th className="py-2 pr-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {materials.map((line) => (
                <tr key={line.id} className="border-b align-middle">
                  <td className="py-2 pr-2">{line.description}</td>
                  <td className="py-2 pr-2 text-gray-500">{line.modelNumber ?? '—'}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{Number(line.quantity)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums text-gray-500">
                    {line.wholesaleUnitCost ?? '—'}
                  </td>
                  <td className="py-2 pr-2 text-right">
                    <form
                      action={setLineClientPrice.bind(null, line.id, jobId)}
                      className="flex items-center justify-end gap-1"
                    >
                      <input
                        name="clientUnitPrice"
                        type="number"
                        step="0.01"
                        min="0"
                        defaultValue={line.clientUnitPrice ?? ''}
                        placeholder="0.00"
                        className="w-24 rounded border px-2 py-1 text-right"
                      />
                      <button type="submit" className="text-blue-600 hover:underline">
                        Save
                      </button>
                    </form>
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums text-gray-600">
                    {formatMarkup(markupPercent(line))}
                  </td>
                  <td className="py-2 pr-2 text-right tabular-nums">{formatCents(lineClientTotalCents(line))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Labor — Proposal-only lines */}
      <div>
        <h2 className="mb-2 font-semibold">Labor</h2>
        {labor.length > 0 && (
          <table className="mb-3 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-2 pr-2">Description</th>
                <th className="py-2 pr-2 text-right">Qty</th>
                <th className="py-2 pr-2 text-right">Rate</th>
                <th className="py-2 pr-2 text-right">Amount</th>
                <th className="py-2"></th>
              </tr>
            </thead>
            <tbody>
              {labor.map((line) => (
                <tr key={line.id} className="border-b align-middle">
                  <td colSpan={5} className="py-2">
                    <div className="flex items-center gap-2">
                      <form
                        action={updateLaborLine.bind(null, line.id, jobId)}
                        className="grid flex-1 grid-cols-[3fr_0.8fr_1fr_1fr_auto] items-center gap-2"
                      >
                        <input
                          name="description"
                          defaultValue={line.description}
                          required
                          className="rounded border px-2 py-1"
                        />
                        <input
                          name="quantity"
                          type="number"
                          step="0.01"
                          min="0"
                          defaultValue={line.quantity}
                          className="rounded border px-2 py-1 text-right"
                        />
                        <input
                          name="clientUnitPrice"
                          type="number"
                          step="0.01"
                          min="0"
                          defaultValue={line.clientUnitPrice ?? ''}
                          placeholder="0.00"
                          className="rounded border px-2 py-1 text-right"
                        />
                        <span className="text-right tabular-nums">{formatCents(lineClientTotalCents(line))}</span>
                        <button type="submit" className="text-blue-600 hover:underline">
                          Save
                        </button>
                      </form>
                      <form action={deleteLaborLine.bind(null, line.id, jobId)}>
                        <button type="submit" className="text-red-600 hover:underline">
                          Delete
                        </button>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <form
          action={addLaborLine.bind(null, estimateId, jobId)}
          className="grid max-w-2xl grid-cols-[3fr_0.8fr_1fr_auto] items-center gap-2"
        >
          <input name="description" required placeholder="Labor description" className="rounded border px-3 py-2 text-sm" />
          <input name="quantity" type="number" step="0.01" min="0" defaultValue="1" className="rounded border px-2 py-2 text-right text-sm" />
          <input name="clientUnitPrice" type="number" step="0.01" min="0" placeholder="Rate" className="rounded border px-2 py-2 text-right text-sm" />
          <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
            Add labor
          </button>
        </form>
      </div>

      {/* Discount — prompted for returning Clients (ADR 0001) */}
      <Discount jobId={jobId} proposal={proposal} isReturningClient={isReturningClient} />

      {/* Totals — all derived */}
      <div className="ml-auto w-full max-w-xs text-sm">
        <div className="flex justify-between py-1">
          <span className="text-gray-600">Materials</span>
          <span className="tabular-nums">{formatCents(totals.materialsCents)}</span>
        </div>
        <div className="flex justify-between py-1">
          <span className="text-gray-600">Labor</span>
          <span className="tabular-nums">{formatCents(totals.laborCents)}</span>
        </div>
        {totals.discountCents > 0 && (
          <div className="flex justify-between py-1 text-red-700">
            <span>Discount</span>
            <span className="tabular-nums">−{formatCents(totals.discountCents)}</span>
          </div>
        )}
        <div className="mt-1 flex justify-between border-t-2 border-gray-800 py-2 text-base font-semibold">
          <span>Total</span>
          <span className="tabular-nums">${formatCents(totals.grandTotalCents)}</span>
        </div>
      </div>

      {/* Generate the branded PDF */}
      <div className="border-t pt-6">
        <a
          href={`/jobs/${jobId}/proposal/pdf`}
          className="inline-block rounded bg-gray-900 px-5 py-2 text-sm text-white hover:bg-black"
        >
          Download Proposal PDF
        </a>
      </div>
    </section>
  );
}

function Discount({
  jobId,
  proposal,
  isReturningClient,
}: {
  jobId: string;
  proposal: ProposalWithLines;
  isReturningClient: boolean;
}) {
  const hasDiscount = !!proposal.discountType;

  return (
    <div
      className={`max-w-xl rounded border p-4 ${
        isReturningClient && !hasDiscount ? 'border-amber-400 bg-amber-50' : ''
      }`}
    >
      <h2 className="mb-1 font-semibold">Discount</h2>
      {isReturningClient && (
        <p className="mb-3 text-sm text-amber-700">
          This Client is flagged as returning — consider offering a discount.
        </p>
      )}
      <form action={setDiscount.bind(null, jobId)} className="flex items-center gap-2">
        <select
          name="discountType"
          defaultValue={proposal.discountType ?? ''}
          className="rounded border px-3 py-2 text-sm"
        >
          <option value="">— None —</option>
          <option value="percent">Percent (%)</option>
          <option value="amount">Fixed amount</option>
        </select>
        <input
          name="discountValue"
          type="number"
          step="0.01"
          min="0"
          defaultValue={proposal.discountValue ?? ''}
          placeholder="Value"
          className="w-28 rounded border px-2 py-2 text-right text-sm"
        />
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
          Apply
        </button>
      </form>
    </div>
  );
}
