import { requireJobAccess } from '@/lib/access/jobs';
import { db } from '@/lib/db';
import { documents } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { s3Enabled, signedDocumentUrl } from '@/lib/storage/s3';
import { readDocument } from '@/lib/storage/documents';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const doc = await db.query.documents.findFirst({ where: eq(documents.id, id) });
  if (!doc) return new Response('Not found', { status: 404 });
  try { await requireJobAccess(doc.jobId, doc.kind === 'invoice' ? 'billing' : doc.kind.startsWith('purchase-order') ? 'finance' : 'pricing'); }
  catch { return new Response('Forbidden', { status: 403 }); }
  if (s3Enabled()) return new Response(null, { status: 303, headers: { Location: await signedDocumentUrl(doc.storageKey, doc.filename, doc.contentType), 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
  const { bytes } = await readDocument(id);
  return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': doc.contentType, 'Content-Disposition': `attachment; filename="${doc.filename}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
