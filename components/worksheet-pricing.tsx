import { getProposalForJob, formatCents, proposalTotals } from '@/lib/proposals/queries';
import { materialProfit } from '@/lib/estimates/material-profit';

import { DiscountFields } from './discount-fields';
import { db } from '@/lib/db';
import { proposals } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { createProposal, setDiscount } from '@/lib/actions/proposals';
import { saveWorksheetNotes } from '@/lib/actions/job-workflow';
import { JobActionForm } from './job-action-form';


export async function WorksheetPricing({ version, jobId, notes, locked = false }: { version: string; jobId: string; notes: string | null; locked?: boolean }) {
  const proposal = await db.query.proposals.findFirst({ where: eq(proposals.jobId, jobId) });
  const full = await getProposalForJob(jobId);
  const profit = full ? materialProfit(full.lineItems, full) : null;
  const totals = full ? proposalTotals(full.lineItems, full) : null;
  return <div className="grid gap-6">
    {totals && full && <section className="rounded-xl border p-5"><h3 className="font-semibold">Client pricing</h3><dl className="mt-4 grid grid-cols-2 gap-3 text-sm">{([['Materials', totals.materialsCents], ['Labor', totals.laborCents], ['Labor discount', -totals.laborDiscountCents], ['Project discount', -totals.discountCents], ['Tax', Math.round(Number(full.taxAmount) * 100)], ['Shipping', Math.round(Number(full.shippingAmount) * 100)]] as [string, number][]).map(([label, cents]) => <div key={label} className="contents"><dt>{label}</dt><dd className="text-right tabular-nums">${formatCents(cents)}</dd></div>)}<dt className="border-t pt-3 font-semibold">Client total</dt><dd className="border-t pt-3 text-right font-semibold">${formatCents(totals.grandTotalCents)}</dd></dl>{full.lineItems.some(line => line.clientUnitPrice === null) && <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">Pricing is incomplete. This total includes only lines with a client price.</p>}</section>}
    {profit && <section className="rounded-lg border bg-card p-4"><h3 className="font-semibold">Materials profit</h3><p className="mt-1 text-sm text-muted-foreground">Materials only; excludes tax, shipping, and labor costs. Project discount is shared proportionally with labor after its own discount.</p><dl className="mt-3 grid grid-cols-2 gap-2 text-sm">{([['Material cost' + (profit.incomplete ? ' (known costs)' : ''), profit.cost], ['Client material price', profit.price], ['Profit before project discount', profit.before], ['Materials share of project discount', -profit.allocatedDiscount], ['Profit after project discount', profit.after]] as [string, number | null][]).map(([label, amount]) => <div key={label} className="contents"><dt>{label}</dt><dd className="text-right font-medium">{amount === null ? 'Incomplete' : formatCents(amount)}</dd></div>)}</dl>{profit.incomplete > 0 && <p className="mt-2 text-sm text-amber-700">{profit.incomplete} material lines need a cost or client price before profit can be calculated.</p>}</section>}
    <section><h3 className="font-semibold">Project discount <span className="text-xs font-normal text-muted-foreground">Optional</span></h3><p className="my-2 text-sm">Applied after the labor discount, before tax and shipping.</p>
    {locked ? <p className="text-sm font-medium">{proposal?.discountType ? `${proposal.discountType === 'amount' ? '$' : ''}${proposal.discountValue}${proposal.discountType === 'percent' ? '%' : ''}` : 'No project discount'}</p> : proposal ? <form action={setDiscount.bind(null,jobId)} className="grid gap-4">
      <input type="hidden" name="expectedVersion" value={version} /><DiscountFields key={version} name="discount" label="Project discount" type={proposal.discountType} value={proposal.discountValue} /><div><button className="workspace-primary">Save discount</button></div></form> : <form action={createProposal.bind(null,jobId)}><input type="hidden" name="expectedVersion" value={version} /><button className="workspace-button">Enable proposal pricing for this legacy worksheet</button></form>}</section>
    {!locked ? <JobActionForm action={saveWorksheetNotes.bind(null,jobId)} submitLabel="Save wording / notes" pendingLabel="Saving…">
      <input type="hidden" name="expectedVersion" value={version} /><label className="grid gap-2">Review notes<textarea name="notes" defaultValue={notes ?? ''} maxLength={8000} className="rounded border p-3" /></label><p className="text-sm text-muted-foreground">Notes clarify wording. Change material or labor lines for scope changes; those changes restart all four approvals.</p></JobActionForm> : <section><h3 className="font-semibold">Review notes</h3><p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{notes || 'No internal notes.'}</p></section>}
  </div>;
}
