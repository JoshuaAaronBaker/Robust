import { requireJobAccess } from '@/lib/access/jobs';
import { getPurchaseOrderById } from '@/lib/purchase-orders/queries';
import { renderPurchaseOrderPdf } from '@/lib/purchase-orders/po-pdf';
import { NextResponse } from 'next/server';

// react-pdf renders in the Node.js runtime, not Edge.
export const runtime = 'nodejs';

/**
 * Download the branded Purchase Order PDF (ADR 0009). Finance-gated like the
 * rest of the module (ADR 0004/0006). The PDF is generated on demand from stored
 * data, so it always reflects the latest lines and wholesale costs.
 */
export async function GET(
  _req: Request,
  { params: paramsPromise }: { params: Promise<{ id: string; poId: string }> },
) {
  const params = await paramsPromise;
  try { await requireJobAccess(params.id, 'finance'); } catch {
    return new NextResponse('Forbidden', { status: 403 });
  }

  const po = await getPurchaseOrderById(params.poId);
  if (!po || po.job.id !== params.id) {
    return new NextResponse('No Purchase Order for this Job', { status: 404 });
  }

  const pdf = await renderPurchaseOrderPdf(po);
  const filename = `po-${po.vendor.name}`.replace(/[^a-z0-9-]+/gi, '-').toLowerCase();

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}.pdf"`,
    },
  });
}
