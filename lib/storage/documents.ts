import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { BlobServiceClient } from '@azure/storage-blob';
import { DefaultAzureCredential } from '@azure/identity';
import { db } from '@/lib/db';
import { documents } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { s3Enabled, putS3Bytes, getS3Bytes, deleteS3Bytes } from './s3';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const root = () => path.resolve(process.env.DOCUMENT_ROOT ?? '.data/documents');
function container() {
  if (s3Enabled()) return null;
  const url = process.env.AZURE_STORAGE_ACCOUNT_URL;
  if (!url) {
    if (process.env.DEPLOYMENT_ENV === 'pilot' || (process.env.NODE_ENV === 'production' && process.env.DEPLOYMENT_ENV !== 'test')) throw new Error('Private Azure document storage is not configured');
    return null;
  }
  return new BlobServiceClient(url, new DefaultAzureCredential()).getContainerClient(process.env.AZURE_STORAGE_CONTAINER ?? 'documents');
}
export function validateDocument(bytes: Buffer, type: string) {
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new Error('Upload a document between 1 byte and 10 MB');
  const valid = type === 'application/pdf' ? bytes.subarray(0, 5).toString() === '%PDF-' : type === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : type === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : false;
  if (!valid) throw new Error('Use a PDF, PNG, or JPEG whose content matches its type');
}
export async function storeDocument(jobId: string, kind: string, filename: string, contentType: string, bytes: Buffer, tx: Tx | typeof db = db) {
  validateDocument(bytes, contentType);
  const id = randomUUID();
  const storageKey = `${jobId}/${id}`;
  const blob = container();
  if (s3Enabled()) await putS3Bytes(storageKey, bytes, contentType);
  else if (blob) await blob.getBlockBlobClient(storageKey).uploadData(bytes, { blobHTTPHeaders: { blobContentType: contentType } });
  else { await mkdir(path.join(root(), jobId), { recursive: true }); await writeFile(path.join(root(), storageKey), bytes, { flag: 'wx', mode: 0o600 }); }
  try {
    const [doc] = await tx.insert(documents).values({ id, jobId, kind, filename: path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '-'), contentType, storageKey, sha256: createHash('sha256').update(bytes).digest('hex') }).returning();
    return doc;
  } catch (error) {
    if (s3Enabled()) await deleteS3Bytes(storageKey).catch(() => {});
    else if (blob) await blob.deleteBlob(storageKey).catch(() => {});
    else await unlink(path.join(root(), storageKey)).catch(() => {});
    throw error;
  }
}
export async function readDocument(id: string) {
  const doc = await db.query.documents.findFirst({ where: eq(documents.id, id) });
  if (!doc) throw new Error('Document not found');
  const blob = container();
  const bytes = s3Enabled() ? await getS3Bytes(doc.storageKey) : blob ? await blob.getBlockBlobClient(doc.storageKey).downloadToBuffer() : await readFile(path.join(root(), doc.storageKey));
  if (createHash('sha256').update(bytes).digest('hex') !== doc.sha256) throw new Error('Document integrity check failed');
  return { doc, bytes };
}
