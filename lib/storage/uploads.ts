import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Minimal local file storage for uploaded documents (the signed Proposal,
 * stage 15). Files are written under `public/uploads/<prefix>/` so Next serves
 * them back at `/uploads/...`, and the action stores that public URL on the
 * record. This keeps the slice self-contained; swapping to object storage later
 * is a single function to reimplement, since callers only see the returned URL.
 */

const PUBLIC_DIR = path.join(process.cwd(), 'public');
const UPLOAD_ROOT = path.join(PUBLIC_DIR, 'uploads');

/** Strip anything that isn't a safe filename character. */
function safeName(name: string): string {
  const base = name.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '');
  return base || 'file';
}

/**
 * Persist an uploaded file under `uploads/<prefix>/` and return its public URL.
 * A timestamp prefix keeps re-uploads from clobbering earlier versions.
 */
export async function saveUpload(prefix: string, file: File): Promise<string> {
  const dir = path.join(UPLOAD_ROOT, prefix);
  await mkdir(dir, { recursive: true });

  const filename = `${Date.now()}-${safeName(file.name)}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(dir, filename), bytes);

  return `/uploads/${prefix}/${filename}`;
}
