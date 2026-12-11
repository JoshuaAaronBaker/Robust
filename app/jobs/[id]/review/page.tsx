import { ActionPanel } from '@/components/action-panel';
import { ProposalContentView } from '@/components/proposal-content';
import { requireJobAccess } from '@/lib/access/jobs';

import Link from 'next/link';
import { redirectServiceTicket } from '@/lib/jobs/project-guard';
import { auth } from '@/lib/auth';
import { notFound, redirect } from 'next/navigation';
import {
  getReviewForJob,
  getApprovalRoute,
  type JobReview,
} from '@/lib/approvals/queries';
import { approveReviewForm, submitReviewForm, requestReviewChanges } from '@/lib/actions/approvals';
import { JobActionForm } from '@/components/job-action-form';
import { APPROVAL_STEPS } from '@/lib/approvals/chain';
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
export default async function ReviewPage({ params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  await redirectServiceTicket(params.id);
  await requireJobAccess(params.id, 'pricing');
  const session = await auth();
  if (!session?.user?.isActive) redirect('/login');

  const { role, isApprover } = session.user;
  // Visible to the people who act here: PM/Admin (submit, send) and Approvers.
  if (role !== 'admin' && role !== 'project_manager' && !isApprover) redirect('/jobs');

  const review = await getReviewForJob(params.id);
  if (!review) notFound();

  const { job } = review;
  // Only needed for the not-yet-submitted picker; cheap enough to always load.
  const route = await getApprovalRoute();
  const canManage = role === 'admin' || (role === 'project_manager' && job.pmId === session.user.id);

  return (
    <main className="mx-auto max-w-6xl p-8">

      {!review.estimate ? (
        <NoEstimate jobId={job.id} />
      ) : (
        <>
          <GateStatus review={review} canManage={canManage && (!job.preparationStatus || job.preparationStatus === 'pm_review')} canApprove={isApprover && review.current?.reviewerId === session.user.id} route={route} />
          {review.estimate.notes && <section className="mt-6 rounded border p-4"><h3 className="font-semibold">Worksheet review notes</h3><p className="mt-2 whitespace-pre-wrap text-sm">{review.estimate.notes}</p></section>}
          {review.proposal && <ProposalContentView content={review.proposal.content} />}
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
    <section className="max-w-xl rounded border border-dashed p-6 text-sm text-muted-foreground">
      <p className="mb-3">
        This Job has no Estimate yet. There is nothing to review until the Estimate is built.
      </p>
      <Link href={`/jobs/${jobId}/estimate`} className="text-brand hover:underline">
        Go to the Estimate →
      </Link>
    </section>
  );
}

function GateStatus({review, canApprove, canManage, route}: {review: JobReview; canApprove:boolean; canManage:boolean; route:Awaited<ReturnType<typeof getApprovalRoute>>}) {
  const jobId = review.job.id;
  const configured = route.every(step => step.reviewerId && step.isActive && step.isApprover) && new Set(route.map(step => step.reviewerId)).size === 4;
  const started = review.steps.length > 0;
  const historical = !started && review.proposal?.status !== 'draft' && !!review.proposal;
  return <section className="rounded-lg border bg-card p-5">
    <h2 className="text-lg font-semibold">Estimate &amp; Proposal approvals</h2>
    <p className="mt-1 text-sm text-muted-foreground">Four approvals, in order. Sending to the client is blocked until all four are complete.</p>
    <ol className="my-5 grid gap-3 sm:grid-cols-4">
      {APPROVAL_STEPS.map((label, index) => {
        const step = review.steps.find(item => item.position === index);
        const current = started && review.current?.position === index;
        const assigned = step ?? route[index];
        return <li key={label} className={`rounded-md border-t-4 p-3 ${step?.approvedAt ? 'border-emerald-600 bg-emerald-500/10' : current ? 'border-amber-500 bg-amber-500/10' : 'border-border bg-muted'}`}>
          <p className="font-semibold">{index + 1}. {label}</p>
          <p className="mt-1 text-xs">{assigned.name ?? assigned.email ?? 'Account not configured'}</p>
          <p className="mt-2 text-sm">{step?.approvedAt ? `Approved · ${step.approvedAt.toLocaleString()}` : current ? 'Awaiting approval' : 'Not yet approved'}</p>
          {step && (!step.isActive || !step.isApprover) && !step.approvedAt && <p className="mt-2 text-xs text-destructive">Reviewer account unavailable. An Admin must restore access.</p>}
        </li>;
      })}
    </ol>
    {review.revisions.length > 0 && <ActionPanel title={<>Revision history</>}>{review.revisions.map(r=><p className="mt-2 text-sm" key={r.id}>{r.createdAt.toLocaleString()}: {r.reason} · {r.resumedAt ? r.restartRequired ? 'Restarted all four approvals' : 'Resumed at requesting reviewer' : 'Awaiting corrections'}</p>)}</ActionPanel>}
    {review.estimate?.changesRequestedAt ? <div className="space-y-3"><p>Changes requested. Update the worksheet, then resubmit.</p><Link className="underline" href={`/jobs/${jobId}/estimate`}>Edit worksheet</Link>{canManage && <JobActionForm action={submitReviewForm.bind(null,jobId)} submitLabel="Resubmit changes" pendingLabel="Submitting…"><input type="hidden" name="expectedVersion" value={review.estimate?.updatedAt.toISOString() ?? ""} /><p className="text-sm">Wording-only changes resume here. Scope or price changes restart all four approvals.</p></JobActionForm>}</div> : review.fullyApproved ? <>
      <p className="text-sm text-emerald-700 dark:text-emerald-300">All four approvals complete. The Proposal is ready to send.</p>
      {canManage && review.proposal?.status === 'draft' && <form action={sendProposal.bind(null, jobId)} className="mt-3"><button className="rounded bg-primary px-4 py-2 text-sm text-white">Release approved proposal</button></form>}
      {review.proposal?.status !== 'draft' && <p className="mt-2 text-sm">Proposal status: {review.proposal?.status}</p>}
    </> : started ? <>
      <p className="mb-3 text-sm">Waiting for {APPROVAL_STEPS[review.current?.position ?? 0]}. Pricing is locked throughout review.</p>
      {canApprove && <JobActionForm action={requestReviewChanges.bind(null,jobId)} submitLabel="Request changes" pendingLabel="Returning…"><input type="hidden" name="expectedVersion" value={review.estimate?.updatedAt.toISOString() ?? ""} /><label>Requested changes<textarea name="reason" required maxLength={4000} className="block w-full rounded border p-2" /></label></JobActionForm>}
      {canApprove && <JobActionForm action={approveReviewForm.bind(null, jobId)} submitLabel="Approve Estimate & Proposal" pendingLabel="Approving…"><input type="hidden" name="expectedVersion" value={review.estimate?.updatedAt.toISOString() ?? ""} /><p className="text-sm text-muted-foreground">Review the scope, terms, and pricing below before approving the complete proposal.</p></JobActionForm>}
    </> : historical ? <p className="text-sm text-muted-foreground">This Proposal was sent or signed before four-step review. Its historical records are preserved; no four-step approvals have been inferred. Further sending is blocked.</p> : <>
      {review.estimate?.approvedAt && <p className="mb-3 text-sm">The earlier single approval is retained as history. This draft must complete the new four-step review before sending.</p>}
      {!configured && <p className="mb-3 text-sm text-amber-700 dark:text-amber-300">An Admin must link four active Approver accounts in Configuration → Approval chain before review can start.</p>}
      {!review.proposal && <p className="mb-3 text-sm">Prepare the draft Proposal before submitting both documents.</p>}
      {canManage && <JobActionForm action={submitReviewForm.bind(null, jobId)} submitLabel="Submit to Oscar for review" pendingLabel="Submitting…" disabled={!configured || !review.proposal}><input type="hidden" name="expectedVersion" value={review.estimate?.updatedAt.toISOString() ?? ""} /><p className="text-sm text-muted-foreground">The route is fixed: Oscar → Ricardo → Tim → Ganim. Submission locks proposal scope and terms, materials, labor, prices, tax, shipping, and discounts.</p></JobActionForm>}
    </>}
  </section>;
}

function EstimateColumn({ review }: { review: JobReview }) {
  const lines = review.estimate?.lineItems ?? [];
  const total = estimateTotalCents(lines);

  return (
    <section>
      <h2 className="mb-2 font-semibold">Estimate (internal cost)</h2>
      {lines.length === 0 ? (
        <p className="rounded border border-dashed p-6 text-center text-sm text-muted-foreground">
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
                    <span className="ml-1 text-xs text-muted-foreground">({line.vendor.name})</span>
                  )}
                </td>
                <td className="py-2 pr-2 text-right tabular-nums">{Number(line.quantity)}</td>
                <td className="py-2 pr-2 text-right tabular-nums text-muted-foreground">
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
      <div className="mt-2 flex justify-between border-t-2 border-foreground py-2 text-sm font-semibold">
        <span>Material cost subtotal</span>
        <span className="tabular-nums">${formatEstimateCents(total)}</span>
      </div>
      {review.estimate && <p className="mt-2 text-sm text-muted-foreground">Client charges: tax ${Number(review.estimate.taxAmount).toFixed(2)} · shipping ${Number(review.estimate.shippingAmount).toFixed(2)}. Included in the Proposal total.</p>}
    </section>
  );
}

function ProposalColumn({ review }: { review: JobReview }) {
  if (!review.proposal) {
    return (
      <section>
        <h2 className="mb-2 font-semibold">Proposal (client-facing)</h2>
        <p className="rounded border border-dashed p-6 text-center text-sm text-muted-foreground">
          No Proposal drafted yet.{' '}
          <Link href={`/jobs/${review.job.id}/proposal`} className="text-brand hover:underline">
            Build the Proposal →
          </Link>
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
                  <span className="ml-1 text-xs text-muted-foreground">(labor)</span>
                )}
              </td>
              <td className="py-2 pr-2 text-right tabular-nums">{Number(line.quantity)}</td>
              <td className="py-2 pr-2 text-right tabular-nums text-muted-foreground">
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
        {review.proposal.laborDiscountType && (
          <div className="flex justify-between py-1 text-red-700"><span>Labor discount</span><span className="tabular-nums">−{formatCents(totals.laborDiscountCents)}</span></div>
        )}
        {totals.discountCents > 0 && (
          <div className="flex justify-between py-1 text-red-700">
            <span>Project discount</span>
            <span className="tabular-nums">−{formatCents(totals.discountCents)}</span>
          </div>
        )}
        <div className="flex justify-between py-1"><span>Tax</span><span>{Number(review.proposal.taxAmount).toFixed(2)}</span></div>
        <div className="flex justify-between py-1"><span>Shipping</span><span>{Number(review.proposal.shippingAmount).toFixed(2)}</span></div>
        <div className="flex justify-between border-t-2 border-foreground py-2 font-semibold">
          <span>Proposal total</span>
          <span className="tabular-nums">${formatCents(totals.grandTotalCents)}</span>
        </div>
      </div>
    </section>
  );
}
