import { db } from '@/lib/db';
import { documents, outgoingMessages } from '@/lib/db/schema';
import { and, desc, eq, like } from 'drizzle-orm';

const labels = { pending: 'Pending — verify before retrying', accepted: 'Accepted by email provider', failed: 'Failed — safe to retry after fixing configuration', uncertain: 'Uncertain — verify with provider before retrying' };
/** Render only inside a page that has authorized access to this job. */
export async function DeliveryHistory({ jobId, kind }: { jobId: string; kind: string }) {
  const messages = await db.select({ message: outgoingMessages, filename: documents.filename }).from(outgoingMessages).innerJoin(documents, eq(documents.id, outgoingMessages.documentId)).where(and(eq(outgoingMessages.jobId, jobId), like(documents.kind, kind))).orderBy(desc(outgoingMessages.createdAt));
  if (!messages.length) return null;
  return <section className="rounded border p-4"><h2 className="mb-3 font-semibold">Delivery history</h2><ul className="space-y-3 text-sm">{messages.map(({message,filename}) => <li key={message.id}><p className="font-medium">{labels[message.status]}</p><p>{message.recipient} · {filename} · {message.createdAt.toLocaleString()}</p><a href={`/documents/${message.documentId}`} className="text-brand underline">View exact document version</a>{message.error && <p className="text-amber-700">{message.error}</p>}</li>)}</ul></section>;
}
