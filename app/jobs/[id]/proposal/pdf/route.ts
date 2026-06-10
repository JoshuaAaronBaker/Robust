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
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || (role !== 'admin' && role !== 'project_manager')) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  const proposal = await getProposalForJob(params.id);
  if (!proposal) return new NextResponse('No Proposal for this Job', { status: 404 });

  const pdf = await renderProposalPdf(proposal);
  const filename = `proposal-${proposal.job.client?.name ?? 'job'}`.replace(/[^a-z0-9-]+/gi, '-').toLowerCase();

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}.pdf"`,
    },
  });
}
