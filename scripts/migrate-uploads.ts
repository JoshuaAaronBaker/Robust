import { db } from '../lib/db';
import pool from '../lib/db';
import { jobs, proposals } from '../lib/db/schema';
import { eq, and } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { storeDocument } from '../lib/storage/documents';

// Reads local files only; run before retiring the legacy host. No old files are deleted.
async function migrateUrl(jobId: string, url: string, kind: string) {
  const parts = url.split('/').filter(Boolean);
  if (parts.length !== 4 || parts[0] !== 'uploads' || parts[2] !== jobId || !/^[a-zA-Z0-9._-]+$/.test(parts[3]) || parts[3].includes('..')) throw new Error('Unsafe legacy document path');
  const bytes = await readFile(path.join(process.cwd(),'public',...parts));
  const contentType = bytes.subarray(0,5).toString()==='%PDF-' ? 'application/pdf' : bytes[0]===137 ? 'image/png' : 'image/jpeg';
  const doc = await storeDocument(jobId,kind,parts[3],contentType,bytes);
  return `/documents/${doc.id}`;
}
async function main() {
try {
  for (const proposal of await db.select().from(proposals)) {
    if (proposal.signedDocumentUrl?.startsWith('/uploads/')) {
      const url=await migrateUrl(proposal.jobId,proposal.signedDocumentUrl,'proposals');
      await db.update(proposals).set({signedDocumentUrl:url}).where(and(eq(proposals.id,proposal.id),eq(proposals.signedDocumentUrl,proposal.signedDocumentUrl)));
    }
  }
  for (const job of await db.select().from(jobs)) {
    if (job.clientPoDocumentUrl?.startsWith('/uploads/')) {
      const url=await migrateUrl(job.id,job.clientPoDocumentUrl,'client-pos');
      await db.update(jobs).set({clientPoDocumentUrl:url}).where(and(eq(jobs.id,job.id),eq(jobs.clientPoDocumentUrl,job.clientPoDocumentUrl)));
    }
  }
  console.log('Legacy document references migrated. Verify downloads before retiring the old host.');
} finally { await pool.end(); }

}
main().catch(error => { console.error(error instanceof Error ? error.message : 'Migration failed'); process.exitCode = 1; });
