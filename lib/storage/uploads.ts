import { db } from '@/lib/db';
import { storeDocument } from './documents';

/** URLs are authorization-gated document IDs, never public storage URLs. */
export async function saveUpload(prefix: string, file: File, tx?: Parameters<Parameters<typeof db.transaction>[0]>[0]): Promise<string> {
  const [kind, jobId] = prefix.split('/');
  if (!/^[0-9a-f-]{36}$/i.test(jobId ?? '')) throw new Error('Invalid document job');
  const doc = await storeDocument(jobId, kind, file.name, file.type, Buffer.from(await file.arrayBuffer()), tx);
  return `/documents/${doc.id}`;
}
