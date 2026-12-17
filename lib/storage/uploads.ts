import { db } from '@/lib/db';
import { storeDocument } from './documents';

/** URLs are authorization-gated document IDs, never public storage URLs. */
export async function saveUpload(prefix: string, file: File, tx?: Parameters<Parameters<typeof db.transaction>[0]>[0]): Promise<string> {
  const [kind, jobId] = prefix.split('/');
  if (!/^[0-9a-f-]{36}$/i.test(jobId ?? '')) throw new Error('Invalid document job');
  const doc = await storeDocument(jobId, kind, file.name, file.type, Buffer.from(await file.arrayBuffer()), tx);
  return `/documents/${doc.id}`;
}

/** Resolve an actor-bound direct upload; the action still validates its workflow and permissions. */
export async function resolveUploadedFile(form: FormData, jobId: string, kind: string, actorId: string): Promise<File | null> {
  const token = form.get('documentUploadToken');
  if (typeof token === 'string' && token) {
    const { verifyUploadTicket, getS3Bytes } = await import('./s3');
    const data = verifyUploadTicket(token, jobId, actorId, kind);
    const bytes = await getS3Bytes(data.key, data.size);
    // The immutable document is a separate object. Reusing a staging URL cannot replace it.
    return new File([new Uint8Array(bytes)], data.filename, { type: data.contentType });
  }
  const file = form.get('document');
  return file instanceof File && file.size > 0 ? file : null;
}
