import { auth } from '@/lib/auth';
import { notFound, redirect } from 'next/navigation';
import {
  getReviewForJob,
  isEstimateApproved,
  listApprovers,
  type JobReview,
} from '@/lib/approvals/queries';
import { approveEstimate, submitEstimateForReview } from '@/lib/actions/approvals';
import { sendProposal } from '@/lib/actions/proposals';
import {
  estimateTotalCents,
  formatCents as formatEstimateCents,
  lineTotalCents,
} from '@/lib/estimates/queries';
import {
  formatCents,
  laborLines,
  lineClientTotalCents,
  materialLines,
  proposalTotals,
} from '@/lib/proposals/queries';

/**
 * The management approval gate (workflow stages 9–11). An Approver reviews the
 * Estimate against the draft Proposal and approves it; only then can the
 * Proposal be sent. Page-level checks here are UX — the real enforcement is in
 * the server actions (`approveEstimate` requires the Approver capability;
 * `sendProposal` requires an approved Estimate).
 */
export default async function ReviewPage({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const { role, isApprover } = session.user;
  // Visible to the people who act here: PM/Admin (submit, send) and Approvers.
  if (role !== 'admin' && role !== 'project_manager' && !isApprover) redirect('/jobs');

  const review = await getReviewForJob(params.id);
  if (!review) notFound();

  const { job } = review;
  // Only needed for the not-yet-submitted picker; cheap enough to always load.
  const approvers = await listApprovers();

  return (
    <main className="mx-auto max-w-6xl p-8">
      <a href="/jobs" className="text-sm text-gray-500 hover:underline">
        ← Jobs
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Management Review</h1>
      <p className="mb-6 text-sm text-gray-600">
        {job.client?.name ?? 'Job'}
        {' · '}
        {[job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ') ||
          'No type set'}
      </p>

      {!review.estimate ? (
        <NoEstimate jobId={job.id} />
      ) : (
        <>
          <GateStatus review={review} canApprove={isApprover} approvers={approvers} />
          <div className="mt-8 grid gap-8 lg:grid-cols-2">
            <EstimateColumn review={review} />
            <ProposalColumn review={review} />
          </div>
        </>
      )}
    </main>
  );
}

function NoEstimate({ jobId }: { jobId: string }) {
  return (
    <section className="max-w-xl rounded border border-dashed p-6 text-sm text-gray-600">
      <p className="mb-3">
        This Job has no Estimate yet. There is nothing to review until the Estimate is built.
      </p>
      <a href={`/jobs/${jobId}/estimate`} className="text-blue-600 hover:underline">
        Go to the Estimate →
      </a>
    </section>
  );
}

type Approver = { id: string; name: string | null; email: string };

/** The action band: where the Job sits in the gate and what can be done next. */
function GateStatus({
  review,
  canApprove,
  approvers,
}: {
  review: JobReview;
  canApprove: boolean;
  approvers: Approver[];
}) {
  const { job } = review;
  const approved = isEstimateApproved(review.estimate);
  const hasProposal = !!review.proposal;

  if (approved) {
    const by = review.estimate?.approvedBy;
    const at = review.estimate?.approvedAt;
    return (
      <section className="rounded border border-green-300 bg-green-50 p-4">
        <p className="text-sm font-medium text-green-800">
          Estimate approved
          {by ? ` by ${by.name ?? by.email}` : ''}
          {at ? ` on ${at.toLocaleDateString()}` : ''}.
        </p>
        <p className="mt-1 text-sm text-green-700">
          The Proposal can now be sent to the Client.
        </p>
        {hasProposal && review.proposal!.status === 'draft' && (
          <form action={sendProposal.bind(null, job.id)} className="mt-3">
            <button
              type="submit"
              className="rounded bg-green-700 px-4 py-2 text-sm text-white hover:bg-green-800"
            >
              Send Proposal
            </button>
          </form>
        )}
        {hasProposal && review.proposal!.status !== 'draft' && (
          <p className="mt-3 text-sm text-green-700">
            Proposal status: <span className="font-medium">{review.proposal!.status}</span>.
          </p>
        )}
      </section>
    );
  }

  if (job.status === 'pending_approval') {
    const reviewer = job.approver;
    return (
      <section className="rounded border border-amber-300 bg-amber-50 p-4">
        <p className="text-sm font-medium text-amber-800">
          Awaiting approval
          {reviewer ? ` from ${reviewer.name ?? reviewer.email}` : ''}.
        </p>
        {canApprove ? (
          <form action={approveEstimate.bind(null, job.id)} className="mt-3">
            <button
              type="submit"
              className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
            >
              Approve Estimate
            </button>
          </form>
        ) : (
          <p className="mt-1 text-sm text-amber-700">
            An Approver must review and approve the Estimate before the Proposal can be sent.
          </p>
        )}
      </section>
    );
  }

  // Not yet submitted — pick an Approver and hand the Estimate to them.
  return (
    <section className="rounded border bg-gray-50 p-4">
      <p className="text-sm text-gray-700">
        This Estimate has not been submitted for review yet.
      </p>
      {approvers.length === 0 ? (
        <p className="mt-2 text-sm text-amber-700">
          No Users hold the Approver capability yet — an Admin must grant it before the Estimate can
          be reviewed.
        </p>
      ) : (
        <form
          action={submitEstimateForReview.bind(null, job.id)}
          className="mt-3 flex items-center gap-2"
        >
          <label htmlFor="approverId" className="text-sm text-gray-700">
            Approver
          </label>
          <select
            id="approverId"
            name="approverId"
            required
            defaultValue=""
            className="rounded border px-3 py-2 text-sm"
          >
            <option value="" disabled>
              — Select an Approver —
            </option>
            {approvers.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name ?? a.email}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700"
          >
            Submit for review
          </button>
        </form>
      )}
    </section>
  );
}

function EstimateColumn({ review }: { review: JobReview }) {
  const lines = review.estimate?.lineItems ?? [];
  const total = estimateTotalCents(lines);

  return (
    <section>
      <h2 className="mb-2 font-semibold">Estimate (internal cost)</h2>
      {lines.length === 0 ? (
        <p className="rounded border border-dashed p-6 text-center text-sm text-gray-500">
          No material lines.
        </p>
      ) : (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2 pr-2">Description</th>
              <th className="py-2 pr-2 text-right">Qty</th>
              <th className="py-2 pr-2 text-right">Cost</th>
              <th className="py-2 pr-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} className="border-b align-middle">
                <td className="py-2 pr-2">
                  {line.description}
                  {line.vendor && (
                    <span className="ml-1 text-xs text-gray-400">({line.vendor.name})</span>
                  )}
                </td>
                <td className="py-2 pr-2 text-right tabular-nums">{Number(line.quantity)}</td>
                <td className="py-2 pr-2 text-right tabular-nums text-gray-500">
                  {line.wholesaleUnitCost ?? '—'}
                </td>
                <td className="py-2 pr-2 text-right tabular-nums">
                  {formatEstimateCents(lineTotalCents(line))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="mt-2 flex justify-between border-t-2 border-gray-800 py-2 text-sm font-semibold">
        <span>Estimate total</span>
        <span className="tabular-nums">${formatEstimateCents(total)}</span>
      </div>
    </section>
  );
}

function ProposalColumn({ review }: { review: JobReview }) {
  if (!review.proposal) {
    return (
      <section>
        <h2 className="mb-2 font-semibold">Proposal (client-facing)</h2>
        <p className="rounded border border-dashed p-6 text-center text-sm text-gray-500">
          No Proposal drafted yet.{' '}
          <a href={`/jobs/${review.job.id}/proposal`} className="text-blue-600 hover:underline">
            Build the Proposal →
          </a>
        </p>
      </section>
    );
  }

  const materials = materialLines(review.proposal.lineItems);
  const labor = laborLines(review.proposal.lineItems);
  const totals = proposalTotals(review.proposal.lineItems, review.proposal);

  return (
    <section>
      <h2 className="mb-2 font-semibold">Proposal (client-facing)</h2>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="py-2 pr-2">Description</th>
            <th className="py-2 pr-2 text-right">Qty</th>
            <th className="py-2 pr-2 text-right">Price</th>
            <th className="py-2 pr-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {[...materials, ...labor].map((line) => (
            <tr key={line.id} className="border-b align-middle">
              <td className="py-2 pr-2">
                {line.description}
                {line.kind === 'labor' && (
                  <span className="ml-1 text-xs text-gray-400">(labor)</span>
                )}
              </td>
              <td className="py-2 pr-2 text-right tabular-nums">{Number(line.quantity)}</td>
              <td className="py-2 pr-2 text-right tabular-nums text-gray-500">
                {line.clientUnitPrice ?? '—'}
              </td>
              <td className="py-2 pr-2 text-right tabular-nums">
                {formatCents(lineClientTotalCents(line))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 text-sm">
        {totals.discountCents > 0 && (
          <div className="flex justify-between py-1 text-red-700">
            <span>Discount</span>
            <span className="tabular-nums">−{formatCents(totals.discountCents)}</span>
          </div>
        )}
        <div className="flex justify-between border-t-2 border-gray-800 py-2 font-semibold">
          <span>Proposal total</span>
          <span className="tabular-nums">${formatCents(totals.grandTotalCents)}</span>
        </div>
      </div>
    </section>
  );
}
