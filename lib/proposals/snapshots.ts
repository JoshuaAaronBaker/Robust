import { eq } from 'drizzle-orm';
import { proposalSnapshots } from '@/lib/db/schema';
import { getProposalForJob, proposalTotals } from './queries';
import { renderProposalPdf } from './proposal-pdf';
import { storeDocument } from '@/lib/storage/documents';
import type { ApprovalTx } from '@/lib/approvals/guards';

/** Caller holds the Job lock. The first release freezes business data and PDF bytes. */
export async function freezeProposal(tx: ApprovalTx, jobId: string) {
  const existing = await tx.query.proposalSnapshots.findFirst({ where: eq(proposalSnapshots.jobId, jobId) });
  if (existing) return existing;
  const proposal = await getProposalForJob(jobId, tx);
  if (!proposal) throw new Error('Proposal not found');
  const totalCents = proposalTotals(proposal.lineItems, proposal).grandTotalCents;
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) throw new Error('Invalid proposal total');
  const doc = await storeDocument(jobId, 'proposal', 'proposal.pdf', 'application/pdf', await renderProposalPdf(proposal), tx);
  const [snapshot] = await tx.insert(proposalSnapshots).values({ jobId, documentId: doc.id, payload: JSON.parse(JSON.stringify(proposal)), totalCents }).returning();
  return snapshot;
}
