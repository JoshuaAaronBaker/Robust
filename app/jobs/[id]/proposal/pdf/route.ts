import { db } from '@/lib/db';
import { proposalSnapshots } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { readDocument } from '@/lib/storage/documents';
import { requireJobAccess } from '@/lib/access/jobs';
import { auth } from '@/lib/auth';
import { getProposalForJob } from '@/lib/proposals/queries';
import { renderProposalPdf } from '@/lib/proposals/proposal-pdf';
import { NextResponse } from 'next/server';

// react-pdf renders in the Node.js runtime, not Edge.
export const runtime = 'nodejs';

/**
 * Download the branded Proposal PDF for a Job (ADR 0009). The PDF is generated
 * on demand from stored data, so it always reflects the latest line items,
 * client prices, labor, and discount.
 */
export async function GET(_req: Request, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  try { await requireJobAccess(params.id, 'pricing'); } catch { return new Response('Forbidden', { status: 403 }); }
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user?.isActive || (role !== 'admin' && role !== 'project_manager')) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  const proposal = await getProposalForJob(params.id);
  if (!proposal) return new NextResponse('No Proposal for this Job', { status: 404 });

  const snapshot = await db.query.proposalSnapshots.findFirst({ where: eq(proposalSnapshots.jobId, params.id) });
  const pdf = snapshot ? (await readDocument(snapshot.documentId)).bytes : await renderProposalPdf(proposal);
  const filename = `proposal-${proposal.job.client?.name ?? 'job'}`.replace(/[^a-z0-9-]+/gi, '-').toLowerCase();

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}.pdf"`,
    },
  });
}
