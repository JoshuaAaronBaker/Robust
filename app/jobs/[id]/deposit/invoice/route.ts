import { requireJobAccess } from '@/lib/access/jobs';
import { auth } from '@/lib/auth';
import { getDepositForJob } from '@/lib/deposits/queries';
import { renderDepositInvoicePdf } from '@/lib/deposits/deposit-invoice-pdf';
import { NextResponse } from 'next/server';

// react-pdf renders in the Node.js runtime, not Edge.
export const runtime = 'nodejs';

/**
 * Download the branded Deposit Invoice PDF for a Job (ADR 0009/0012). Generated on
 * demand from stored data — the per-Job deposit amount and the Proposal's derived
 * grand total — so it always reflects the latest figures (never re-keyed). GM and
 * Admin only; the Deposit Invoice exists for billable Jobs whose deposit is set.
 */
export async function GET(_req: Request, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  await requireJobAccess(params.id, 'view');
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user?.isActive || (role !== 'admin' && role !== 'general_manager')) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  const deposit = await getDepositForJob(params.id);
  if (!deposit) return new NextResponse('Job not found', { status: 404 });
  if (!deposit.isBillable) {
    return new NextResponse('Non-billable Jobs have no Deposit Invoice', { status: 400 });
  }
  if (!deposit.depositAmount) {
    return new NextResponse('Set the deposit amount before generating the Invoice', { status: 400 });
  }

  const pdf = await renderDepositInvoicePdf(deposit);
  const filename = `deposit-invoice-${deposit.job.client?.name ?? 'job'}`
    .replace(/[^a-z0-9-]+/gi, '-')
    .toLowerCase();

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}.pdf"`,
    },
  });
}
