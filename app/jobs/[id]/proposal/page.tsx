import { ProposalContentView } from '@/components/proposal-content';
import { requireJobAccess } from '@/lib/access/jobs';
import { getProposalForJob, proposalTotals } from '@/lib/proposals/queries';
import { formatUsd } from '@/lib/money';
import { db } from '@/lib/db';
import { proposalSnapshots } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import type { ProposalWithLines } from '@/lib/proposals/queries';
import { redirectServiceTicket } from '@/lib/jobs/project-guard';

export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await redirectServiceTicket(id);
  await requireJobAccess(id, 'pricing');
  const snapshot = await db.query.proposalSnapshots.findFirst({ where: eq(proposalSnapshots.jobId,id) });
  const proposal = snapshot ? snapshot.payload as unknown as ProposalWithLines : await getProposalForJob(id);
  if (!proposal) return <main className="p-8"><p>Prepare the worksheet to preview the proposal.</p><a className="underline" href={`/jobs/${id}/estimate`}>Open worksheet</a></main>;
  const totals = proposalTotals(proposal.lineItems,proposal);
  return <main className="mx-auto max-w-5xl p-8"><h2 className="text-xl font-semibold">Proposal preview</h2><p className="my-3 text-sm">{snapshot ? 'Released version. This document is preserved.' : 'Draft preview. Edit scope, timeline, terms, prices, labor, discounts and charges in the worksheet. All appear in one proposal PDF.'}</p>
    <nav className="my-5 flex gap-5"><a className="underline" href={`/jobs/${id}/estimate`}>Worksheet</a><a className="underline" href={`/jobs/${id}/review`}>Management review</a><a className="underline" href={snapshot ? `/documents/${snapshot.documentId}` : `/jobs/${id}/proposal/pdf`}>Download PDF</a><a className="underline" href={`/jobs/${id}/client`}>Client approval</a></nav>
    <ProposalContentView content={proposal.content} />
    <h3 className="mb-3 font-semibold">Pricing</h3>
    <table className="w-full text-sm"><thead><tr className="border-b text-left"><th className="p-2">Description</th><th>Type</th><th>Quantity / hours</th><th>Client rate</th></tr></thead><tbody>{proposal.lineItems.map(line=><tr className="border-b" key={line.id}><td className="p-2">{line.description}</td><td>{line.kind}</td><td>{line.quantity}</td><td>{line.clientUnitPrice ?? 'Not priced'}</td></tr>)}</tbody></table>
    <dl className="ml-auto mt-8 grid max-w-md grid-cols-2 gap-3">{[['Materials',totals.materialsCents],['Labor',totals.laborCents],['Labor discount',-totals.laborDiscountCents],['Project discount',-totals.discountCents],['Tax',Math.round(Number(proposal.taxAmount)*100)],['Shipping',Math.round(Number(proposal.shippingAmount)*100)],['Total',totals.grandTotalCents]].map(([label,value])=><div key={label} className="contents"><dt>{label}</dt><dd className="text-right">{formatUsd(Number(value))}</dd></div>)}</dl>
  </main>;
}
